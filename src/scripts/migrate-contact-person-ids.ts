/**
 * One-time migration: backfill _id on customer contacts and convert
 * deals/quotes that store a contact person's NAME in contactPersonId
 * to store the contact's ObjectId instead.
 *
 * STEP 1 — backup (run manually before --apply):
 *   mongodump --uri="<MONGO_URI>" --collection=customers --out=./backup
 *   mongodump --uri="<MONGO_URI>" --collection=deals     --out=./backup
 *   mongodump --uri="<MONGO_URI>" --collection=quotes    --out=./backup
 *
 * STEP 2 — dry run (default, writes nothing):
 *   npx ts-node -r tsconfig-paths/register src/scripts/migrate-contact-person-ids.ts
 *
 * STEP 3 — review the output, then apply:
 *   npx ts-node -r tsconfig-paths/register src/scripts/migrate-contact-person-ids.ts --apply
 */

import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { Model, Types } from 'mongoose';
import { getModelToken } from '@nestjs/mongoose';
import { Customer } from '../customers/schemas/customer.schema';
import { Deal } from '../deals/schemas/deal.schema';
import { Quote } from '../quotes/schemas/quote.schema';

const APPLY = process.argv.includes('--apply');

// ── helpers ────────────────────────────────────────────────────────────────────

function isObjectId(val: unknown): boolean {
  if (!val) return false;
  return Types.ObjectId.isValid(String(val)) && String(val).length === 24;
}

// ── main ───────────────────────────────────────────────────────────────────────

async function main() {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false });

  const customerModel = app.get<Model<Customer>>(getModelToken(Customer.name));
  const dealModel     = app.get<Model<Deal>>(getModelToken(Deal.name));
  const quoteModel    = app.get<Model<Quote>>(getModelToken(Quote.name));

  console.log(`\n${'='.repeat(60)}`);
  console.log(`  Contact-person ID migration — ${APPLY ? 'APPLY MODE' : 'DRY RUN'}`);
  console.log(`${'='.repeat(60)}\n`);

  // ── 1. Backfill _id on contacts that lack one ─────────────────────────────

  const allCustomers = await customerModel.find({}).lean().exec() as any[];
  let customersNeedingBackfill = 0;
  const contactIdMap = new Map<string, Map<string, string>>();
  // contactIdMap: customerId → Map<contactPersonName, contactId (string)>

  for (const customer of allCustomers) {
    const contacts: any[] = customer.contacts ?? [];
    const nameToId = new Map<string, string>();
    let hasGap = false;

    for (const c of contacts) {
      if (!c._id) {
        hasGap = true;
      }
    }

    if (hasGap) {
      customersNeedingBackfill++;
      // Assign new ObjectIds locally so we can use them in the report
      const updatedContacts = contacts.map((c: any) => ({
        ...c,
        _id: c._id ?? new Types.ObjectId(),
      }));
      updatedContacts.forEach((c: any) => nameToId.set(c.contactPerson, String(c._id)));

      if (APPLY) {
        await customerModel.updateOne(
          { _id: customer._id },
          { $set: { contacts: updatedContacts } },
        );
      }
    } else {
      contacts.forEach((c: any) => nameToId.set(c.contactPerson, String(c._id)));
    }

    contactIdMap.set(String(customer._id), nameToId);
  }

  console.log(`Customers with contacts needing _id backfill: ${customersNeedingBackfill}`);

  // ── 2. Find deals with a name stored in contactPersonId ───────────────────

  const allDeals = await dealModel.find({ contactPersonId: { $exists: true, $ne: null } }).lean().exec() as any[];
  const dealUpdates: { id: string; oldVal: string; newVal: string; customerName?: string }[] = [];
  const dealUnresolved: { id: string; val: string; customerName?: string }[] = [];

  for (const deal of allDeals) {
    const val = deal.contactPersonId;
    if (!val || isObjectId(val)) continue; // already an ObjectId or empty — skip

    const nameToId = contactIdMap.get(String(deal.customerId));
    const newId = nameToId?.get(val);
    const customerDoc = allCustomers.find((c: any) => String(c._id) === String(deal.customerId));

    if (newId) {
      dealUpdates.push({ id: String(deal._id), oldVal: val, newVal: newId, customerName: customerDoc?.companyName });
    } else {
      dealUnresolved.push({ id: String(deal._id), val, customerName: customerDoc?.companyName });
    }
  }

  console.log(`\nDeals to update (name → ObjectId): ${dealUpdates.length}`);
  for (const u of dealUpdates) {
    console.log(`  [${u.id}] ${u.customerName ?? '?'}: "${u.oldVal}" → ${u.newVal}`);
  }

  if (dealUnresolved.length > 0) {
    console.log(`\nDeals with unresolvable contactPersonId (will be cleared): ${dealUnresolved.length}`);
    for (const u of dealUnresolved) {
      console.log(`  [${u.id}] ${u.customerName ?? '?'}: "${u.val}"`);
    }
  }

  if (APPLY) {
    for (const u of dealUpdates) {
      await dealModel.updateOne({ _id: u.id }, { $set: { contactPersonId: new Types.ObjectId(u.newVal) } });
    }
    for (const u of dealUnresolved) {
      await dealModel.updateOne({ _id: u.id }, { $set: { contactPersonId: null } });
    }
    console.log(`\n✓ Deals updated.`);
  }

  // ── 3. Find quotes with a name stored in contactPersonId ─────────────────

  const allQuotes = await quoteModel.find({ contactPersonId: { $exists: true, $ne: null } }).lean().exec() as any[];
  const quoteUpdates: { id: string; number: string; oldVal: string; newVal: string }[] = [];
  const quoteUnresolved: { id: string; number: string; val: string }[] = [];

  for (const quote of allQuotes) {
    const val = quote.contactPersonId;
    if (!val || isObjectId(val)) continue;

    const nameToId = contactIdMap.get(String(quote.customerId));
    const newId = nameToId?.get(val);

    if (newId) {
      quoteUpdates.push({ id: String(quote._id), number: quote.number, oldVal: val, newVal: newId });
    } else {
      quoteUnresolved.push({ id: String(quote._id), number: quote.number, val });
    }
  }

  console.log(`\nQuotes to update (name → ObjectId): ${quoteUpdates.length}`);
  for (const u of quoteUpdates) {
    console.log(`  [${u.number}] "${u.oldVal}" → ${u.newVal}`);
  }

  if (quoteUnresolved.length > 0) {
    console.log(`\nQuotes with unresolvable contactPersonId (will be cleared): ${quoteUnresolved.length}`);
    for (const u of quoteUnresolved) {
      console.log(`  [${u.number}] "${u.val}"`);
    }
  }

  if (APPLY) {
    for (const u of quoteUpdates) {
      await quoteModel.updateOne({ _id: u.id }, { $set: { contactPersonId: u.newVal } });
    }
    for (const u of quoteUnresolved) {
      await quoteModel.updateOne({ _id: u.id }, { $set: { contactPersonId: null } });
    }
    console.log(`\n✓ Quotes updated.`);
  }

  // ── Summary ───────────────────────────────────────────────────────────────

  console.log(`\n${'='.repeat(60)}`);
  if (APPLY) {
    console.log('  Migration complete.');
  } else {
    console.log('  DRY RUN complete — nothing was written.');
    console.log('  Review the report above, then run with --apply.');
  }
  console.log(`${'='.repeat(60)}\n`);

  await app.close();
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
