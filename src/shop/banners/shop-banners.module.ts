import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ShopBanner, ShopBannerSchema } from './schemas/shop-banner.schema';
import { ShopBannersService } from './shop-banners.service';
import {
  ShopBannersAdminController,
  ShopBannersPublicController,
} from './shop-banners.controller';

@Module({
  imports: [MongooseModule.forFeature([{ name: ShopBanner.name, schema: ShopBannerSchema }])],
  controllers: [ShopBannersPublicController, ShopBannersAdminController],
  providers: [ShopBannersService],
  exports: [ShopBannersService],
})
export class ShopBannersModule {}
