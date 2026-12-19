import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ShopOrder, ShopOrderSchema } from '../shop-orders/schemas/shop-order.schema';
import { ShopProduct, ShopProductSchema } from '../products/schemas/shop-product.schema';
import { ShopSettings, ShopSettingsSchema } from '../settings/schemas/shop-settings.schema';
import { ShopReportsService } from './shop-reports.service';
import { ShopReportsController } from './shop-reports.controller';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: ShopOrder.name, schema: ShopOrderSchema },
      { name: ShopProduct.name, schema: ShopProductSchema },
      { name: ShopSettings.name, schema: ShopSettingsSchema },
    ]),
  ],
  controllers: [ShopReportsController],
  providers: [ShopReportsService],
})
export class ShopReportsModule {}
