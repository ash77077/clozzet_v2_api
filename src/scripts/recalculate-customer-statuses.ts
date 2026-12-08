/**
 * One-time script: recalculate all customer statuses from deal/order data.
 *
 * Dry-run (default — prints report, writes nothing):
 *   npx ts-node -r tsconfig-paths/register src/scripts/recalculate-customer-statuses.ts --dry-run
 *
 * Apply (only after reviewing dry-run output and approving):
 *   npx ts-node -r tsconfig-paths/register src/scripts/recalculate-customer-statuses.ts --apply
 */

import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { Model, Types } from 'mongoose';
import { getModelToken } from '@nestjs/mongoose';
import { Customer, CustomerStatus } from '../customers/schemas/customer.schema';
import { Deal } from '../deals/schemas/deal.schema';
import { ProductDetails } from '../product-details/schemas/product-details.schema';

const ACTIVE_WINDOW_MONTHS = 12;
const APPLY = process.argv.includes('--apply');

interface StatusChange {
  customerId: string;
  companyName: string;
  from: CustomerStatus;
  to: CustomerStatus;
}

async function computeStatus(
  customerId: string,
  dealModel: Model<Deal>,
  productDetailsModel: Model<ProductDetails>,
): Promise<CustomerStatus> {
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - ACTIVE_WINDOW_MONTHS);

  const wonDeals = await dealModel
    .find({ customerId: new Types.ObjectId(customerId), isDeleted: false, stageKey: 'won' })
    .select('wonAt')
    .lean()
    .exec();

  const hasWonEver = wonDeals.length > 0;
  const recentWon = wonDeals.some(d => d.wonAt && d.wonAt >= cutoff);

  const orders = (await productDetailsModel
    .find({ customerId, status: { $ne: 'cancelled' } })
    .select('createdAt')
    .lean()
    .exec()) as Array<{ createdAt?: Date }>;

  const hasOrderEver = orders.length > 0;
  const recentOrder = orders.some(o => o.createdAt && new Date(o.createdAt) >= cutoff);

  const everHadActivity = hasWonEver || hasOrderEver;
  const isRecentlyActive = recentWon || recentOrder;

  if (isRecentlyActive) return CustomerStatus.ACTIVE;
  if (everHadActivity) return CustomerStatus.INACTIVE;
  return CustomerStatus.LEAD;
}

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });

  const customerModel = app.get<Model<Customer>>(getModelToken(Customer.name));
  const dealModel = app.get<Model<Deal>>(getModelToken(Deal.name));
  const productDetailsModel = app.get<Model<ProductDetails>>(getModelToken(ProductDetails.name));

  const customers = await customerModel.find({ isActive: true }).select('companyName status').lean().exec();

  const changes: StatusChange[] = [];
  const counts: Record<CustomerStatus, number> = {
    [CustomerStatus.LEAD]: 0,
    [CustomerStatus.ACTIVE]: 0,
    [CustomerStatus.INACTIVE]: 0,
  };

  for (const customer of customers) {
    const id = (customer as any)._id.toString();
    const computed = await computeStatus(id, dealModel, productDetailsModel);
    counts[computed]++;
    if (computed !== customer.status) {
      changes.push({
        customerId: id,
        companyName: customer.companyName,
        from: customer.status,
        to: computed,
      });
    }
  }

  console.log('\n=== Customer Status Recalculation ===');
  console.log(`Mode: ${APPLY ? 'APPLY' : 'DRY-RUN'}`);
  console.log(`Total customers: ${customers.length}`);
  console.log(`\nComputed distribution:`);
  console.log(`  Lead:     ${counts[CustomerStatus.LEAD]}`);
  console.log(`  Active:   ${counts[CustomerStatus.ACTIVE]}`);
  console.log(`  Inactive: ${counts[CustomerStatus.INACTIVE]}`);
  console.log(`\nCustomers whose status would change: ${changes.length}`);

  if (changes.length > 0) {
    console.log('\nChanges:');
    for (const c of changes) {
      console.log(`  [${c.from} → ${c.to}] ${c.companyName} (${c.customerId})`);
    }
  }

  if (!APPLY) {
    console.log('\n⚠  DRY-RUN only — no data written.');
    console.log('   Review the changes above, then re-run with --apply to persist them.');
    await app.close();
    return;
  }

  // Write
  let updated = 0;
  for (const c of changes) {
    await customerModel.findByIdAndUpdate(c.customerId, { status: c.to });
    updated++;
  }

  console.log(`\n✅ Updated ${updated} customers.`);
  await app.close();
}

bootstrap().catch(err => {
  console.error(err);
  process.exit(1);
});
