import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';
import type { ShopImage } from '../../common/types';

type LocalizedString = { hy: string; en?: string; ru?: string };

// ------------------------------------------------------------------
// Snapshot of a single order line. Prices, names and images are
// frozen at order-creation time so later product edits don't mutate
// historical orders.
// ------------------------------------------------------------------
@Schema({ _id: false })
export class OrderLine {
  @Prop({ required: true })
  sku: string;

  @Prop({ required: true })
  colorKey: string;

  @Prop({ required: true })
  size: string;

  @Prop({ type: Types.ObjectId, ref: 'ShopProduct', required: true })
  productId: Types.ObjectId;

  @Prop({ type: Object, required: true })
  productName: LocalizedString;

  @Prop({ type: Object, required: true })
  colorName: LocalizedString;

  @Prop({ required: true })
  colorHex: string;

  @Prop({ type: Object })
  image?: ShopImage;

  @Prop({ required: true, min: 0 })
  unitPrice: number;

  @Prop({ required: true, min: 1 })
  quantity: number;

  // 'in_stock' means stock has been reserved for this line; 'made_to_order'
  // means no stock to decrement — produced on demand.
  @Prop({ enum: ['in_stock', 'made_to_order'], required: true })
  fulfilment: 'in_stock' | 'made_to_order';
}

export const OrderLineSchema = SchemaFactory.createForClass(OrderLine);

@Schema({ _id: false })
export class ContactInfo {
  @Prop({ required: true }) firstName: string;
  @Prop({ required: true }) lastName: string;
  @Prop({ required: true }) phone: string;
  @Prop({ required: true }) email: string;
}

export const ContactInfoSchema = SchemaFactory.createForClass(ContactInfo);

@Schema({ _id: false })
export class DeliveryInfo {
  @Prop({ enum: ['courier_yerevan', 'haypost', 'pickup'], required: true })
  method: 'courier_yerevan' | 'haypost' | 'pickup';

  @Prop() region?: string;
  @Prop() address?: string;
  @Prop() city?: string;
}

export const DeliveryInfoSchema = SchemaFactory.createForClass(DeliveryInfo);

@Schema({ _id: false })
export class PaymentInfo {
  @Prop({ required: true })
  provider: string;

  @Prop({
    enum: ['pending', 'paid', 'failed', 'refunded'],
    required: true,
    default: 'pending',
  })
  status: 'pending' | 'paid' | 'failed' | 'refunded';

  @Prop() transactionId?: string;
  @Prop() paidAt?: Date;
  @Prop() redirectUrl?: string;
  @Prop() callbackToken?: string;

  // Bank's own order reference, returned by ACBA register.do. Needed later for
  // getOrderStatusExtended.do and refund.do lookups.
  @Prop() bankOrderId?: string;

  // Raw bank response (minus credentials). Kept for troubleshooting and
  // reconciliation. Secrets are stripped before persisting.
  @Prop({ type: Object }) raw?: Record<string, any>;
}

export const PaymentInfoSchema = SchemaFactory.createForClass(PaymentInfo);

@Schema({ _id: false })
export class OrderHistoryEntry {
  @Prop({ required: true })
  timestamp: Date;

  @Prop({ required: true })
  event: string;

  @Prop()
  note?: string;
}

export const OrderHistoryEntrySchema =
  SchemaFactory.createForClass(OrderHistoryEntry);

export type OrderStatus =
  | 'new'
  | 'payment_pending'
  | 'paid'
  | 'processing'
  | 'shipped'
  | 'delivered'
  | 'cancelled'
  | 'refunded';

@Schema({ timestamps: true, collection: 'shop_orders' })
export class ShopOrder extends Document {
  @Prop({ required: true, unique: true, index: true })
  orderNumber: string;

  @Prop({
    enum: [
      'new',
      'payment_pending',
      'paid',
      'processing',
      'shipped',
      'delivered',
      'cancelled',
      'refunded',
    ],
    required: true,
    default: 'new',
  })
  status: OrderStatus;

  @Prop({ type: [OrderLineSchema], required: true })
  lines: OrderLine[];

  @Prop({ type: ContactInfoSchema, required: true })
  contact: ContactInfo;

  @Prop({ type: DeliveryInfoSchema, required: true })
  delivery: DeliveryInfo;

  @Prop({ type: PaymentInfoSchema, required: true })
  payment: PaymentInfo;

  @Prop({ required: true, min: 0 })
  subtotal: number;

  @Prop({ required: true, min: 0, default: 0 })
  deliveryPrice: number;

  @Prop({ required: true, min: 0, default: 0 })
  discountAmount: number;

  @Prop({ required: true, min: 0 })
  total: number;

  @Prop()
  promoCode?: string;

  @Prop({ type: Types.ObjectId, ref: 'ShopPromoCode' })
  promoCodeId?: Types.ObjectId;

  // Short-lived random token required by GET /orders/:orderNumber?token=...
  // Lets a guest customer land on the result page from the payment callback.
  @Prop({ required: true })
  accessToken: string;

  @Prop({ type: [OrderHistoryEntrySchema], default: [] })
  history: OrderHistoryEntry[];

  // While reservations hold stock for 'in_stock' lines, a cron job
  // releases them when this expires without payment.
  @Prop()
  reservationExpiresAt?: Date;

  @Prop({ type: Types.ObjectId, ref: 'User' })
  customerId?: Types.ObjectId;

  // Language the customer used at checkout — drives customer email templates.
  @Prop({ default: 'hy' })
  lang: string;

  // Fiscal receipt (e-HDM). `not_required` is the default so existing orders
  // (and pre-integration orders) do not accidentally surface as pending in
  // the admin UI. `markPaid` flips this to `pending`, and a real provider
  // will advance it to `issued` once a receipt number comes back. See
  // `docs/shop/EHDM.md` for the integration contract.
  @Prop({
    type: {
      status: {
        type: String,
        enum: ['not_required', 'pending', 'issued', 'failed'],
        default: 'not_required',
      },
      number: String,
      issuedAt: Date,
    },
    default: () => ({ status: 'not_required' }),
  })
  fiscalReceipt: {
    status: 'not_required' | 'pending' | 'issued' | 'failed';
    number?: string;
    issuedAt?: Date;
  };
}

export const ShopOrderSchema = SchemaFactory.createForClass(ShopOrder);

ShopOrderSchema.index({ status: 1, reservationExpiresAt: 1 });
ShopOrderSchema.index({ 'payment.transactionId': 1 });
ShopOrderSchema.index({ 'payment.bankOrderId': 1 });
ShopOrderSchema.index({ 'payment.status': 1, createdAt: -1 });
ShopOrderSchema.index({ createdAt: -1 });
