import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

@Schema({ collection: 'hr_tax_rates' })
export class TaxRate extends Document {
  @Prop({ required: true }) effectiveFrom: string; // YYYY-MM-DD
  @Prop({ type: Number, default: 0.20 }) incomeTaxRate: number;
  @Prop({ type: Number, default: 0.05 }) pensionRate1: number;
  @Prop({ type: Number, default: 500_000 }) pensionThreshold1: number;
  @Prop({ type: Number, default: 0.10 }) pensionRate2: number;
  @Prop({ type: Number, default: 25_000 }) pensionFixedDeduction2: number;
  @Prop({ type: Number, default: 87_500 }) pensionMax: number;
  @Prop({
    type: [{ upTo: Number, amount: Number }],
    default: [
      { upTo: 100_000,   amount: 1_500 },
      { upTo: 200_000,   amount: 3_000 },
      { upTo: 500_000,   amount: 5_500 },
      { upTo: 1_000_000, amount: 8_500 },
      { upTo: 9_999_999, amount: 15_000 },
    ],
  })
  stampDutyBands: { upTo: number; amount: number }[];
  @Prop({ type: [{ upTo: Number, amount: Number }], default: [] })
  healthInsuranceBands: { upTo: number; amount: number }[];
}

export const TaxRateSchema = SchemaFactory.createForClass(TaxRate);
