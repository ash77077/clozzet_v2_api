import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';
import type { ShopImage } from '../../common/types';

type LocalizedString = { hy: string; en?: string; ru?: string };

export const BANNER_PLACEMENTS = ['home_hero', 'home_story', 'announcement'] as const;
export type BannerPlacement = (typeof BANNER_PLACEMENTS)[number];

@Schema({ timestamps: true, collection: 'shop_banners' })
export class ShopBanner extends Document {
  @Prop({ required: true, enum: BANNER_PLACEMENTS })
  placement: BannerPlacement;

  @Prop({ type: Object, required: true })
  title: LocalizedString;

  @Prop({ type: Object })
  text?: LocalizedString;

  @Prop({ type: Object })
  ctaLabel?: LocalizedString;

  @Prop()
  ctaUrl?: string;

  @Prop({ type: Object })
  image?: ShopImage;

  @Prop({ default: true })
  isActive: boolean;

  @Prop({ default: 0 })
  sortOrder: number;
}

export const ShopBannerSchema = SchemaFactory.createForClass(ShopBanner);

ShopBannerSchema.index({ placement: 1, isActive: 1, sortOrder: 1 });
