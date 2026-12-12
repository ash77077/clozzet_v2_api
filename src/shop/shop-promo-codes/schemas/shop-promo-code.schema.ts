import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

@Schema({ timestamps: true, collection: 'shop_promo_codes' })
export class ShopPromoCode extends Document {
  @Prop({ required: true, unique: true, uppercase: true, trim: true })
  code: string;

  @Prop({ enum: ['percent', 'fixed'], required: true })
  type: 'percent' | 'fixed';

  // percent → 0..100, fixed → AMD amount
  @Prop({ required: true, min: 0 })
  value: number;

  @Prop({ min: 0 })
  minOrderAmount?: number;

  @Prop({ min: 0 })
  maxUsages?: number;

  @Prop({ default: 0, min: 0 })
  usedCount: number;

  @Prop()
  expiresAt?: Date;

  @Prop({ default: true })
  isActive: boolean;

  @Prop({ type: [Types.ObjectId], ref: 'ShopCategory', default: [] })
  appliesToCategories?: Types.ObjectId[];

  @Prop({ type: [Types.ObjectId], ref: 'ShopProduct', default: [] })
  appliesToProducts?: Types.ObjectId[];
}

export const ShopPromoCodeSchema = SchemaFactory.createForClass(ShopPromoCode);

ShopPromoCodeSchema.index({ isActive: 1, expiresAt: 1 });
