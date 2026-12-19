import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';

import { ShopOrder, ShopOrderSchema } from './schemas/shop-order.schema';
import {
  ShopOrderCounter,
  ShopOrderCounterSchema,
} from './schemas/shop-order-counter.schema';
import {
  ShopProduct,
  ShopProductSchema,
} from '../products/schemas/shop-product.schema';
import {
  ShopPromoCode,
  ShopPromoCodeSchema,
} from '../shop-promo-codes/schemas/shop-promo-code.schema';
import {
  ShopSettings,
  ShopSettingsSchema,
} from '../settings/schemas/shop-settings.schema';

import { ShopOrdersService } from './shop-orders.service';
import { ShopOrdersScheduler } from './shop-orders.scheduler';
import { ShopOrdersPublicController } from './shop-orders.public.controller';
import { ShopOrdersAdminController } from './shop-orders.admin.controller';
import { MockPaymentController } from './mock-payment.controller';
import { PaymentsModule } from '../payments/payments.module';
import { ShopNotificationsModule } from '../notifications/shop-notifications.module';
import { FiscalModule } from '../fiscal/fiscal.module';

@Module({
  imports: [
    ConfigModule,
    PaymentsModule,
    ShopNotificationsModule,
    FiscalModule,
    MongooseModule.forFeature([
      { name: ShopOrder.name, schema: ShopOrderSchema },
      { name: ShopOrderCounter.name, schema: ShopOrderCounterSchema },
      { name: ShopProduct.name, schema: ShopProductSchema },
      { name: ShopPromoCode.name, schema: ShopPromoCodeSchema },
      { name: ShopSettings.name, schema: ShopSettingsSchema },
    ]),
  ],
  controllers: [
    ShopOrdersPublicController,
    ShopOrdersAdminController,
    MockPaymentController,
  ],
  providers: [ShopOrdersService, ShopOrdersScheduler],
  exports: [ShopOrdersService],
})
export class ShopOrdersModule {}
