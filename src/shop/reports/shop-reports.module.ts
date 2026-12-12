import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  ShopOrder,
  ShopOrderSchema,
} from '../shop-orders/schemas/shop-order.schema';
import { ShopReportsService } from './shop-reports.service';
import { ShopReportsController } from './shop-reports.controller';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: ShopOrder.name, schema: ShopOrderSchema },
    ]),
  ],
  controllers: [ShopReportsController],
  providers: [ShopReportsService],
})
export class ShopReportsModule {}
