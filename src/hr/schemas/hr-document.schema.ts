import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export enum HrDocumentType {
  CONTRACT = 'contract',
  PASSPORT = 'passport',
  SOCIAL_CARD = 'social_card', // ՀԾՀ — public services number card
  TIN = 'tin',                  // optional, mainly for foreign employees
  OTHER = 'other',
}

@Schema({ timestamps: true, collection: 'hr_documents' })
export class HrDocument extends Document {
  @Prop({ type: Types.ObjectId, ref: 'HrEmployee', required: true }) employee: Types.ObjectId;

  @Prop({ type: String, enum: Object.values(HrDocumentType), required: true })
  type: HrDocumentType;

  @Prop({ required: true }) filename: string;
  @Prop({ required: true }) storagePath: string;
  @Prop({ required: true }) mimeType: string;
  @Prop() validUntil?: string; // YYYY-MM-DD
  @Prop({ type: Types.ObjectId, ref: 'User' }) uploadedBy?: Types.ObjectId;
}

export const HrDocumentSchema = SchemaFactory.createForClass(HrDocument);
