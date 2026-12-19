import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

// Dedicated counters collection: findOneAndUpdate({key}, {$inc:{seq:1}})
// yields a monotonic, atomic order number across concurrent requests.
@Schema({ collection: 'shop_order_counters' })
export class ShopOrderCounter extends Document {
  @Prop({ required: true, unique: true })
  key: string;

  @Prop({ required: true, default: 0 })
  seq: number;
}

export const ShopOrderCounterSchema =
  SchemaFactory.createForClass(ShopOrderCounter);
