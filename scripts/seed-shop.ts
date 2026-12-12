/* eslint-disable no-console */
/**
 * Shop seed script.
 *
 * Inserts the 5 base categories and upserts the shop_settings singleton.
 * Skips any category whose slug.en already exists (idempotent).
 *
 * Usage:
 *   npx ts-node scripts/seed-shop.ts --dry-run   (print only, no writes)
 *   npx ts-node scripts/seed-shop.ts              (write to local DB)
 */

import mongoose from 'mongoose';
import * as dotenv from 'dotenv';
import * as path from 'path';

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const args = process.argv.slice(2);
const isDryRun = args.includes('--dry-run');

const MONGODB_URI = process.env.MONGODB_URI;
if (!MONGODB_URI) {
  console.error('ERROR: MONGODB_URI not set in .env');
  process.exit(1);
}

// ─── Data ──────────────────────────────────────────────────────────────────

const categories = [
  {
    name: { hy: 'Վերնաշապիկ', en: 'T-shirts', ru: 'Футболки' },
    slug: { hy: 'vernashapik', en: 't-shirts', ru: 'futbolki' },
    sortOrder: 0,
    isActive: true,
  },
  {
    name: { hy: 'Սվիտշ', en: 'Sweatshirts', ru: 'Свитшоты' },
    slug: { hy: 'svitch', en: 'sweatshirts', ru: 'svitshoty' },
    sortOrder: 1,
    isActive: true,
  },
  {
    name: { hy: 'Հուդի', en: 'Hoodies', ru: 'Худи' },
    slug: { hy: 'hudi', en: 'hoodies', ru: 'hudi' },
    sortOrder: 2,
    isActive: true,
  },
  {
    name: { hy: 'Պոլո', en: 'Polo', ru: 'Поло' },
    slug: { hy: 'polo', en: 'polo', ru: 'polo' },
    sortOrder: 3,
    isActive: true,
  },
  {
    name: { hy: 'Պայուսակ', en: 'Bags', ru: 'Сумки' },
    slug: { hy: 'payusak', en: 'bags', ru: 'sumki' },
    sortOrder: 4,
    isActive: true,
  },
];

const defaultSettings = {
  key: 'global',
  deliveryPrices: { courier_yerevan: 500, haypost: 1500 },
  freeDeliveryThreshold: 15000,
  pickupAddress: {
    hy: 'Սեբաստիա 3/10, Երևան',
    en: 'Sebastia 3/10, Yerevan',
    ru: 'Себастия 3/10, Ереван',
  },
  defaultMadeToOrderDays: 14,
  lowStockThreshold: 2,
  notifications: { emails: [] as string[], telegramChatIds: [] as string[] },
  orderNumberPrefix: 'CS',
};

// ─── Schemas (minimal, raw mongoose) ──────────────────────────────────────

const LocalizedSchema = { hy: String, en: String, ru: String };

const CategorySchema = new mongoose.Schema(
  {
    name: { type: LocalizedSchema, required: true },
    slug: { type: LocalizedSchema, required: true },
    sortOrder: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, collection: 'shop_categories' },
);

const SettingsSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    deliveryPrices: {
      courier_yerevan: { type: Number, default: 500 },
      haypost: { type: Number, default: 1500 },
    },
    freeDeliveryThreshold: Number,
    pickupAddress: LocalizedSchema,
    defaultMadeToOrderDays: { type: Number, default: 14 },
    lowStockThreshold: { type: Number, default: 2 },
    notifications: {
      emails: [String],
      telegramChatIds: [String],
    },
    orderNumberPrefix: { type: String, default: 'CS' },
  },
  { timestamps: true, collection: 'shop_settings' },
);

// ─── Dry run ───────────────────────────────────────────────────────────────

console.log('=== seed-shop.ts' + (isDryRun ? ' — DRY RUN' : ' — LIVE WRITE') + ' ===');
console.log('\nWould insert into `shop_categories` (' + categories.length + ' docs):');
categories.forEach((c, i) => {
  console.log(
    `  ${i + 1}. ${c.name.en} (${c.name.hy})  slug.en=${c.slug.en}  sortOrder=${c.sortOrder}`,
  );
});
console.log('\nWould upsert into `shop_settings` (key="global"):');
console.log(JSON.stringify(defaultSettings, null, 2));

if (isDryRun) {
  console.log('\n=== END DRY RUN — no data was written ===');
  process.exit(0);
}

// ─── Live write ────────────────────────────────────────────────────────────

async function run() {
  console.log('\nConnecting to', MONGODB_URI, '...');
  await mongoose.connect(MONGODB_URI as string);
  console.log('Connected.');

  const CategoryModel = mongoose.model('ShopCategorySeed', CategorySchema);
  const SettingsModel = mongoose.model('ShopSettingsSeed', SettingsSchema);

  let inserted = 0;
  let skipped = 0;

  for (const cat of categories) {
    const existing = await CategoryModel.findOne({ 'slug.en': cat.slug.en });
    if (existing) {
      console.log(`  SKIP  ${cat.name.en} — slug.en already exists`);
      skipped++;
    } else {
      await CategoryModel.create(cat);
      console.log(`  INSERT ${cat.name.en}`);
      inserted++;
    }
  }

  console.log(`\nCategories: ${inserted} inserted, ${skipped} skipped.`);

  // Upsert settings singleton
  const result = await SettingsModel.findOneAndUpdate(
    { key: 'global' },
    { $setOnInsert: defaultSettings },
    { upsert: true, new: false },
  );
  if (result) {
    console.log('Settings: already existed — not overwritten.');
  } else {
    console.log('Settings: inserted default settings doc.');
  }

  await mongoose.disconnect();
  console.log('\n=== DONE ===');
}

run().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
