/**
 * One-time script: migrate legacy website "Get Free Quote" records from the
 * quotes collection (status='pending') into the inquiries collection, then
 * run the same inquiry-processing logic to create Customers and Deals.
 *
 * Legacy records were saved by the old POST /quotes/contact handler before
 * the inquiries module existed. They have status='pending' and no Q-number.
 *
 * STEP 1 — backup (run manually before --apply):
 *   mongodump --uri="<MONGO_URI>" --collection=quotes    --out=./backup
 *   mongodump --uri="<MONGO_URI>" --collection=customers --out=./backup
 *   mongodump --uri="<MONGO_URI>" --collection=deals     --out=./backup
 *
 * STEP 2 — dry run (default, writes nothing):
 *   npx ts-node -r tsconfig-paths/register src/scripts/migrate-website-quotes.ts
 *
 * STEP 3 — apply (only after approval):
 *   npx ts-node -r tsconfig-paths/register src/scripts/migrate-website-quotes.ts --apply
 */

import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { Model, Types } from 'mongoose';
import { getModelToken } from '@nestjs/mongoose';
import { Quote } from '../quotes/schemas/quote.schema';
import { Customer } from '../customers/schemas/customer.schema';
import { Deal, DealNextStepType, DealSource } from '../deals/schemas/deal.schema';
import { User } from '../users/schemas/user.schema';
import { PipelineStage } from '../pipeline-stages/schemas/pipeline-stage.schema';
import { GlobalSettings } from '../global-settings/schemas/global-settings.schema';
import { Inquiry, InquiryStatus } from '../inquiries/schemas/inquiry.schema';
import { Notification } from '../notifications/schemas/notification.schema';

const APPLY = process.argv.includes('--apply');

