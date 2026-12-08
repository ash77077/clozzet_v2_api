/**
 * rebuild-deal-quote-ids.mjs
 *
 * Rebuilds deal.quoteIds by scanning the quotes collection.
 *
 * Usage:
 *   node scripts/rebuild-deal-quote-ids.mjs            # dry run (safe, prints report)
 *   node scripts/rebuild-deal-quote-ids.mjs --apply    # writes changes to MongoDB
 *
 * The script reads MONGODB_URI from clozzet-backend/.env (same as the app).
 */

import { readFileSync } from 'fs';
import { createConnection } from 'mongoose';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

// ── Load .env ──────────────────────────────────────────────────────────────
const __dirname = dirname(fileURLToPath(import.meta.url));
const envPath = join(__dirname, '..', '.env');
let mongoUri = process.env.MONGODB_URI;
if (!mongoUri) {
  try {
    const envContent = readFileSync(envPath, 'utf8');
    for (const line of envContent.split('\n')) {
      const [key, ...rest] = line.split('=');
      if (key?.trim() === 'MONGODB_URI') {
        mongoUri = rest.join('=').trim();
        break;
      }
    }
  } catch {
    console.error('Could not read .env file at', envPath);
    process.exit(1);
  }
}
if (!mongoUri) {
  console.error('MONGODB_URI not set');
  process.exit(1);
}

const DRY_RUN = !process.argv.includes('--apply');

// ── Connect ────────────────────────────────────────────────────────────────
console.log(`Connecting to ${mongoUri} …`);
const conn = await createConnection(mongoUri).asPromise();

const quotes = conn.collection('quotes');
const deals  = conn.collection('deals');

// ── Build map: dealId → Set<quoteId> ──────────────────────────────────────
const dealQuoteMap = new Map(); // string dealId → Set<string quoteId>

const cursor = quotes.find(
  { dealId: { $exists: true, $ne: null } },
  { projection: { _id: 1, dealId: 1, number: 1, status: 1 } },
);

let totalQuotes = 0;
await cursor.forEach((q) => {
  totalQuotes++;
  const dealId = q.dealId.toString();
  const quoteId = q._id.toString();
  if (!dealQuoteMap.has(dealId)) dealQuoteMap.set(dealId, new Set());
  dealQuoteMap.get(dealId).add(quoteId);
});

console.log(`\nFound ${totalQuotes} quotes linked to ${dealQuoteMap.size} deals.\n`);

// ── Compare with current deal.quoteIds ────────────────────────────────────
let dealsNeedingUpdate = 0;
let quoteIdsToAdd = 0;

const report = [];

for (const [dealId, expectedSet] of dealQuoteMap) {
  let deal;
  try {
    const { ObjectId } = (await import('mongoose')).Types;
    deal = await deals.findOne({ _id: new ObjectId(dealId) }, { projection: { _id: 1, title: 1, quoteIds: 1 } });
  } catch {
    report.push({ dealId, error: 'invalid ObjectId or not found' });
    continue;
  }
  if (!deal) {
    report.push({ dealId, error: 'deal not found' });
    continue;
  }

  const existing = new Set((deal.quoteIds ?? []).map(String));
  const missing = [...expectedSet].filter(id => !existing.has(id));

  if (missing.length > 0) {
    dealsNeedingUpdate++;
    quoteIdsToAdd += missing.length;
    report.push({
      dealId,
      title: deal.title,
      currentCount: existing.size,
      expectedCount: expectedSet.size,
      missing,
    });
  }
}

// ── Print report ──────────────────────────────────────────────────────────
if (report.length === 0) {
  console.log('✅  All deal.quoteIds are already up to date. Nothing to do.');
} else {
  console.log(`Deals needing update: ${dealsNeedingUpdate}`);
  console.log(`Quote IDs to add:     ${quoteIdsToAdd}`);
  console.log('');
  for (const row of report) {
    if (row.error) {
      console.log(`  ⚠  deal ${row.dealId}: ${row.error}`);
    } else {
      console.log(`  deal "${row.title}" (${row.dealId})`);
      console.log(`       current quoteIds: ${row.currentCount}, expected: ${row.expectedCount}`);
      console.log(`       missing: ${row.missing.join(', ')}`);
    }
  }
}

// ── Apply (only when --apply flag is passed) ──────────────────────────────
if (DRY_RUN) {
  console.log('\n── DRY RUN — no data was written ──────────────────────────────────────');
  console.log('Re-run with --apply to perform the update.');
} else {
  if (dealsNeedingUpdate === 0) {
    console.log('\nNothing to apply.');
  } else {
    console.log('\nApplying updates …');
    const { ObjectId } = (await import('mongoose')).Types;
    let updated = 0;
    for (const row of report) {
      if (row.error || !row.missing?.length) continue;
      await deals.updateOne(
        { _id: new ObjectId(row.dealId) },
        { $addToSet: { quoteIds: { $each: row.missing } } },
      );
      updated++;
    }
    console.log(`✅  Updated ${updated} deals.`);
  }
}

await conn.close();
