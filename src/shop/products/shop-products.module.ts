import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ShopProduct, ShopProductSchema } from './schemas/shop-product.schema';
import { ShopCategory, ShopCategorySchema } from '../categories/schemas/shop-category.schema';
import { ShopProductsService } from './shop-products.service';
import {
  ShopProductsAdminController,
  ShopProductsPublicController,
} from './shop-products.controller';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: ShopProduct.name, schema: ShopProductSchema },
      { name: ShopCategory.name, schema: ShopCategorySchema },
    ]),
  ],
  controllers: [ShopProductsPublicController, ShopProductsAdminController],
  providers: [ShopProductsService],
  exports: [ShopProductsService],
})
export class ShopProductsModule {}
