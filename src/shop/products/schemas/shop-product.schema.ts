import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';
import { ShopImage } from '../../common/types';

type LocalizedString = { hy: string; en?: string; ru?: string };

@Schema({ _id: false })
export class ProductVariant {
  @Prop({ required: true })
  sku: string;

  @Prop({ required: true })
  colorKey: string;

  @Prop({ required: true })
  size: string;

  @Prop({ default: 0, min: 0 })
  stock: number;

  @Prop({ enum: ['made_to_order', 'sold_out'], default: 'sold_out' })
  whenOutOfStock: string;

  @Prop({ default: true })
  isActive: boolean;
}

export const ProductVariantSchema = SchemaFactory.createForClass(ProductVariant);

@Schema({ _id: false })
export class ProductColor {
  @Prop({ required: true })
  key: string;

  @Prop({ type: Object, required: true })
  name: LocalizedString;

  @Prop({ required: true })
  hex: string;

  @Prop({ type: [Object], default: [] })
  images: ShopImage[];
}

export const ProductColorSchema = SchemaFactory.createForClass(ProductColor);

@Schema({ timestamps: true, collection: 'shop_products' })
export class ShopProduct extends Document {
  @Prop({ type: Object, required: true })
  name: LocalizedString;

  @Prop({ type: Object, required: true })
  slug: LocalizedString;

  @Prop({ type: Object, required: true })
  description: LocalizedString;

  @Prop({ type: Object })
  composition?: LocalizedString;

  @Prop({ type: Object })
  care?: LocalizedString;

  @Prop({ type: Types.ObjectId, ref: 'ShopCategory', required: true })
  categoryId: Types.ObjectId;

  @Prop({ required: true, min: 0 })
  price: number;

  @Prop({ min: 0 })
  compareAtPrice?: number;

  @Prop({ enum: ['draft', 'active', 'hidden'], default: 'draft' })
  status: string;

  @Prop({ default: false })
  declare isNew: boolean;

  @Prop({ default: 0 })
  sortOrder: number;

  @Prop({ type: [String], default: [] })
  tags: string[];

  @Prop({ type: [ProductColorSchema], default: [] })
  colors: ProductColor[];

  @Prop({ type: [String], default: [] })
  sizes: string[];

  @Prop({ type: [ProductVariantSchema], default: [] })
  variants: ProductVariant[];

  @Prop({ default: 14 })
  madeToOrderDays: number;

  @Prop({ type: [Types.ObjectId], ref: 'ShopProduct', default: [] })
  relatedProductIds: Types.ObjectId[];

  @Prop({ type: Object })
  seo?: {
    title?: LocalizedString;
    description?: LocalizedString;
  };
}

export const ShopProductSchema = SchemaFactory.createForClass(ShopProduct);

ShopProductSchema.index({ 'slug.hy': 1 }, { unique: true, sparse: true });
ShopProductSchema.index({ 'slug.en': 1 }, { unique: true, sparse: true });
ShopProductSchema.index({ 'slug.ru': 1 }, { unique: true, sparse: true });
ShopProductSchema.index({ categoryId: 1, status: 1, sortOrder: 1 });
ShopProductSchema.index({ 'variants.sku': 1 }, { unique: true, sparse: true });
ShopProductSchema.index({ status: 1, createdAt: -1 });
ShopProductSchema.index({ status: 1, price: 1 });
