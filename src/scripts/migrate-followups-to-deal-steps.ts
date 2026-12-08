/**
 * One-time script: copy customer.nextFollowUpAt → deal.nextStepDate
 * for customers that have exactly one open deal with no nextStepDate set.
 *
 * Rules:
 *   - Customer must have nextFollowUpAt set.
 *   - Customer must have exactly ONE open deal (stageKey not in won/lost, isDeleted=false).
 *   - That open deal must have nextStepDate empty/null.
 *   → Set on that deal:
 *       nextStepDate = customer.nextFollowUpAt
 *       nextStepType = 'call'
 *       nextStepNote = "Follow-up (հաճախորդի քարտից)"
 *
 * Customers with 0 open deals or 2+ open deals are listed but NOT changed.
 * customer.nextFollowUpAt is NOT cleared.
 *
 * STEP 1 — backup (run manually before --apply):
 *   mongodump --uri="<MONGO_URI>" --collection=customers --out=./backup
 *   mongodump --uri="<MONGO_URI>" --collection=deals    --out=./backup
 *
 * STEP 2 — dry run (default, writes nothing):
 *   npx ts-node -r tsconfig-paths/register src/scripts/migrate-followups-to-deal-steps.ts --dry-run
 *
 * STEP 3 — apply (only after approval):
 *   npx ts-node -r tsconfig-paths/register src/scripts/migrate-followups-to-deal-steps.ts --apply
 */

import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { Model, Types } from 'mongoose';
import { getModelToken } from '@nestjs/mongoose';
import { Deal } from '../deals/schemas/deal.schema';
import { Customer } from '../customers/schemas/customer.schema';

const APPLY = process.argv.includes('--apply');

interface WillChange {
  customerId: string;
  companyName: string;
  nextFollowUpAt: Date; // always set — filtered above
  dealId: string;
  dealTitle: string;
}

interface Skipped {
  customerId: string;
  companyName: string;
  nextFollowUpAt: Date; // always set — filtered above
  reason: string;
  openDealCount: number;
}

function idStr(v: any): string {
  if (!v) return '';
  return typeof v === 'string' ? v : v.toString();
}

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });

  const customerModel = app.get<Model<Customer>>(getModelToken(Customer.name));
  const dealModel     = app.get<Model<Deal>>(getModelToken(Deal.name));

  // All active customers with nextFollowUpAt set
  const customers = (await customerModel
    .find({ isActive: true, nextFollowUpAt: { $ne: null, $exists: true } })
    .select('_id companyName nextFollowUpAt')
    .lean()
    .exec()) as Array<{ _id: any; companyName: string; nextFollowUpAt: Date }>;

  console.log(`\nCustomers with nextFollowUpAt: ${customers.length}`);

  const willChange: WillChange[] = [];
  const skipped: Skipped[]       = [];

  for (const c of customers) {
    const cid = idStr(c._id);

    // Find all open deals for this customer
    const openDeals = await dealModel
      .find({
        customerId: new Types.ObjectId(cid),
        isDeleted: false,
        stageKey: { $nin: ['won', 'lost'] },
      })
      .select('_id title nextStepDate')
      .lean()
      .exec();

    if (openDeals.length === 0) {
      skipped.push({
        customerId: cid,
        companyName: c.companyName,
        nextFollowUpAt: c.nextFollowUpAt,
        reason: 'no open deals',
        openDealCount: 0,
      });
      continue;
    }

    if (openDeals.length > 1) {
      skipped.push({
        customerId: cid,
        companyName: c.companyName,
        nextFollowUpAt: c.nextFollowUpAt,
        reason: `${openDeals.length} open deals — ambiguous`,
        openDealCount: openDeals.length,
      });
      continue;
    }

    const deal = openDeals[0];

    if (deal.nextStepDate) {
      skipped.push({
        customerId: cid,
        companyName: c.companyName,
        nextFollowUpAt: c.nextFollowUpAt,
        reason: 'deal already has nextStepDate',
        openDealCount: 1,
      });
      continue;
    }

    willChange.push({
      customerId: cid,
      companyName: c.companyName,
      nextFollowUpAt: c.nextFollowUpAt,
      dealId: idStr(deal._id),
      dealTitle: deal.title,
    });
  }

  // ── Report ────────────────────────────────────────────────────────────────

  console.log('\n=== Migrate Follow-ups → Deal Next Steps ===');
  console.log(`Mode: ${APPLY ? 'APPLY' : 'DRY-RUN'}`);
  console.log(`\nWill update (1 open deal, no nextStepDate): ${willChange.length}`);
  console.log(`Skipped (no change): ${skipped.length}`);

  // Skipped breakdown
  const noOpenDeal  = skipped.filter(s => s.openDealCount === 0);
  const manyDeals   = skipped.filter(s => s.openDealCount > 1);
  const alreadySet  = skipped.filter(s => s.reason === 'deal already has nextStepDate');

  console.log(`\nSkipped breakdown:`);
  console.log(`  No open deal:            ${noOpenDeal.length}`);
  console.log(`  Multiple open deals:     ${manyDeals.length}`);
  console.log(`  Deal already has date:   ${alreadySet.length}`);

  if (manyDeals.length > 0) {
    console.log('\nCustomers with multiple open deals (not changed):');
    for (const s of manyDeals) {
      console.log(`  [${s.openDealCount} open deals] ${s.companyName} — follow-up: ${s.nextFollowUpAt.toISOString().slice(0, 10)}`);
    }
  }

  if (noOpenDeal.length > 0) {
    console.log('\nCustomers with no open deal (not changed):');
    for (const s of noOpenDeal) {
      console.log(`  ${s.companyName} — follow-up: ${s.nextFollowUpAt.toISOString().slice(0, 10)}`);
    }
  }

  if (willChange.length > 0) {
    console.log('\nProposed changes:');
    for (const w of willChange) {
      console.log(
        `  ${w.companyName} → deal "${w.dealTitle}" — nextStepDate = ${w.nextFollowUpAt.toISOString().slice(0, 10)}, type = call`,
      );
    }
  }

  if (!APPLY) {
    console.log('\n⚠  DRY-RUN only — no data written.');
    console.log('   Review the output above, then re-run with --apply to persist changes.');
    await app.close();
    return;
  }

  // ── Apply ─────────────────────────────────────────────────────────────────

  let updated = 0;
  for (const w of willChange) {
    await dealModel.findByIdAndUpdate(w.dealId, {
      nextStepDate: w.nextFollowUpAt,
      nextStepType: 'call',
      nextStepNote: 'Follow-up (հաճախորդի քարտից)',
    });
    updated++;
  }

  console.log(`\n✅ Updated ${updated} deals.`);
  await app.close();
}

bootstrap().catch(err => {
  console.error(err);
  process.exit(1);
});
