import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  ShopPromoCode,
  ShopPromoCodeSchema,
} from './schemas/shop-promo-code.schema';
import { ShopPromoCodesService } from './shop-promo-codes.service';
import { ShopPromoCodesAdminController } from './shop-promo-codes.admin.controller';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: ShopPromoCode.name, schema: ShopPromoCodeSchema },
    ]),
  ],
  controllers: [ShopPromoCodesAdminController],
  providers: [ShopPromoCodesService],
  exports: [ShopPromoCodesService, MongooseModule],
})
export class ShopPromoCodesModule {}
