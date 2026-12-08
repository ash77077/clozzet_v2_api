/**
 * One-time script: assign stages and next-step dates to migrated deals.
 *
 * STEP 1 — backup (run manually before --apply):
 *   mongodump --uri="<MONGO_URI>" --collection=deals              --out=./backup
 *   mongodump --uri="<MONGO_URI>" --collection=dealstagehistories --out=./backup
 *
 * STEP 2 — dry run (default, writes nothing):
 *   npx ts-node -r tsconfig-paths/register src/scripts/cleanup-migrated-deals.ts
 *
 * STEP 3 — review the output, then apply:
 *   npx ts-node -r tsconfig-paths/register src/scripts/cleanup-migrated-deals.ts --apply
 *
 * Stage assignment rules (never move a deal backward by stage.order):
 *   - no interactions with the customer                          → new_lead
 *   - at least 1 interaction                                     → contacted
 *   - at least 1 In-person interaction OR 1 completed meeting    → discovery
 *
 * Next-step scheduling (deals with no nextStepDate, open stage):
 *   - Spread across the next WORKING_DAY_WINDOW working days (Mon–Fri).
 *   - At most MAX_PER_DAY deals per owner per day.
 *   - nextStepType = 'call'.
 *   - Deals that cannot be scheduled (window full) are listed but NOT failed.
 */

import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { Model, Types } from 'mongoose';
import { getModelToken } from '@nestjs/mongoose';
import { Deal } from '../deals/schemas/deal.schema';
import { Interaction, InteractionType } from '../interactions/schemas/interaction.schema';
import { Meeting, MeetingStatus } from '../meetings/schemas/meeting.schema';
import { DealStageHistory } from '../deal-stage-history/schemas/deal-stage-history.schema';
import { PipelineStage } from '../pipeline-stages/schemas/pipeline-stage.schema';
import { User } from '../users/schemas/user.schema';
import { Customer } from '../customers/schemas/customer.schema';

// ── Tuneable constants ─────────────────────────────────────────────────────
const MAX_PER_DAY       = 15;   // max deals scheduled per owner per day
const WORKING_DAY_WINDOW = 10;  // working days ahead to spread next steps
const SAMPLE_ROWS       = 20;
// ──────────────────────────────────────────────────────────────────────────

const APPLY = process.argv.includes('--apply');

function idStr(v: any): string {
  if (!v) return '';
  return typeof v === 'string' ? v : v.toString();
}

/** Returns the next N working days (Mon–Fri) starting from today. */
function workingDaysAhead(n: number): Date[] {
  const days: Date[] = [];
  const d = new Date();
  d.setHours(9, 0, 0, 0);
  while (days.length < n) {
    d.setDate(d.getDate() + 1);
    const dow = d.getDay();
    if (dow !== 0 && dow !== 6) days.push(new Date(d));
  }
  return days;
}

interface StageInfo {
  _id: Types.ObjectId;
  key: string;
  order: number;
  type: string;
}

interface DealRow {
  _id: Types.ObjectId;
  title: string;
  customerId: Types.ObjectId;
  ownerId: Types.ObjectId;
  stageId: Types.ObjectId;
  stageKey: string;
  nextStepDate?: Date;
}

