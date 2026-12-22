import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

type LocalizedString = { hy: string; en?: string; ru?: string };

export type CampaignStatus = 'draft' | 'sending' | 'sent' | 'failed';

@Schema({ timestamps: true, collection: 'shop_campaigns' })
export class ShopCampaign extends Document {
  @Prop({ type: Object, required: true })
  subject: LocalizedString;

  @Prop({ type: Object, default: { hy: '' } })
  heading: LocalizedString;

  @Prop({ type: Object, default: { hy: '' } })
  intro: LocalizedString;

  @Prop({ type: Object, default: { hy: '' } })
  ctaLabel: LocalizedString;

  @Prop({ type: [Types.ObjectId], ref: 'ShopProduct', default: [] })
  productIds: Types.ObjectId[];

  @Prop({ enum: ['draft', 'sending', 'sent', 'failed'], default: 'draft', index: true })
  status: CampaignStatus;

  @Prop({ default: 0 })
  recipientsCount: number;

  @Prop({ default: 0 })
  sentCount: number;

  @Prop({ default: 0 })
  failedCount: number;

  @Prop()
  sentAt?: Date;

  createdAt?: Date;
  updatedAt?: Date;
}

export const ShopCampaignSchema = SchemaFactory.createForClass(ShopCampaign);
