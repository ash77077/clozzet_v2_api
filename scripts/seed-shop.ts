/* eslint-disable no-console */
/**
 * Shop seed script — DRY RUN ONLY.
 *
 * This script prints what WOULD be inserted into the database but writes nothing.
 * It must only be run with `--dry-run`. Writing to the database is BLOCKED pending
 * explicit approval (see docs/shop/PROGRESS.md prompt 02).
 *
 * Usage:
 *   npx ts-node scripts/seed-shop.ts --dry-run
 */

const args = process.argv.slice(2);
const isDryRun = args.includes('--dry-run');

if (!isDryRun) {
  console.error(
    'ERROR: this script only supports --dry-run. Writing is BLOCKED pending approval. ' +
      'See docs/shop/PROGRESS.md prompt 02.',
  );
  process.exit(1);
}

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

console.log('=== DRY RUN — seed-shop.ts ===');
console.log('\nWould insert into `shop_categories` (' + categories.length + ' docs):');
categories.forEach((c, i) => {
  console.log(
    `  ${i + 1}. ${c.name.en} (${c.name.hy})  slug.en=${c.slug.en}  sortOrder=${c.sortOrder}`,
  );
});

console.log('\nWould upsert into `shop_settings` (1 doc with key="global"):');
console.log(JSON.stringify(defaultSettings, null, 2));

console.log('\n=== END DRY RUN — no data was written ===');
console.log(
  'To actually write this data, approval is required and the write path must be ' +
    'implemented. Currently BLOCKED per docs/shop/PROGRESS.md prompt 02.',
);
