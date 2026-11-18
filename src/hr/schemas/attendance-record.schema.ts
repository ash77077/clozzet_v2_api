import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type AttendanceStatus = 'present' | 'half_day' | 'absent';

@Schema({ timestamps: true, collection: 'hr_attendance' })
export class AttendanceRecord extends Document {
  @Prop({ type: Types.ObjectId, ref: 'HrEmployee', required: true }) employee: Types.ObjectId;
  @Prop({ required: true }) date: string; // YYYY-MM-DD
  @Prop({ type: String, enum: ['present', 'half_day', 'absent'], required: true })
  status: AttendanceStatus;
  @Prop() inTime?: string;
  @Prop() outTime?: string;
  @Prop() note?: string;
}

export const AttendanceRecordSchema = SchemaFactory.createForClass(AttendanceRecord);
// Unique per employee+date
AttendanceRecordSchema.index({ employee: 1, date: 1 }, { unique: true });
