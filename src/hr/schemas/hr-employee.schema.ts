import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

export enum HrDepartment {
  PRODUCTION = 'Production',
  OFFICE = 'Office',
  SALES = 'Sales',
}

export enum HrEmployeeStatus {
  ACTIVE = 'Active',
  FORMER = 'Former',
}

export enum HrPayType {
  DAILY_WAGE = 'daily_wage',
  MONTHLY_SALARY = 'monthly_salary',
}

export enum HrSplitMode {
  PERCENT = 'percent',
  FIXED_BANK = 'fixed_bank',
}

@Schema({ timestamps: true, collection: 'hr_employees' })
export class HrEmployee extends Document {
  @Prop({ required: true }) firstName: string;
  @Prop({ required: true }) lastName: string;
  @Prop() phone?: string;

  @Prop({ type: String, enum: Object.values(HrDepartment), required: true })
  department: HrDepartment;

  @Prop() position?: string;

  @Prop({ required: true }) startDate: string; // YYYY-MM-DD
  @Prop() endDate?: string; // YYYY-MM-DD

  @Prop({ type: String, enum: Object.values(HrEmployeeStatus), default: HrEmployeeStatus.ACTIVE })
  status: HrEmployeeStatus;

  @Prop({ type: String, enum: Object.values(HrPayType), required: true })
  payType: HrPayType;

  @Prop({ type: Number, required: true }) rate: number;
  @Prop({ type: Boolean, default: false }) deductAbsences: boolean;

  @Prop({ type: String, enum: Object.values(HrSplitMode), default: HrSplitMode.PERCENT })
  splitMode: HrSplitMode;

  @Prop({ type: Number, default: 50 }) cashPercent: number;
  @Prop({ type: Number, default: 50 }) bankPercent: number;
  @Prop({ type: Number }) fixedBankAmount?: number;

  @Prop() bankAccount?: string;
  @Prop() passportNumber?: string;
  @Prop() psn?: string; // ՀԾՀ, 10 digits — what SRC needs to register an employee
  @Prop() tin?: string; // optional, mainly for foreign employees

  @Prop({ type: Boolean, default: true }) fundedPensionApplies: boolean;
  @Prop() notes?: string;
}

export const HrEmployeeSchema = SchemaFactory.createForClass(HrEmployee);
