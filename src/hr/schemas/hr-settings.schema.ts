import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

@Schema({ collection: 'hr_settings' })
export class HrSettings extends Document {
  @Prop({ type: [Number], default: [1, 2, 3, 4, 5] })
  defaultWorkDays: number[]; // 0=Sun … 6=Sat
}

export const HrSettingsSchema = SchemaFactory.createForClass(HrSettings);
