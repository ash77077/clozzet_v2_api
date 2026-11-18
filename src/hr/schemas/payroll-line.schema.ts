import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

@Schema({ collection: 'hr_payroll_lines' })
export class PayrollLine extends Document {
  @Prop({ type: Types.ObjectId, ref: 'PayrollRun', required: true }) run: Types.ObjectId;
  @Prop({ type: Types.ObjectId, ref: 'HrEmployee', required: true }) employee: Types.ObjectId;
  @Prop() basis: string;
  @Prop({ type: Number, default: 0 }) workingDaysInPeriod: number;
  @Prop({ type: Number, default: 0 }) daysWorked: number;
  @Prop({ type: Number, default: 0 }) earned: number;
  @Prop({ type: Number, default: 0 }) bonuses: number;
  @Prop({ type: Number, default: 0 }) fines: number;
  @Prop({ type: Number, default: 0 }) advances: number;
  @Prop({ type: Number, default: 0 }) absenceDeduction: number;
  @Prop({ type: Number, default: 0 }) toPay: number;
  @Prop({ type: Number, default: 0 }) cash: number;
  @Prop({ type: Number, default: 0 }) bank: number;
  @Prop({ type: Number, default: 0 }) carryOver: number;
  @Prop({ type: [Types.ObjectId], ref: 'HrAdjustment', default: [] })
  adjustmentsApplied: Types.ObjectId[];
  @Prop({ type: [String], default: [] }) warnings: string[];
}

export const PayrollLineSchema = SchemaFactory.createForClass(PayrollLine);
