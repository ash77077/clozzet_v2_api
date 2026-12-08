import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type AdjustmentType = 'advance' | 'bonus' | 'fine';

@Schema({ timestamps: true, collection: 'hr_adjustments' })
export class HrAdjustment extends Document {
  @Prop({ type: Types.ObjectId, ref: 'HrEmployee', required: true }) employee: Types.ObjectId;
  @Prop({ type: String, enum: ['advance', 'bonus', 'fine'], required: true })
  type: AdjustmentType;
  @Prop({ type: Number, required: true }) amount: number;
  @Prop({ required: true }) date: string; // YYYY-MM-DD effective from
  @Prop({ type: Number, default: 1 }) installments: number;
  @Prop({ type: Number, required: true }) remainingAmount: number;
  @Prop() note?: string;
  @Prop({ type: Types.ObjectId, ref: 'User' }) addedBy?: Types.ObjectId;
}

export const HrAdjustmentSchema = SchemaFactory.createForClass(HrAdjustment);
