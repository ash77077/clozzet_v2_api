/**
 * One-time script: backfill customerId on existing meetings that have
 * customerName but no customerId, by matching customerName against customers.
 *
 * Rules:
 *   - Meeting already has customerId → skip.
 *   - Normalize both names (trim, lowercase, collapse spaces).
 *   - If exactly one customer matches → set customerId.
 *   - If zero or multiple matches → report as unresolved.
 *
 * STEP 1 — backup (run manually before --apply):
 *   mongodump --uri="<MONGO_URI>" --collection=meetings --out=./backup
 *
 * STEP 2 — dry run (default, writes nothing):
 *   npx ts-node -r tsconfig-paths/register src/scripts/backfill-meeting-customers.ts
 *
 * STEP 3 — apply (only after approval):
 *   npx ts-node -r tsconfig-paths/register src/scripts/backfill-meeting-customers.ts --apply
 */

import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { Model } from 'mongoose';
import { getModelToken } from '@nestjs/mongoose';
import { Meeting } from '../meetings/schemas/meeting.schema';
import { Customer } from '../customers/schemas/customer.schema';

const APPLY = process.argv.includes('--apply');

function normalize(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

function idStr(v: any): string {
  return v ? v.toString() : '';
}

interface WillUpdate {
  meetingId: string;
  meetingTitle: string;
  customerName: string;
  customerId: string;
  customerCompanyName: string;
}

interface Unresolved {
  meetingId: string;
  meetingTitle: string;
  customerName: string;
  reason: string;
}

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });

  const meetingModel  = app.get<Model<Meeting>>(getModelToken(Meeting.name));
  const customerModel = app.get<Model<Customer>>(getModelToken(Customer.name));

  // All meetings without customerId
  const unlinked = (await meetingModel
    .find({ customerId: { $exists: false } })
    .lean()
    .exec()) as Array<{ _id: any; title: string; customerName: string }>;

  console.log(`\nMeetings without customerId: ${unlinked.length}`);

  if (unlinked.length === 0) {
    console.log('Nothing to backfill.');
    await app.close();
    return;
  }

  // All active customers for matching
  const allCustomers = (await customerModel
    .find({ isActive: true })
    .select('_id companyName')
    .lean()
    .exec()) as Array<{ _id: any; companyName: string }>;

  // Build normalized → customers map
  const normalizedMap = new Map<string, Array<{ _id: any; companyName: string }>>();
  for (const c of allCustomers) {
    const key = normalize(c.companyName);
    if (!normalizedMap.has(key)) normalizedMap.set(key, []);
    normalizedMap.get(key)!.push(c);
  }

  const willUpdate: WillUpdate[] = [];
  const unresolved: Unresolved[] = [];

  for (const m of unlinked) {
    const key = normalize(m.customerName);
    const matches = normalizedMap.get(key) ?? [];

    if (matches.length === 1) {
      willUpdate.push({
        meetingId: idStr(m._id),
        meetingTitle: m.title,
        customerName: m.customerName,
        customerId: idStr(matches[0]._id),
        customerCompanyName: matches[0].companyName,
      });
    } else if (matches.length === 0) {
      unresolved.push({
        meetingId: idStr(m._id),
        meetingTitle: m.title,
        customerName: m.customerName,
        reason: 'no customer match',
      });
    } else {
      unresolved.push({
        meetingId: idStr(m._id),
        meetingTitle: m.title,
        customerName: m.customerName,
        reason: `${matches.length} customers match — ambiguous`,
      });
    }
  }

  // ── Report ────────────────────────────────────────────────────────────────

  console.log('\n=== Backfill Meeting → Customer Links ===');
  console.log(`Mode: ${APPLY ? 'APPLY' : 'DRY-RUN'}`);
  console.log(`\nTotal unlinked meetings: ${unlinked.length}`);
  console.log(`  Will link:   ${willUpdate.length}`);
  console.log(`  Unresolved:  ${unresolved.length}`);

  if (willUpdate.length > 0) {
    console.log('\nProposed links:');
    for (const w of willUpdate) {
      console.log(`  "${w.meetingTitle}" (${w.customerName}) → customer "${w.customerCompanyName}" (${w.customerId})`);
    }
  }

  if (unresolved.length > 0) {
    console.log('\nUnresolved (will NOT be changed):');
    for (const u of unresolved) {
      console.log(`  "${u.meetingTitle}" — ${u.customerName} — ${u.reason}`);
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
  for (const w of willUpdate) {
    await meetingModel.findByIdAndUpdate(w.meetingId, {
      customerId: w.customerId,
    });
    updated++;
  }

  console.log(`\n✅ Backfilled ${updated} meetings with customerId.`);
  await app.close();
}

bootstrap().catch(err => {
  console.error(err);
  process.exit(1);
});
