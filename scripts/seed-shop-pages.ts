/* eslint-disable no-console */
/**
 * Shop CMS pages seed script.
 *
 * Seeds the 5 footer-linked storefront pages (delivery, size-guide, about,
 * contact, privacy) with sensible default HY / EN / RU copy so admins have
 * a starting point to edit from the shop admin CMS.
 *
 * Safety: this script is DRY-RUN by default. It prints the documents it
 * would insert and exits. It only writes to the database when the --write
 * flag is passed on the command line. Existing documents (matched by slug)
 * are never overwritten; they are reported as SKIPPED.
 *
 * Usage:
 *   npx ts-node scripts/seed-shop-pages.ts            (dry run — no writes)
 *   npx ts-node scripts/seed-shop-pages.ts --write    (live, after review)
 */

import mongoose from 'mongoose';
import * as dotenv from 'dotenv';
import * as path from 'path';

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const args = process.argv.slice(2);
const isWrite = args.includes('--write');

const MONGODB_URI = process.env.MONGODB_URI;
if (!MONGODB_URI) {
  console.error('ERROR: MONGODB_URI not set in .env');
  process.exit(1);
}

// ─── Data ──────────────────────────────────────────────────────────────────

interface LocalizedString {
  hy: string;
  en: string;
  ru: string;
}

interface SeedPage {
  slug: string;
  title: LocalizedString;
  body: LocalizedString;
  isActive: boolean;
}

