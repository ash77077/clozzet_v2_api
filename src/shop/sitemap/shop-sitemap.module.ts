import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';

import {
  ShopCategory,
  ShopCategorySchema,
} from '../categories/schemas/shop-category.schema';
import {
  ShopProduct,
  ShopProductSchema,
} from '../products/schemas/shop-product.schema';
import {
  ShopPage,
  ShopPageSchema,
} from '../pages/schemas/shop-page.schema';
import { ShopSitemapController } from './shop-sitemap.controller';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: ShopCategory.name, schema: ShopCategorySchema },
      { name: ShopProduct.name, schema: ShopProductSchema },
      { name: ShopPage.name, schema: ShopPageSchema },
    ]),
  ],
  controllers: [ShopSitemapController],
})
export class ShopSitemapModule {}
