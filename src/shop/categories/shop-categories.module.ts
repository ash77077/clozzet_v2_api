import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ShopCategory, ShopCategorySchema } from './schemas/shop-category.schema';
import { ShopProduct, ShopProductSchema } from '../products/schemas/shop-product.schema';
import { ShopCategoriesService } from './shop-categories.service';
import {
  ShopCategoriesAdminController,
  ShopCategoriesPublicController,
} from './shop-categories.controller';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: ShopCategory.name, schema: ShopCategorySchema },
      { name: ShopProduct.name, schema: ShopProductSchema },
    ]),
  ],
  controllers: [ShopCategoriesPublicController, ShopCategoriesAdminController],
  providers: [ShopCategoriesService],
  exports: [ShopCategoriesService],
})
export class ShopCategoriesModule {}
