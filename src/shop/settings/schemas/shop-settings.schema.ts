import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

type LocalizedString = { hy: string; en?: string; ru?: string };

@Schema({ _id: false })
export class ShopDeliveryPrices {
  @Prop({ required: true, default: 500, min: 0 })
  courier_yerevan: number;

  @Prop({ required: true, default: 1500, min: 0 })
  haypost: number;
}

export const ShopDeliveryPricesSchema = SchemaFactory.createForClass(ShopDeliveryPrices);

@Schema({ _id: false })
export class ShopNotifications {
  @Prop({ type: [String], default: [] })
  emails: string[];

  @Prop({ type: [String], default: [] })
  telegramChatIds: string[];
}

export const ShopNotificationsSchema = SchemaFactory.createForClass(ShopNotifications);

@Schema({ timestamps: true, collection: 'shop_settings' })
export class ShopSettings extends Document {
  // Singleton marker so we can upsert a single doc deterministically.
  @Prop({ required: true, unique: true, default: 'global' })
  key: string;

  @Prop({ type: ShopDeliveryPricesSchema, required: true, default: () => ({}) })
  deliveryPrices: ShopDeliveryPrices;

  @Prop({ min: 0 })
  freeDeliveryThreshold?: number;

  @Prop({ type: Object, required: true })
  pickupAddress: LocalizedString;

  @Prop({ default: 14, min: 0 })
  defaultMadeToOrderDays: number;

  @Prop({ default: 2, min: 0 })
  lowStockThreshold: number;

  @Prop({ type: ShopNotificationsSchema, required: true, default: () => ({}) })
  notifications: ShopNotifications;

  @Prop({ default: 'CS' })
  orderNumberPrefix: string;
}

export const ShopSettingsSchema = SchemaFactory.createForClass(ShopSettings);