const pages: SeedPage[] = [
  {
    slug: 'delivery',
    title: {
      hy: 'Առաքում և վերադարձ',
      en: 'Delivery & Returns',
      ru: 'Доставка и возврат',
    },
    body: {
      hy: `
        <h2>Առաքման եղանակները</h2>
        <p>Մենք առաքում ենք Երևանի ողջ տարածքով և ՀայՓոստի միջոցով՝ ՀՀ մարզեր։</p>
        <ul>
          <li><strong>Երևան՝ սուրհանդակով</strong> — 1–2 աշխատանքային օրում։</li>
          <li><strong>Մարզեր՝ ՀայՓոստով</strong> — 3–7 աշխատանքային օրում։</li>
          <li><strong>Արհեստանոցից վերցնել</strong> — անվճար, պատրաստ 1–2 օրում։</li>
        </ul>
        <h2>Վերադարձի քաղաքականություն</h2>
        <p>Չօգտագործված ապրանքները կարող եք վերադարձնել ստանալու օրվանից 14 օրվա ընթացքում։ Պատվերով արտադրված ապրանքները ենթակա են վերադարձի միայն որակի խնդիրների դեպքում։</p>
      `.trim(),
      en: `
        <h2>Delivery options</h2>
        <p>We deliver across Yerevan and to all Armenian regions via HayPost.</p>
        <ul>
          <li><strong>Yerevan courier</strong> — 1–2 business days.</li>
          <li><strong>HayPost to regions</strong> — 3–7 business days.</li>
          <li><strong>Workshop pickup</strong> — free, ready in 1–2 days.</li>
        </ul>
        <h2>Returns policy</h2>
        <p>Unused items may be returned within 14 days of delivery. Made-to-order items are only eligible for return in case of quality defects.</p>
      `.trim(),
      ru: `
        <h2>Способы доставки</h2>
        <p>Мы доставляем по всему Еревану и в регионы Армении через ХайПост.</p>
        <ul>
          <li><strong>Курьер по Еревану</strong> — 1–2 рабочих дня.</li>
          <li><strong>ХайПост по регионам</strong> — 3–7 рабочих дней.</li>
          <li><strong>Самовывоз из мастерской</strong> — бесплатно, готово за 1–2 дня.</li>
        </ul>
        <h2>Возврат</h2>
        <p>Неиспользованные товары можно вернуть в течение 14 дней с момента получения. Товары, изготовленные под заказ, подлежат возврату только в случае дефекта.</p>
      `.trim(),
    },
    isActive: true,
  },
  {
    slug: 'size-guide',
    title: {
      hy: 'Չափսերի աղյուսակ',
      en: 'Size Guide',
      ru: 'Таблица размеров',
    },
    body: {
      hy: `
        <h2>Ինչպե՞ս չափել</h2>
        <p>Չափումները կատարեք հարթ մակերեսի վրա, ապրանքը պառկած դիրքով։ Արժեքները նշված են սանտիմետրերով։</p>
        <h3>Վերնաշապիկներ (unisex)</h3>
        <ul>
          <li><strong>S</strong> — կրծք 96 սմ, երկարություն 68 սմ</li>
          <li><strong>M</strong> — կրծք 102 սմ, երկարություն 70 սմ</li>
          <li><strong>L</strong> — կրծք 108 սմ, երկարություն 72 սմ</li>
          <li><strong>XL</strong> — կրծք 114 սմ, երկարություն 74 սմ</li>
        </ul>
        <p>Եթե հարցեր ունեք չափսերի վերաբերյալ, գրեք մեզ՝ կօգնենք ընտրել ճիշտը։</p>
      `.trim(),
      en: `
        <h2>How to measure</h2>
        <p>Measure items flat on a surface. All values are in centimetres.</p>
        <h3>T-shirts (unisex)</h3>
        <ul>
          <li><strong>S</strong> — chest 96 cm, length 68 cm</li>
          <li><strong>M</strong> — chest 102 cm, length 70 cm</li>
          <li><strong>L</strong> — chest 108 cm, length 72 cm</li>
          <li><strong>XL</strong> — chest 114 cm, length 74 cm</li>
        </ul>
        <p>Not sure about sizing? Reach out and we'll help you pick the right fit.</p>
      `.trim(),
      ru: `
        <h2>Как измерить</h2>
        <p>Измеряйте изделие в разложенном виде на ровной поверхности. Все значения — в сантиметрах.</p>
        <h3>Футболки (унисекс)</h3>
        <ul>
          <li><strong>S</strong> — грудь 96 см, длина 68 см</li>
          <li><strong>M</strong> — грудь 102 см, длина 70 см</li>
          <li><strong>L</strong> — грудь 108 см, длина 72 см</li>
          <li><strong>XL</strong> — грудь 114 см, длина 74 см</li>
        </ul>
        <p>Если у вас вопросы по размеру — напишите нам, поможем выбрать.</p>
      `.trim(),
    },
    isActive: true,
  },
  {
    slug: 'about',
    title: {
      hy: 'Մեր մասին',
      en: 'About Clozzet',
      ru: 'О нас',
    },
    body: {
      hy: `
        <h2>Ստեղծված Երևանում</h2>
        <p>Clozzet-ը հագուստի արտադրամաս է Երևանում։ Կտորը ընտրում ենք ինքներս, կարում՝ տեղում, և վաճառում ուղղակիորեն՝ առանց միջնորդների։</p>
        <h2>Ի՞նչ ենք անում</h2>
        <p>Մենք արտադրում ենք ամենօրյա հագուստ՝ վերնաշապիկներ, սվիտշներ, հուդիներ, պոլոներ և պայուսակներ։ Եթե ձեր չափսը կամ գույնը պահեստում չէ, կկարենք ձեզ համար պատվերով։</p>
      `.trim(),
      en: `
        <h2>Made in Yerevan</h2>
        <p>Clozzet is a small apparel workshop in Yerevan. We source the fabric, cut and sew on site, and sell directly — no middlemen.</p>
        <h2>What we do</h2>
        <p>We make everyday clothing — T-shirts, sweatshirts, hoodies, polos and bags. If your size or colour isn't in stock, we'll make it to order for you.</p>
      `.trim(),
      ru: `
        <h2>Сделано в Ереване</h2>
        <p>Clozzet — небольшая швейная мастерская в Ереване. Мы сами выбираем ткань, кроим и шьём на месте, продаём напрямую — без посредников.</p>
        <h2>Чем мы занимаемся</h2>
        <p>Мы производим одежду на каждый день: футболки, свитшоты, худи, поло и сумки. Если вашего размера или цвета нет в наличии, мы сошьём на заказ.</p>
      `.trim(),
    },
    isActive: true,
  },
  {
    slug: 'contact',
    title: {
      hy: 'Կապ',
      en: 'Contact',
      ru: 'Контакты',
    },
    body: {
      hy: `
        <h2>Գրեք մեզ</h2>
        <p>Հարցեր պատվերի, չափսերի կամ արտադրության վերաբերյալ։ Պատասխանում ենք 24 ժամվա ընթացքում՝ աշխատանքային օրերին։</p>
        <ul>
          <li><strong>Էլ. փոստ՝</strong> hello&#64;clozzet.am</li>
          <li><strong>Հեռախոս՝</strong> +374 00 000 000</li>
          <li><strong>Հասցե՝</strong> Սեբաստիա 3/10, Երևան</li>
        </ul>
      `.trim(),
      en: `
        <h2>Get in touch</h2>
        <p>Questions about an order, sizing or production. We reply within 24 hours on business days.</p>
        <ul>
          <li><strong>Email:</strong> hello&#64;clozzet.am</li>
          <li><strong>Phone:</strong> +374 00 000 000</li>
          <li><strong>Address:</strong> Sebastia 3/10, Yerevan</li>
        </ul>
      `.trim(),
      ru: `
        <h2>Свяжитесь с нами</h2>
        <p>Вопросы о заказе, размере или производстве. Отвечаем в течение 24 часов в рабочие дни.</p>
        <ul>
          <li><strong>Email:</strong> hello&#64;clozzet.am</li>
          <li><strong>Телефон:</strong> +374 00 000 000</li>
          <li><strong>Адрес:</strong> Себастия 3/10, Ереван</li>
        </ul>
      `.trim(),
    },
    isActive: true,
  },
  {
    slug: 'privacy',
    title: {
      hy: 'Գաղտնիության քաղաքականություն',
      en: 'Privacy Policy',
      ru: 'Политика конфиденциальности',
    },
    body: {
      hy: `
        <h2>Ի՞նչ տվյալներ ենք հավաքում</h2>
        <p>Պատվեր ձևակերպելիս մենք հավաքում ենք ձեր անունը, կոնտակտային տվյալները և առաքման հասցեն՝ բացառապես պատվերը մշակելու և առաքելու համար։</p>
        <h2>Ինչպե՞ս ենք օգտագործում</h2>
        <p>Մենք չենք վաճառում կամ փոխանցում ձեր անձնական տվյալները երրորդ կողմերին, բացառությամբ առաքման ծառայության, որի համար անհրաժեշտ է ձեր հասցեն և հեռախոսահամարը։</p>
        <h2>Ձեր իրավունքները</h2>
        <p>Ցանկացած պահի կարող եք պահանջել ձեր տվյալների հեռացումը, ուղարկելով նամակ hello&#64;clozzet.am հասցեով։</p>
      `.trim(),
      en: `
        <h2>What data we collect</h2>
        <p>When you place an order, we collect your name, contact details and delivery address — only to process and deliver your order.</p>
        <h2>How we use it</h2>
        <p>We do not sell or share your personal data with third parties, except for the delivery provider, which needs your address and phone number.</p>
        <h2>Your rights</h2>
        <p>You can request deletion of your data at any time by emailing hello&#64;clozzet.am.</p>
      `.trim(),
      ru: `
        <h2>Какие данные мы собираем</h2>
        <p>При оформлении заказа мы собираем имя, контактные данные и адрес доставки — исключительно для обработки и доставки заказа.</p>
        <h2>Как мы их используем</h2>
        <p>Мы не продаём и не передаём ваши персональные данные третьим лицам, кроме службы доставки, которой необходим ваш адрес и телефон.</p>
        <h2>Ваши права</h2>
        <p>Вы можете запросить удаление данных в любой момент, написав на hello&#64;clozzet.am.</p>
      `.trim(),
    },
    isActive: true,
  },
];