interface Proposal {
  deal: DealRow;
  companyName: string;
  ownerName: string;
  currentStageKey: string;
  proposedStageKey: string;
  proposedStageId: Types.ObjectId;
  stageChanged: boolean;
  proposedNextStepDate: Date | null;
  nextStepSkipReason?: string;
}

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });

  const dealModel         = app.get<Model<Deal>>(getModelToken(Deal.name));
  const interactionModel  = app.get<Model<Interaction>>(getModelToken(Interaction.name));
  const meetingModel      = app.get<Model<Meeting>>(getModelToken(Meeting.name));
  const historyModel      = app.get<Model<DealStageHistory>>(getModelToken(DealStageHistory.name));
  const stageModel        = app.get<Model<PipelineStage>>(getModelToken(PipelineStage.name));
  const userModel         = app.get<Model<User>>(getModelToken(User.name));

  // ── Load reference data ────────────────────────────────────────────────

  const stages = (await stageModel
    .find({ isActive: true })
    .select('_id key order type')
    .sort({ order: 1 })
    .lean()
    .exec()) as unknown as StageInfo[];

  const stageByKey = new Map<string, StageInfo>(stages.map(s => [s.key, s]));

  const newLeadStage  = stageByKey.get('new_lead');
  const contactedStage = stageByKey.get('contacted');
  const discoveryStage = stageByKey.get('discovery');

  if (!newLeadStage || !contactedStage || !discoveryStage) {
    console.error('Missing required pipeline stages (new_lead / contacted / discovery). Aborting.');
    await app.close();
    process.exit(1);
  }

  // Load open deals (not won/lost, not deleted)
  const deals = (await dealModel
    .find({ isDeleted: false, stageKey: { $nin: ['won', 'lost'] } })
    .select('_id title customerId ownerId stageId stageKey nextStepDate')
    .lean()
    .exec()) as unknown as DealRow[];

  console.log(`\nOpen deals found: ${deals.length}`);

  // User name map (for display)
  const ownerIds = [...new Set(deals.map(d => idStr(d.ownerId)).filter(Boolean))];
  const users = await userModel
    .find({ _id: { $in: ownerIds.map(id => new Types.ObjectId(id)) } })
    .select('_id firstName lastName')
    .lean()
    .exec();
  const userNameMap = new Map(users.map(u => [u._id.toString(), `${(u as any).firstName} ${(u as any).lastName}`]));

  // Customer name map (for display)
  const customerIds = [...new Set(deals.map(d => idStr(d.customerId)).filter(Boolean))];
  const customerModel = app.get<Model<Customer>>(getModelToken(Customer.name));
  const customerDocs = await customerModel
    .find({ _id: { $in: customerIds.map(id => new Types.ObjectId(id)) } })
    .select('_id companyName')
    .lean()
    .exec();
  const customerNameMap = new Map(customerDocs.map((c: any) => [c._id.toString(), c.companyName as string]));

  // ── Interaction / meeting lookups ──────────────────────────────────────

  // Fetch all interactions for involved customers in one query
  const interactionDocs = (await interactionModel
    .find({ customerId: { $in: customerIds.map(id => new Types.ObjectId(id)) } })
    .select('customerId type')
    .lean()
    .exec()) as Array<{ customerId: Types.ObjectId; type: string }>;

  // Map: customerId → { hasAny, hasInPerson }
  const interactionMap = new Map<string, { hasAny: boolean; hasInPerson: boolean }>();
  for (const doc of interactionDocs) {
    const cid = idStr(doc.customerId);
    const existing = interactionMap.get(cid) ?? { hasAny: false, hasInPerson: false };
    existing.hasAny = true;
    if (doc.type === InteractionType.IN_PERSON) existing.hasInPerson = true;
    interactionMap.set(cid, existing);
  }

  // Fetch completed meetings for involved customers
  const meetingDocs = (await meetingModel
    .find({
      customerId: { $in: customerIds.map(id => new Types.ObjectId(id)) },
      status: MeetingStatus.COMPLETED,
    })
    .select('customerId')
    .lean()
    .exec()) as Array<{ customerId: Types.ObjectId }>;

  const meetingCustomerSet = new Set(meetingDocs.map(m => idStr(m.customerId)));

  // ── Build proposals ────────────────────────────────────────────────────

  // Scheduling state: ownerDay → count of already-assigned next steps
  const schedulingLoad = new Map<string, number>(); // key = `${ownerId}|${date.toISOString().slice(0,10)}`
  const workingDays = workingDaysAhead(WORKING_DAY_WINDOW);

  function pickNextStepDate(ownerId: string): { date: Date | null; skipReason?: string } {
    for (const day of workingDays) {
      const key = `${ownerId}|${day.toISOString().slice(0, 10)}`;
      const current = schedulingLoad.get(key) ?? 0;
      if (current < MAX_PER_DAY) {
        schedulingLoad.set(key, current + 1);
        return { date: day };
      }
    }
    return { date: null, skipReason: `all ${WORKING_DAY_WINDOW} working days at capacity (>${MAX_PER_DAY}/day)` };
  }

  const proposals: Proposal[] = [];

  for (const deal of deals) {
    const cid = idStr(deal.customerId);
    const interactions = interactionMap.get(cid);

    // Determine proposed stage
    let proposedStage: StageInfo = newLeadStage;
    if (interactions?.hasInPerson || meetingCustomerSet.has(cid)) {
      proposedStage = discoveryStage;
    } else if (interactions?.hasAny) {
      proposedStage = contactedStage;
    }

    // Never move backward
    const currentStage = stageByKey.get(deal.stageKey);
    const currentOrder = currentStage?.order ?? 0;
    if (proposedStage.order < currentOrder) {
      proposedStage = currentStage!;
    }

    const stageChanged = proposedStage.key !== deal.stageKey;

    // Next-step scheduling (only if currently missing)
    let proposedNextStepDate: Date | null = null;
    let nextStepSkipReason: string | undefined;

    if (!deal.nextStepDate) {
      const result = pickNextStepDate(idStr(deal.ownerId));
      proposedNextStepDate = result.date;
      nextStepSkipReason = result.skipReason;
    }

    proposals.push({
      deal,
      companyName: customerNameMap.get(cid) ?? cid,
      ownerName: userNameMap.get(idStr(deal.ownerId)) ?? idStr(deal.ownerId),
      currentStageKey: deal.stageKey,
      proposedStageKey: proposedStage.key,
      proposedStageId: proposedStage._id,
      stageChanged,
      proposedNextStepDate,
      nextStepSkipReason,
    });
  }

  // ── Report ─────────────────────────────────────────────────────────────

  const stageChanges = proposals.filter(p => p.stageChanged);
  const nextStepSet  = proposals.filter(p => p.proposedNextStepDate !== null);
  const nextStepSkip = proposals.filter(p => !p.deal.nextStepDate && p.proposedNextStepDate === null);
  const alreadyHasDate = proposals.filter(p => !!p.deal.nextStepDate);

  console.log('\n=== Deal Cleanup — Migration Script ===');
  console.log(`Mode: ${APPLY ? 'APPLY' : 'DRY-RUN'}`);
  console.log(`Settings: MAX_PER_DAY=${MAX_PER_DAY}, WORKING_DAY_WINDOW=${WORKING_DAY_WINDOW}`);

  // Stage distribution after proposal
  console.log('\n── Proposed stage counts ──────────────────────');
  const stageCounts = new Map<string, number>();
  for (const p of proposals) {
    stageCounts.set(p.proposedStageKey, (stageCounts.get(p.proposedStageKey) ?? 0) + 1);
  }
  for (const [key, count] of [...stageCounts.entries()].sort()) {
    const changed = stageChanges.filter(p => p.proposedStageKey === key).length;
    console.log(`  ${key.padEnd(20)} ${count}  (stage change: ${changed})`);
  }
  console.log(`  Total stage changes: ${stageChanges.length}`);

  // Per-owner breakdown
  console.log('\n── Deals per owner (after proposal) ──────────');
  const ownerCounts = new Map<string, { name: string; total: number; stageChange: number }>();
  for (const p of proposals) {
    const oid = idStr(p.deal.ownerId);
    const e = ownerCounts.get(oid) ?? { name: p.ownerName, total: 0, stageChange: 0 };
    e.total++;
    if (p.stageChanged) e.stageChange++;
    ownerCounts.set(oid, e);
  }
  for (const [, v] of ownerCounts) {
    console.log(`  ${v.name.padEnd(30)} total=${v.total}  stage-changes=${v.stageChange}`);
  }

  // Per-day scheduling load
  console.log('\n── Next-step schedule per owner per day ───────');
  console.log(`  Next-step will be set: ${nextStepSet.length}  |  already has date: ${alreadyHasDate.length}  |  window full (skipped): ${nextStepSkip.length}`);
  const dayEntries = [...schedulingLoad.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  const ownerDayMap = new Map<string, Map<string, number>>(); // ownerId → date → count
  for (const [key, count] of dayEntries) {
    const [oid, date] = key.split('|');
    if (!ownerDayMap.has(oid)) ownerDayMap.set(oid, new Map());
    ownerDayMap.get(oid)!.set(date, count);
  }
  for (const [oid, dayMap] of ownerDayMap) {
    const name = userNameMap.get(oid) ?? oid;
    const rows = [...dayMap.entries()].map(([d, c]) => `${d}:${c}`).join('  ');
    console.log(`  ${name.padEnd(30)} ${rows}`);
  }

  if (nextStepSkip.length > 0) {
    console.log('\n  Deals whose next-step could NOT be scheduled (window full):');
    for (const p of nextStepSkip) {
      console.log(`    [${p.ownerName}] ${p.companyName} — ${p.nextStepSkipReason}`);
    }
  }

  // 20 sample rows
  const sample = proposals.slice(0, SAMPLE_ROWS);
  console.log(`\n── Sample rows (first ${SAMPLE_ROWS}) ─────────────────────`);
  console.log('  Company                        | Owner              | Stage change            | Next step date');
  console.log('  ' + '-'.repeat(95));
  for (const p of sample) {
    const stageCol = p.stageChanged
      ? `${p.currentStageKey} → ${p.proposedStageKey}`
      : `${p.currentStageKey} (no change)`;
    const dateCol = p.deal.nextStepDate
      ? `already set: ${p.deal.nextStepDate.toISOString().slice(0, 10)}`
      : p.proposedNextStepDate
        ? p.proposedNextStepDate.toISOString().slice(0, 10)
        : `SKIP (${p.nextStepSkipReason})`;
    console.log(
      `  ${p.companyName.slice(0, 30).padEnd(30)} | ${p.ownerName.slice(0, 18).padEnd(18)} | ${stageCol.padEnd(23)} | ${dateCol}`,
    );
  }

  if (!APPLY) {
    console.log('\n⚠  DRY-RUN only — no data written.');
    console.log('   Review the report above, then re-run with --apply to persist changes.');
    await app.close();
    return;
  }

  // ── Apply ──────────────────────────────────────────────────────────────

  // We need a system/admin user ObjectId for changedBy on history entries.
  // Use the first admin user found.
  const adminUser = await userModel
    .findOne({ role: 'admin', isActive: true })
    .select('_id firstName lastName')
    .lean()
    .exec() as any;

  if (!adminUser) {
    console.error('No active admin user found — cannot write history entries. Aborting.');
    await app.close();
    process.exit(1);
  }

  const systemUserId = new Types.ObjectId(adminUser._id.toString());
  const systemUserName = `${adminUser.firstName} ${adminUser.lastName}`;

  let updatedDeals = 0;
  let historyEntries = 0;
  let errors = 0;

  for (const p of proposals) {
    const dealId = p.deal._id;
    const update: Record<string, any> = {};

    if (p.stageChanged) {
      update.stageId  = p.proposedStageId;
      update.stageKey = p.proposedStageKey;
      update.stageEnteredAt = new Date();
    }

    if (p.proposedNextStepDate) {
      update.nextStepDate = p.proposedNextStepDate;
      update.nextStepType = 'call';
    }

    if (Object.keys(update).length === 0) continue;

    try {
      await dealModel.findByIdAndUpdate(dealId, update);
      updatedDeals++;

      // Write history entry for stage changes
      if (p.stageChanged) {
        await historyModel.create({
          dealId,
          fromStageId:  p.deal.stageId,
          fromStageKey: p.deal.stageKey,
          toStageId:    p.proposedStageId,
          toStageKey:   p.proposedStageKey,
          changedBy:    systemUserId,
          changedByName: systemUserName,
          changedAt:    new Date(),
          note:         'Migration cleanup',
        });
        historyEntries++;
      }
    } catch (err) {
      console.error(`  Error updating deal ${dealId}:`, err);
      errors++;
    }
  }

  console.log(`\n✅ Done.`);
  console.log(`   Deals updated:        ${updatedDeals}`);
  console.log(`   History entries added: ${historyEntries}`);
  if (errors > 0) console.log(`   Errors:               ${errors}`);

  await app.close();
}

bootstrap().catch(err => {
  console.error(err);
  process.exit(1);
});
