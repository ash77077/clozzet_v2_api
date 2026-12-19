import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ShopPage, ShopPageSchema } from './schemas/shop-page.schema';
import { ShopPagesService } from './shop-pages.service';
import {
  ShopPagesAdminController,
  ShopPagesPublicController,
} from './shop-pages.controller';

@Module({
  imports: [MongooseModule.forFeature([{ name: ShopPage.name, schema: ShopPageSchema }])],
  controllers: [ShopPagesPublicController, ShopPagesAdminController],
  providers: [ShopPagesService],
  exports: [ShopPagesService],
})
export class ShopPagesModule {}