// ─── Mongoose schema (minimal, matches ShopPage) ────────────────────────────

const LocalizedSchema = { hy: String, en: String, ru: String };

const PageSchema = new mongoose.Schema(
  {
    slug: { type: String, required: true, unique: true },
    title: { type: LocalizedSchema, required: true },
    body: { type: LocalizedSchema, required: true },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, collection: 'shop_pages' },
);

// ─── Report ────────────────────────────────────────────────────────────────

function printReport(): void {
  console.log(
    '=== seed-shop-pages.ts ' +
      (isWrite ? '— LIVE WRITE' : '— DRY RUN (no writes)') +
      ' ===',
  );
  console.log(`\nWould upsert ${pages.length} documents into 'shop_pages':\n`);
  pages.forEach((p, i) => {
    console.log(
      `  ${i + 1}. slug="${p.slug}"  title.hy="${p.title.hy}"  title.en="${p.title.en}"  title.ru="${p.title.ru}"  isActive=${p.isActive}`,
    );
  });
  console.log('');
}

// ─── Main ──────────────────────────────────────────────────────────────────

async function run(): Promise<void> {
  printReport();

  if (!isWrite) {
    console.log(
      '=== END DRY RUN — pass --write after review to apply these changes ===',
    );
    process.exit(0);
  }

  console.log('\nConnecting to', MONGODB_URI, '...');
  await mongoose.connect(MONGODB_URI as string);
  console.log('Connected.\n');

  const PageModel = mongoose.model('ShopPageSeed', PageSchema);

  let inserted = 0;
  let skipped = 0;

  for (const page of pages) {
    const existing = await PageModel.findOne({ slug: page.slug }).lean().exec();
    if (existing) {
      console.log(`  SKIP   slug="${page.slug}" — already exists (not overwritten)`);
      skipped++;
    } else {
      await PageModel.create(page);
      console.log(`  INSERT slug="${page.slug}"`);
      inserted++;
    }
  }

  console.log(`\nPages: ${inserted} inserted, ${skipped} skipped.`);

  await mongoose.disconnect();
  console.log('\n=== DONE ===');
}

run().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
