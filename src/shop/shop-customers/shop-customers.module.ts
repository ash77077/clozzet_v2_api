import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  ShopCustomer,
  ShopCustomerSchema,
} from './schemas/shop-customer.schema';
import {
  ShopOrder,
  ShopOrderSchema,
} from '../shop-orders/schemas/shop-order.schema';
import { ShopCustomersService } from './shop-customers.service';
import { ShopMeController } from './shop-me.controller';
import { ShopCustomersAdminController } from './shop-customers.admin.controller';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: ShopCustomer.name, schema: ShopCustomerSchema },
      // Re-register ShopOrder here with the same schema to avoid a circular
      // import on ShopOrdersModule. The underlying collection is the same.
      { name: ShopOrder.name, schema: ShopOrderSchema },
    ]),
  ],
  controllers: [ShopMeController, ShopCustomersAdminController],
  providers: [ShopCustomersService],
  exports: [ShopCustomersService, MongooseModule],
})
export class ShopCustomersModule {}
