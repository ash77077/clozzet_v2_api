import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

@Schema({ timestamps: true, collection: 'hr_payroll_runs' })
export class PayrollRun extends Document {
  @Prop({ required: true }) year: number;
  @Prop({ required: true }) month: number;
  @Prop({ type: Number, enum: [1, 2], required: true }) half: 1 | 2;
  @Prop({ required: true }) paidAt: Date;
  @Prop({ type: Types.ObjectId, ref: 'User' }) paidBy?: Types.ObjectId;
  @Prop({ type: Number, default: 0 }) totalCash: number;
  @Prop({ type: Number, default: 0 }) totalBank: number;
  @Prop({ type: Number, default: 0 }) totalGross: number;
  @Prop({ type: Boolean, default: true }) locked: boolean;
}

export const PayrollRunSchema = SchemaFactory.createForClass(PayrollRun);
PayrollRunSchema.index({ year: 1, month: 1, half: 1 }, { unique: true });