function normalizeCompany(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

function idStr(v: any): string {
  return v ? v.toString() : '';
}

interface LegacyQuote {
  _id: any;
  number?: string;
  status?: string;
  companyName?: string;
  contactName?: string;
  email?: string;
  phone?: string;
  productType?: string;
  quantity?: number;
  message?: string;
  files?: string[];
  createdAt?: Date;
  [key: string]: any;
}

interface ProposedAction {
  quoteId: string;
  companyName: string;
  email: string;
  willCreateCustomer: boolean;
  existingCustomerId?: string;
  dealTitle: string;
  ownerId: string;
  ownerName: string;
  createdAt?: Date;
}

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });

  const quoteModel      = app.get<Model<Quote>>(getModelToken(Quote.name));
  const customerModel   = app.get<Model<Customer>>(getModelToken(Customer.name));
  const dealModel       = app.get<Model<Deal>>(getModelToken(Deal.name));
  const userModel       = app.get<Model<User>>(getModelToken(User.name));
  const stageModel      = app.get<Model<PipelineStage>>(getModelToken(PipelineStage.name));
  const settingsModel   = app.get<Model<GlobalSettings>>(getModelToken(GlobalSettings.name));
  const inquiryModel    = app.get<Model<Inquiry>>(getModelToken(Inquiry.name));
  const notifModel      = app.get<Model<Notification>>(getModelToken(Notification.name));

  // ── Load legacy records ───────────────────────────────────────────────────

  const legacyQuotes = (await quoteModel
    .find({ status: 'pending' })
    .lean()
    .exec()) as LegacyQuote[];

  console.log(`\nLegacy "pending" quotes found: ${legacyQuotes.length}`);

  if (legacyQuotes.length === 0) {
    console.log('Nothing to migrate.');
    await app.close();
    return;
  }

  // ── Resolve pipeline stage & default owner ────────────────────────────────

  const stage = await stageModel.findOne({ key: 'new_lead' }).lean().exec() as any;
  if (!stage) {
    console.error('ERROR: Pipeline stage "new_lead" not found — cannot proceed.');
    await app.close();
    process.exit(1);
  }

  const settings = await settingsModel.findOne({ key: 'global' }).lean().exec() as any;
  const configuredOwnerId = settings?.defaultSalesUserId;

  let defaultOwner: any = null;
  if (configuredOwnerId) {
    defaultOwner = await userModel.findById(configuredOwnerId).lean().exec();
    if (!defaultOwner?.isActive) defaultOwner = null;
  }
  if (!defaultOwner) {
    defaultOwner = await userModel
      .findOne({ role: 'admin', isActive: true })
      .sort({ createdAt: 1 })
      .lean()
      .exec();
  }

  if (!defaultOwner) {
    console.error('ERROR: No active admin/owner user found — cannot proceed.');
    await app.close();
    process.exit(1);
  }

  const ownerIdStr = idStr(defaultOwner._id);
  const ownerName  = `${defaultOwner.firstName ?? ''} ${defaultOwner.lastName ?? ''}`.trim();

  // ── Existing customers for name-matching ─────────────────────────────────

  const allCustomers = (await customerModel
    .find({ isActive: true })
    .select('_id companyName email')
    .lean()
    .exec()) as Array<{ _id: any; companyName: string; email?: string }>;

  // ── Build proposals ───────────────────────────────────────────────────────

  const proposals: ProposedAction[] = [];
  const errors: Array<{ quoteId: string; reason: string }> = [];

  for (const q of legacyQuotes) {
    const companyName = (q.companyName || q['company'] || '').trim();
    const email       = (q.email || '').trim().toLowerCase();
    const contactName = (q.contactName || q['name'] || '').trim();

    if (!companyName) {
      errors.push({ quoteId: idStr(q._id), reason: 'no companyName' });
      continue;
    }
    if (!email) {
      errors.push({ quoteId: idStr(q._id), reason: 'no email' });
      continue;
    }

    // Resolve customer
    let existingCustomer: { _id: any; companyName: string; email?: string } | undefined;
    existingCustomer = allCustomers.find(c => c.email && c.email.toLowerCase() === email);
    if (!existingCustomer) {
      const normalizedInput = normalizeCompany(companyName);
      existingCustomer = allCustomers.find(
        c => normalizeCompany(c.companyName) === normalizedInput,
      );
    }

    const qty         = q.quantity ? `, ${q.quantity} հատ` : '';
    const prod        = q.productType ? ` - ${q.productType}` : '';
    const dealTitle   = `${companyName}${prod}${qty}`;

    proposals.push({
      quoteId: idStr(q._id),
      companyName,
      email,
      willCreateCustomer: !existingCustomer,
      existingCustomerId: existingCustomer ? idStr(existingCustomer._id) : undefined,
      dealTitle,
      ownerId: ownerIdStr,
      ownerName,
      createdAt: q.createdAt,
    });
  }

  // ── Report ────────────────────────────────────────────────────────────────

  console.log('\n=== Migrate Website Quotes → Inquiries + Deals ===');
  console.log(`Mode: ${APPLY ? 'APPLY' : 'DRY-RUN'}`);
  console.log(`Default owner: ${ownerName} (${ownerIdStr})`);
  console.log(`Pipeline stage: ${stage.name ?? 'new_lead'}`);
  console.log(`\nTotal legacy quotes: ${legacyQuotes.length}`);
  console.log(`  Will migrate:       ${proposals.length}`);
  console.log(`  Errors (skipped):   ${errors.length}`);

  const willCreate  = proposals.filter(p => p.willCreateCustomer);
  const willReuse   = proposals.filter(p => !p.willCreateCustomer);
  console.log(`\nCustomer resolution:`);
  console.log(`  New Lead to create: ${willCreate.length}`);
  console.log(`  Existing match:     ${willReuse.length}`);

  if (errors.length > 0) {
    console.log('\nSkipped (missing data):');
    for (const e of errors) {
      console.log(`  Quote ${e.quoteId} — ${e.reason}`);
    }
  }

  console.log('\nProposed actions:');
  for (const p of proposals) {
    const date = p.createdAt ? p.createdAt.toISOString().slice(0, 10) : 'unknown';
    const customerLine = p.willCreateCustomer
      ? `NEW Lead "${p.companyName}"`
      : `existing customer ${p.existingCustomerId}`;
    console.log(`  [${date}] Quote ${p.quoteId}`);
    console.log(`    → Inquiry: ${p.companyName} <${p.email}>`);
    console.log(`    → Customer: ${customerLine}`);
    console.log(`    → Deal: "${p.dealTitle}" owner=${p.ownerName}`);
    console.log('');
  }

  if (!APPLY) {
    console.log('⚠  DRY-RUN only — no data written.');
    console.log('   Review the output above, then re-run with --apply to persist changes.');
    await app.close();
    return;
  }

  // ── Apply ─────────────────────────────────────────────────────────────────

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  let migrated = 0;
  const adminUsers = (await userModel
    .find({ role: { $in: ['admin', 'manager'] }, isActive: true })
    .select('_id')
    .lean()
    .exec()) as Array<{ _id: any }>;

  for (const p of proposals) {
    const q = legacyQuotes.find(lq => idStr(lq._id) === p.quoteId)!;

    // 1. Create Inquiry
    const inquiry = await inquiryModel.create({
      companyName:  p.companyName,
      contactName:  (q.contactName || q['name'] || '').trim(),
      email:        p.email,
      phone:        q.phone,
      productType:  q.productType,
      quantity:     q.quantity ? Number(q.quantity) : undefined,
      message:      q.message,
      files:        q.files ?? [],
      source:       'website',
      status:       InquiryStatus.NEW,
    });

    // 2. Find or create customer
    let customerId: string;
    if (p.willCreateCustomer) {
      const newCustomer = await customerModel.create({
        companyName:   p.companyName,
        contactPerson: (q.contactName || q['name'] || '').trim(),
        email:         p.email,
        phone:         q.phone,
        contacts: [{
          contactPerson: (q.contactName || q['name'] || '').trim(),
          email:         p.email,
          phone:         q.phone,
        }],
        source:   'website',
        isActive: true,
      });
      customerId = idStr(newCustomer._id);
    } else {
      customerId = p.existingCustomerId!;
    }

    // 3. Create Deal
    const deal = await dealModel.create({
      title:          p.dealTitle,
      customerId:     new Types.ObjectId(customerId),
      ownerId:        new Types.ObjectId(p.ownerId),
      stageId:        (stage as any)._id,
      stageKey:       stage.key,
      stageEnteredAt: q.createdAt ?? new Date(),
      probability:    stage.probability,
      source:         DealSource.WEBSITE,
      nextStepDate:   today,
      nextStepType:   DealNextStepType.CALL,
      nextStepNote:   `Website inquiry: ${q.message || ''}`.trim(),
      createdBy:      new Types.ObjectId(p.ownerId),
      createdAt:      q.createdAt,
    });

    // 4. Mark inquiry converted
    await inquiryModel.findByIdAndUpdate(inquiry._id, {
      status:     InquiryStatus.CONVERTED,
      customerId: new Types.ObjectId(customerId),
      dealId:     (deal as any)._id,
    });

    // 5. Auto-assign customer to owner if unassigned
    if (!p.willCreateCustomer) {
      const freshCustomer = await customerModel.findById(customerId).exec();
      if (freshCustomer && !freshCustomer.assignedTo) {
        await customerModel.findByIdAndUpdate(customerId, {
          assignedTo: new Types.ObjectId(p.ownerId),
        });
      }
    } else {
      await customerModel.findByIdAndUpdate(customerId, {
        assignedTo: new Types.ObjectId(p.ownerId),
      });
    }

    // 6. Notify admins
    const dealIdStr  = idStr((deal as any)._id);
    const qty        = q.quantity ? `, ${q.quantity} հատ` : '';
    const notifMsg   = `${p.companyName} (${p.email}) — ${q.productType ?? ''}${qty}`;
    for (const admin of adminUsers) {
      await notifModel.create({
        userId: new Types.ObjectId(idStr(admin._id)),
        type:   'order_created',
        title:  'Կայքի հարցում (migration)',
        message: notifMsg,
        link:   `/pipeline?deal=${dealIdStr}`,
        read:   false,
      });
    }

    // 7. Remove legacy quote record
    await quoteModel.findByIdAndDelete(p.quoteId);

    console.log(`  ✅ Migrated quote ${p.quoteId} → inquiry + deal "${p.dealTitle}"`);
    migrated++;
  }

  console.log(`\n✅ Migration complete: ${migrated} records migrated.`);
  await app.close();
}

bootstrap().catch(err => {
  console.error(err);
  process.exit(1);
});
