import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

export type ShopCustomerDocument = ShopCustomer & Document;

@Schema({ _id: true })
export class AuthProvider {
  @Prop({ required: true }) provider: string; // 'google'|'apple'|'email'
  @Prop({ required: true }) providerId: string;
}
const AuthProviderSchema = SchemaFactory.createForClass(AuthProvider);

@Schema({ _id: true })
export class CustomerAddress {
  @Prop() region?: string;
  @Prop() city?: string;
  @Prop() street?: string;
  @Prop({ default: false }) isDefault: boolean;
}
const CustomerAddressSchema = SchemaFactory.createForClass(CustomerAddress);

@Schema({ timestamps: true })
export class ShopCustomer {
  @Prop({ required: true, unique: true, lowercase: true, trim: true }) email: string;
  @Prop() phone?: string;
  @Prop() firstName?: string;
  @Prop() lastName?: string;
  @Prop({ type: [AuthProviderSchema], default: [] }) authProviders: AuthProvider[];
  @Prop({ type: [CustomerAddressSchema], default: [] }) addresses: CustomerAddress[];
  @Prop({ default: false }) marketingOptIn: boolean;
  @Prop() lastLoginAt?: Date;

  // Email code auth (not persisted in provider list)
  @Prop() emailCodeHash?: string;
  @Prop() emailCodeExpiresAt?: Date;
  @Prop({ default: 0 }) emailCodeAttempts: number;
}

export const ShopCustomerSchema = SchemaFactory.createForClass(ShopCustomer);
ShopCustomerSchema.index({ email: 1 }, { unique: true });
