/**
 * One-time script: propose and optionally apply deal owners for migrated deals.
 *
 * Priority for proposed owner:
 *   1. customer.assignedTo  (if set)
 *   2. last assignmentLog entry  (most recent explicit assignment)
 *   3. customer.createdBy  (if that user is an active manager or admin)
 *   4. keep existing ownerId  (no change)
 *
 * Dry-run (default — prints report, writes nothing):
 *   npx ts-node -r tsconfig-paths/register src/scripts/propose-deal-owners.ts --dry-run
 *
 * Apply (only after reviewing dry-run output and approving):
 *   npx ts-node -r tsconfig-paths/register src/scripts/propose-deal-owners.ts --apply
 */

import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { Model, Types } from 'mongoose';
import { getModelToken } from '@nestjs/mongoose';
import { Deal } from '../deals/schemas/deal.schema';
import { Customer } from '../customers/schemas/customer.schema';
import { User } from '../users/schemas/user.schema';

const APPLY   = process.argv.includes('--apply');
const SAMPLE  = 20;

interface Proposal {
  dealId: string;
  dealTitle: string;
  customerId: string;
  companyName: string;
  currentOwnerId: string;
  currentOwnerName: string;
  proposedOwnerId: string;
  proposedOwnerName: string;
  reason: string;
}

function idStr(v: any): string {
  if (!v) return '';
  return typeof v === 'string' ? v : v._id?.toString() ?? v.toString();
}

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });

  const dealModel     = app.get<Model<Deal>>(getModelToken(Deal.name));
  const customerModel = app.get<Model<Customer>>(getModelToken(Customer.name));
  const userModel     = app.get<Model<User>>(getModelToken(User.name));

  // Build a set of active manager/admin user IDs
  const activeManagers = await userModel
    .find({ role: { $in: ['admin', 'manager'] }, isActive: true })
    .select('_id firstName lastName')
    .lean()
    .exec();

  const managerMap = new Map<string, string>(
    activeManagers.map(u => [u._id.toString(), `${u.firstName} ${u.lastName}`]),
  );

  const deals = await dealModel
    .find({ isDeleted: false })
    .select('title customerId ownerId')
    .lean()
    .exec();

  const customers = await customerModel
    .find({ isActive: true })
    .select('companyName assignedTo createdBy assignmentLog')
    .lean()
    .exec();

  const customerMap = new Map(customers.map(c => [c._id.toString(), c]));

  // Resolve current owner names for display
  const allUserIds = [...new Set(deals.map(d => idStr(d.ownerId)).filter(Boolean))];
  const userDocs = await userModel
    .find({ _id: { $in: allUserIds.map(id => new Types.ObjectId(id)) } })
    .select('_id firstName lastName')
    .lean()
    .exec();
  const userNameMap = new Map(userDocs.map(u => [u._id.toString(), `${u.firstName} ${u.lastName}`]));

  const proposals: Proposal[] = [];
  const noChange: number[] = [];

  for (const deal of deals) {
    const currentOwnerId = idStr(deal.ownerId);
    const customer = customerMap.get(idStr(deal.customerId));
    if (!customer) {
      noChange.push(1);
      continue;
    }

    // 1. customer.assignedTo
    let proposedId: string | null = null;
    let reason = '';

    const assignedTo = idStr(customer.assignedTo);
    if (assignedTo && managerMap.has(assignedTo)) {
      proposedId = assignedTo;
      reason = 'customer.assignedTo';
    }

    // 2. last assignmentLog entry
    if (!proposedId && customer.assignmentLog && (customer.assignmentLog as any[]).length > 0) {
      const sorted = [...(customer.assignmentLog as any[])].sort(
        (a, b) => new Date(b.changedAt).getTime() - new Date(a.changedAt).getTime(),
      );
      const lastEntry = sorted[0];
      const toUserId = idStr(lastEntry.toUser);
      if (toUserId && managerMap.has(toUserId)) {
        proposedId = toUserId;
        reason = 'assignmentLog last entry';
      }
    }

    // 3. customer.createdBy if active manager
    if (!proposedId) {
      const createdBy = idStr(customer.createdBy);
      if (createdBy && managerMap.has(createdBy)) {
        proposedId = createdBy;
        reason = 'customer.createdBy (active manager)';
      }
    }

    // 4. keep
    if (!proposedId || proposedId === currentOwnerId) {
      noChange.push(1);
      continue;
    }

    proposals.push({
      dealId: deal._id.toString(),
      dealTitle: deal.title,
      customerId: idStr(deal.customerId),
      companyName: customer.companyName,
      currentOwnerId,
      currentOwnerName: userNameMap.get(currentOwnerId) ?? currentOwnerId,
      proposedOwnerId: proposedId,
      proposedOwnerName: managerMap.get(proposedId) ?? proposedId,
      reason,
    });
  }

  // Count per proposed owner
  const perOwner = new Map<string, { name: string; count: number }>();
  for (const p of proposals) {
    const e = perOwner.get(p.proposedOwnerId) ?? { name: p.proposedOwnerName, count: 0 };
    e.count++;
    perOwner.set(p.proposedOwnerId, e);
  }

  console.log('\n=== Deal Owner Proposal ===');
  console.log(`Mode: ${APPLY ? 'APPLY' : 'DRY-RUN'}`);
  console.log(`Total deals: ${deals.length}`);
  console.log(`Deals with no change needed: ${noChange.length}`);
  console.log(`Deals with proposed new owner: ${proposals.length}`);
  console.log('\nProposed counts per new owner:');
  for (const [, v] of perOwner) {
    console.log(`  ${v.name}: ${v.count}`);
  }

  const sample = proposals.slice(0, SAMPLE);
  console.log(`\nSample rows (up to ${SAMPLE}):`);
  for (const p of sample) {
    console.log(
      `  [${p.companyName}] "${p.dealTitle}" — ${p.currentOwnerName} → ${p.proposedOwnerName}  (${p.reason})`,
    );
  }

  if (!APPLY) {
    console.log('\n⚠  DRY-RUN only — no data written.');
    console.log('   Review the proposals above, then re-run with --apply to persist them.');
    await app.close();
    return;
  }

  // Write
  let updated = 0;
  for (const p of proposals) {
    await dealModel.findByIdAndUpdate(p.dealId, { ownerId: new Types.ObjectId(p.proposedOwnerId) });
    updated++;
  }

  console.log(`\n✅ Updated ${updated} deals.`);
  await app.close();
}

bootstrap().catch(err => {
  console.error(err);
  process.exit(1);
});
