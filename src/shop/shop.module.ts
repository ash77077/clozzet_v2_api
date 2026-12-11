import { Module } from '@nestjs/common';
import { ShopCategoriesModule } from './categories/shop-categories.module';
import { ShopProductsModule } from './products/shop-products.module';
import { ShopBannersModule } from './banners/shop-banners.module';
import { ShopPagesModule } from './pages/shop-pages.module';
import { ShopSettingsModule } from './settings/shop-settings.module';
import { ShopMediaModule } from './media/shop-media.module';

@Module({
  imports: [
    ShopCategoriesModule,
    ShopProductsModule,
    ShopBannersModule,
    ShopPagesModule,
    ShopSettingsModule,
    ShopMediaModule,
  ],
})
export class ShopModule {}
