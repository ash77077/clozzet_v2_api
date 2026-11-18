import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

@Schema({ timestamps: true, collection: 'hr_calendar_overrides' })
export class WorkCalendarOverride extends Document {
  @Prop({ required: true }) date: string; // YYYY-MM-DD
  @Prop({ type: String, enum: ['working_day', 'day_off'], required: true })
  type: 'working_day' | 'day_off';
  @Prop({ type: [Types.ObjectId], ref: 'HrEmployee', default: [] })
  employeeIds: Types.ObjectId[]; // empty = whole team
  @Prop() note?: string;
}

export const WorkCalendarOverrideSchema = SchemaFactory.createForClass(WorkCalendarOverride);
