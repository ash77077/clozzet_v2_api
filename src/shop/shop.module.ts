import { Module } from '@nestjs/common';
import { ShopCategoriesModule } from './categories/shop-categories.module';
import { ShopProductsModule } from './products/shop-products.module';
import { ShopBannersModule } from './banners/shop-banners.module';
import { ShopPagesModule } from './pages/shop-pages.module';
import { ShopSettingsModule } from './settings/shop-settings.module';
import { ShopMediaModule } from './media/shop-media.module';
import { ShopOrdersModule } from './shop-orders/shop-orders.module';
import { ShopPromoCodesModule } from './shop-promo-codes/shop-promo-codes.module';
import { PaymentsModule } from './payments/payments.module';
import { ShopCustomersModule } from './shop-customers/shop-customers.module';
import { ShopAuthModule } from './shop-auth/shop-auth.module';
import { ShopReportsModule } from './reports/shop-reports.module';
import { ShopNotificationsModule } from './notifications/shop-notifications.module';
import { FiscalModule } from './fiscal/fiscal.module';
import { ShopSitemapModule } from './sitemap/shop-sitemap.module';
import { ShopNewsletterModule } from './newsletter/shop-newsletter.module';

@Module({
  imports: [
    ShopCategoriesModule,
    ShopProductsModule,
    ShopBannersModule,
    ShopPagesModule,
    ShopSettingsModule,
    ShopMediaModule,
    ShopPromoCodesModule,
    PaymentsModule,
    ShopOrdersModule,
    ShopCustomersModule,
    ShopAuthModule,
    ShopReportsModule,
    ShopNotificationsModule,
    FiscalModule,
    ShopSitemapModule,
    ShopNewsletterModule,
  ],
})
export class ShopModule {}
