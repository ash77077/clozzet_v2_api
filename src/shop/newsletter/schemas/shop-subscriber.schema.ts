import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

export type SubscriberLang = 'hy' | 'en' | 'ru';
export type SubscriberStatus = 'active' | 'unsubscribed';

@Schema({ timestamps: true, collection: 'shop_subscribers' })
export class ShopSubscriber extends Document {
  @Prop({ required: true, unique: true, lowercase: true, trim: true })
  email: string;

  @Prop({ enum: ['hy', 'en', 'ru'], default: 'hy' })
  lang: SubscriberLang;

  @Prop({ enum: ['active', 'unsubscribed'], default: 'active', index: true })
  status: SubscriberStatus;

  /** Random token used in unsubscribe links. */
  @Prop({ required: true, index: true })
  unsubscribeToken: string;

  /** Where the subscription came from (footer, checkout, admin...). */
  @Prop({ default: 'footer' })
  source: string;

  @Prop()
  unsubscribedAt?: Date;

  createdAt?: Date;
  updatedAt?: Date;
}

export const ShopSubscriberSchema = SchemaFactory.createForClass(ShopSubscriber);
