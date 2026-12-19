import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';
import type { ShopImage } from '../../common/types';

type LocalizedString = { hy: string; en?: string; ru?: string };

@Schema({ timestamps: true, collection: 'shop_categories' })
export class ShopCategory extends Document {
  @Prop({ type: Object, required: true })
  name: LocalizedString;

  @Prop({ type: Object, required: true })
  slug: LocalizedString;

  @Prop({ type: Object })
  description?: LocalizedString;

  @Prop({ type: Object })
  heroImage?: ShopImage;

  @Prop({ default: 0 })
  sortOrder: number;

  @Prop({ default: true })
  isActive: boolean;

  @Prop({ type: Object })
  seo?: {
    title?: LocalizedString;
    description?: LocalizedString;
  };
}

export const ShopCategorySchema = SchemaFactory.createForClass(ShopCategory);

ShopCategorySchema.index({ 'slug.hy': 1 }, { unique: true, sparse: true });
ShopCategorySchema.index({ 'slug.en': 1 }, { unique: true, sparse: true });
ShopCategorySchema.index({ 'slug.ru': 1 }, { unique: true, sparse: true });
ShopCategorySchema.index({ sortOrder: 1 });
ShopCategorySchema.index({ isActive: 1, sortOrder: 1 });
