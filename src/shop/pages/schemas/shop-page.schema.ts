import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

type LocalizedString = { hy: string; en?: string; ru?: string };

@Schema({ timestamps: true, collection: 'shop_pages' })
export class ShopPage extends Document {
  @Prop({ required: true, unique: true })
  slug: string;

  @Prop({ type: Object, required: true })
  title: LocalizedString;

  @Prop({ type: Object, required: true })
  body: LocalizedString;

  @Prop({ default: true })
  isActive: boolean;
}

export const ShopPageSchema = SchemaFactory.createForClass(ShopPage);

ShopPageSchema.index({ slug: 1 }, { unique: true });
ShopPageSchema.index({ isActive: 1 });
