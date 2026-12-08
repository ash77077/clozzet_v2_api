import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type InquiryDocument = Inquiry & Document;

export enum InquiryStatus {
  NEW = 'new',
  CONVERTED = 'converted',
  SPAM = 'spam',
}

@Schema({ timestamps: true })
export class Inquiry extends Document {
  @Prop({ required: true })
  companyName: string;

  @Prop({ required: true })
  contactName: string;

  @Prop({ required: true })
  email: string;

  @Prop()
  phone?: string;

  @Prop()
  productType?: string;

  @Prop({ type: Number })
  quantity?: number;

  @Prop()
  message?: string;

  @Prop({ type: [String], default: [] })
  files: string[];

  @Prop({ type: String, default: 'website' })
  source: string;

  @Prop({
    type: String,
    enum: Object.values(InquiryStatus),
    default: InquiryStatus.NEW,
  })
  status: InquiryStatus;

  @Prop({ type: Types.ObjectId, ref: 'Customer' })
  customerId?: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Deal' })
  dealId?: Types.ObjectId;
}

export const InquirySchema = SchemaFactory.createForClass(Inquiry);
InquirySchema.index({ email: 1 });
InquirySchema.index({ status: 1 });
InquirySchema.index({ createdAt: -1 });
