import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, Types } from 'mongoose';
import * as crypto from 'crypto';
import { ShopProduct } from '../products/schemas/shop-product.schema';
import {
  ShopPromoCode,
} from '../shop-promo-codes/schemas/shop-promo-code.schema';
import { ShopSettings } from '../settings/schemas/shop-settings.schema';
import {
  OrderLine,
  OrderStatus,
  ShopOrder,
} from './schemas/shop-order.schema';
import { ShopOrderCounter } from './schemas/shop-order-counter.schema';
import { CartQuoteDto } from './dto/cart-quote.dto';
import { CreateOrderDto } from './dto/create-order.dto';
import {
  PAYMENT_PROVIDER,
  type IPaymentProvider,
  type PaymentStatusResult,
} from '../payments/payment-provider.interface';
import { ShopImage } from '../common/types';
import { ShopNotificationsService } from '../notifications/shop-notifications.service';
import { FISCAL_PROVIDER } from '../fiscal/fiscal.module';
import type { FiscalReceiptProvider } from '../fiscal/fiscal-receipt.interface';

type LocalizedString = { hy: string; en?: string; ru?: string };

export interface QuoteLineResult {
  sku: string;
  colorKey: string;
  size: string;
  productId?: string;
  productName: LocalizedString;
  colorName: LocalizedString;
  colorHex: string;
  image?: ShopImage;
  unitPrice: number;
  quantity: number;
  fulfilment: 'in_stock' | 'made_to_order';
  error?: string; // 'sold_out' | 'only_N_left' | 'not_found' | 'inactive'
}

export interface QuoteResult {
  lines: QuoteLineResult[];
  subtotal: number;
  deliveryPrice: number;
  discountAmount: number;
  total: number;
  promoError?: string;
}

const ALLOWED_STATUSES: OrderStatus[] = [
  'new',
  'payment_pending',
  'paid',
  'processing',
  'shipped',
  'delivered',
  'cancelled',
  'refunded',
];

const RESERVATION_TTL_MS = 30 * 60 * 1000; // 30 minutes

@Injectable()
export class ShopOrdersService {
  private readonly logger = new Logger(ShopOrdersService.name);

  constructor(
    @InjectModel(ShopProduct.name)
    private readonly productModel: Model<ShopProduct>,
    @InjectModel(ShopPromoCode.name)
    private readonly promoModel: Model<ShopPromoCode>,
    @InjectModel(ShopOrder.name)
    private readonly orderModel: Model<ShopOrder>,
    @InjectModel(ShopOrderCounter.name)
    private readonly counterModel: Model<ShopOrderCounter>,
    @InjectModel(ShopSettings.name)
    private readonly settingsModel: Model<ShopSettings>,
    @Inject(PAYMENT_PROVIDER)
    private readonly paymentProvider: IPaymentProvider,
    private readonly config: ConfigService,
    private readonly notifications: ShopNotificationsService,
    @Inject(FISCAL_PROVIDER)
    private readonly fiscal: FiscalReceiptProvider,
  ) {}

  // -----------------------------------------------------------------
  // Quote
  // -----------------------------------------------------------------
  async quoteCart(dto: CartQuoteDto): Promise<QuoteResult> {
    const { lines: dtoLines, promoCode, deliveryMethod } = dto;

    const lineResults: QuoteLineResult[] = [];
    let subtotal = 0;

    for (const dtoLine of dtoLines) {
      const sku = String(dtoLine.sku ?? '').trim();
      const quantity = Math.max(1, Math.floor(Number(dtoLine.quantity) || 1));

      const product = await this.productModel
        .findOne({ 'variants.sku': sku })
        .lean()
        .exec();

      if (!product || product.status !== 'active') {
        lineResults.push({
          sku,
          colorKey: '',
          size: '',
          productName: { hy: '' },
          colorName: { hy: '' },
          colorHex: '',
          unitPrice: 0,
          quantity,
          fulfilment: 'made_to_order',
          error: 'not_found',
        });
        continue;
      }

      const variant = (product.variants || []).find((v: any) => v.sku === sku);
      if (!variant || !variant.isActive) {
        lineResults.push({
          sku,
          colorKey: variant?.colorKey ?? '',
          size: variant?.size ?? '',
          productId: String(product._id),
          productName: product.name,
          colorName: { hy: '' },
          colorHex: '',
          unitPrice: product.price,
          quantity,
          fulfilment: 'made_to_order',
          error: 'inactive',
        });
        continue;
      }

      const color = (product.colors || []).find(
        (c: any) => c.key === variant.colorKey,
      );
      const image = color?.images?.[0] as ShopImage | undefined;

      const base: QuoteLineResult = {
        sku,
        colorKey: variant.colorKey,
        size: variant.size,
        productId: String(product._id),
        productName: product.name,
        colorName: color?.name ?? { hy: '' },
        colorHex: color?.hex ?? '',
        image,
        unitPrice: product.price,
        quantity,
        fulfilment: 'made_to_order',
      };

      if (variant.stock >= quantity && variant.stock > 0) {
        base.fulfilment = 'in_stock';
        subtotal += product.price * quantity;
        lineResults.push(base);
      } else if (variant.stock > 0 && variant.stock < quantity) {
        base.error = 'only_N_left';
        base.fulfilment = 'in_stock';
        base.quantity = variant.stock;
        lineResults.push(base);
      } else if (
        variant.stock === 0 &&
        variant.whenOutOfStock === 'made_to_order'
      ) {
        base.fulfilment = 'made_to_order';
        subtotal += product.price * quantity;
        lineResults.push(base);
      } else {
        base.error = 'sold_out';
        lineResults.push(base);
      }
    }

    // Delivery
    const settings = await this.getSettings();
    let deliveryPrice = 0;
    if (deliveryMethod === 'courier_yerevan') {
      deliveryPrice = settings.deliveryPrices?.courier_yerevan ?? 0;
    } else if (deliveryMethod === 'haypost') {
      deliveryPrice = settings.deliveryPrices?.haypost ?? 0;
    }
    if (
      settings.freeDeliveryThreshold &&
      subtotal >= settings.freeDeliveryThreshold &&
      deliveryMethod !== 'pickup'
    ) {
      deliveryPrice = 0;
    }

    // Promo
    let discountAmount = 0;
    let promoError: string | undefined;
    if (promoCode && promoCode.trim()) {
      const code = promoCode.toUpperCase().trim();
      const promo = await this.promoModel.findOne({ code }).lean().exec();
      const result = this.evaluatePromo(promo, subtotal, lineResults);
      if (result.error) promoError = result.error;
      else discountAmount = result.discountAmount;
    }

    const total = Math.max(0, subtotal + deliveryPrice - discountAmount);

    return {
      lines: lineResults,
      subtotal,
      deliveryPrice,
      discountAmount,
      total,
      promoError,
    };
  }

  // -----------------------------------------------------------------
  // Create order
  // -----------------------------------------------------------------
  async createOrder(dto: CreateOrderDto): Promise<{
    orderNumber: string;
    accessToken: string;
    paymentRedirectUrl: string;
  }> {
    // Re-quote with trusted server-side prices
    const quote = await this.quoteCart({
      lines: dto.lines,
      promoCode: dto.promoCode,
      deliveryMethod: dto.delivery.method,
      lang: dto.lang,
    });

    const errored = quote.lines.filter((l) => l.error);
    if (errored.length) {
      throw new BadRequestException({
        message: 'Some lines are not available',
        lineErrors: errored.map((l) => ({ sku: l.sku, error: l.error })),
      });
    }

    if (quote.promoError) {
      throw new BadRequestException({
        message: 'Promo code invalid',
        promoError: quote.promoError,
      });
    }

    // Atomically decrement stock for 'in_stock' lines. Compensate on failure.
    const decremented: { productId: string; sku: string; quantity: number }[] =
      [];
    for (const line of quote.lines) {
      if (line.fulfilment !== 'in_stock') continue;
      if (!line.productId) continue;
      const res = await this.productModel
        .updateOne(
          {
            _id: new Types.ObjectId(line.productId),
            variants: {
              $elemMatch: { sku: line.sku, stock: { $gte: line.quantity } },
            },
          },
          { $inc: { 'variants.$.stock': -line.quantity } },
        )
        .exec();

      if (res.matchedCount === 0 || res.modifiedCount === 0) {
        // Compensate previously reserved lines
        for (const prev of decremented) {
          await this.productModel
            .updateOne(
              {
                _id: new Types.ObjectId(prev.productId),
                'variants.sku': prev.sku,
              },
              { $inc: { 'variants.$.stock': prev.quantity } },
            )
            .exec();
        }
        throw new BadRequestException('Stock changed, please review your cart');
      }
      decremented.push({
        productId: line.productId,
        sku: line.sku,
        quantity: line.quantity,
      });
    }

    // Order number
    const settings = await this.getSettings();
    const counter = await this.counterModel
      .findOneAndUpdate(
        { key: 'global' },
        { $inc: { seq: 1 } },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      )
      .exec();
    const year = new Date().getFullYear();
    const orderNumber = `${settings.orderNumberPrefix || 'CS'}-${year}-${String(
      counter!.seq,
    ).padStart(6, '0')}`;

    const accessToken = crypto.randomBytes(32).toString('hex');

    // Promo id for later usage count
    let promoDoc: any = null;
    if (dto.promoCode && dto.promoCode.trim()) {
      promoDoc = await this.promoModel
        .findOne({ code: dto.promoCode.toUpperCase().trim() })
        .exec();
    }

    const lines: OrderLine[] = quote.lines.map((l) => ({
      sku: l.sku,
      colorKey: l.colorKey,
      size: l.size,
      productId: new Types.ObjectId(l.productId),
      productName: l.productName,
      colorName: l.colorName,
      colorHex: l.colorHex,
      image: l.image,
      unitPrice: l.unitPrice,
      quantity: l.quantity,
      fulfilment: l.fulfilment,
    })) as OrderLine[];

    const now = new Date();

    const providerName = (
      this.config.get<string>('SHOP_PAYMENT_PROVIDER') ?? 'mock'
    ).toLowerCase();

    // Create the order document in 'new' before calling the provider,
    // then move to 'payment_pending' once we have an intent.
    let order: ShopOrder;
    try {
      order = await this.orderModel.create({
        orderNumber,
        status: 'new',
        lines,
        contact: dto.contact,
        delivery: dto.delivery,
        payment: {
          provider: providerName,
          status: 'pending',
        },
        subtotal: quote.subtotal,
        deliveryPrice: quote.deliveryPrice,
        discountAmount: quote.discountAmount,
        total: quote.total,
        promoCode: dto.promoCode?.toUpperCase().trim(),
        promoCodeId: promoDoc?._id,
        accessToken,
        lang: dto.lang ?? 'hy',
        history: [
          { timestamp: now, event: 'created', note: 'Order placed' },
        ],
        reservationExpiresAt: new Date(now.getTime() + RESERVATION_TTL_MS),
      });
    } catch (err) {
      // If order creation fails, undo stock reservations
      for (const prev of decremented) {
        await this.productModel
          .updateOne(
            {
              _id: new Types.ObjectId(prev.productId),
              'variants.sku': prev.sku,
            },
            { $inc: { 'variants.$.stock': prev.quantity } },
          )
          .exec();
      }
      throw err;
    }

    // Payment intent — handed to the active provider (mock or ACBA).
    // The return URL is a dedicated backend endpoint that validates the
    // access token, confirms status with the bank, and redirects to the
    // Angular order page.
    const returnUrl = this.buildReturnUrl(orderNumber, accessToken);

    let intent;
    try {
      intent = await this.paymentProvider.createPaymentIntent({
        orderNumber,
        amount: quote.total,
        lang: dto.lang ?? 'hy',
        returnUrl,
        description: `Clozzet order ${orderNumber}`,
      });
    } catch (err) {
      // Provider failure: release reserved stock and cancel the order.
      this.logger.error(
        `Payment intent failed for order ${orderNumber}: ${(err as Error).message}`,
      );
      await this.markFailed(order);
      throw new BadRequestException('Payment registration failed');
    }

    order.payment.transactionId = intent.transactionId;
    order.payment.redirectUrl = intent.redirectUrl;
    if (intent.bankOrderId) order.payment.bankOrderId = intent.bankOrderId;
    if (intent.callbackToken) order.payment.callbackToken = intent.callbackToken;
    if (intent.raw) order.payment.raw = intent.raw;
    order.status = 'payment_pending';
    order.history.push({
      timestamp: new Date(),
      event: 'payment_intent_created',
      note: `provider=${providerName} txn=${intent.transactionId}${
        intent.bankOrderId ? ` bankOrderId=${intent.bankOrderId}` : ''
      }`,
    });
    await order.save();

    return {
      orderNumber,
      accessToken,
      paymentRedirectUrl: intent.redirectUrl,
    };
  }

  // -----------------------------------------------------------------
  // Read order (public, token-gated)
  // -----------------------------------------------------------------
  async getOrder(orderNumber: string, token: string): Promise<ShopOrder> {
    if (!orderNumber || !token) {
      throw new UnauthorizedException('Token required');
    }
    const doc = await this.orderModel.findOne({ orderNumber }).exec();
    if (!doc) throw new NotFoundException('Order not found');
    // Constant-time compare guards against timing probes.
    const a = Buffer.from(doc.accessToken);
    const b = Buffer.from(token);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      throw new UnauthorizedException('Invalid token');
    }
    return doc;
  }

  // -----------------------------------------------------------------
  // Payment-return handlers (public, token-gated)
  // -----------------------------------------------------------------

  /**
   * Called when the mock pay/fail page POSTs back to
   * /api/shop/payments/mock/confirm. Verifies the per-order callback token
   * (not the long-lived access token), then flips the order's status.
   *
   * Idempotent: if the order is already paid, returns the same redirect URL
   * without re-running markPaid or re-incrementing the promo code.
   */
  async processMockPaymentReturn(
    orderNumber: string,
    callbackToken: string,
    paid: boolean,
  ): Promise<{ order: ShopOrder; redirectUrl: string }> {
    const order = await this.orderModel.findOne({ orderNumber }).exec();
    if (!order) throw new NotFoundException('Order not found');

    const expected = order.payment.callbackToken ?? '';
    if (
      !expected ||
      !this.safeEqual(expected, callbackToken)
    ) {
      throw new UnauthorizedException('Invalid token');
    }

    if (order.payment.status === 'paid') {
      // Already paid — do nothing, just send the user to the result page.
      return { order, redirectUrl: this.buildResultUrl(order) };
    }

    if (paid) {
      await this.markPaid(order, {
        transactionId: order.payment.transactionId ?? '',
        status: 'paid',
        paidAt: new Date(),
      });
    } else {
      await this.markFailed(order);
    }

    return { order, redirectUrl: this.buildResultUrl(order) };
  }

  /**
   * Called when the bank redirects the browser back to our return URL. Uses
   * the order's long-lived access token (same one the Angular order page
   * uses to poll). On any status other than 'paid' / 'failed' we leave the
   * order in payment_pending and rely on reconcilePendingPayments to resolve
   * it later.
   */
  async processPaymentReturn(
    orderNumber: string,
    accessToken: string,
  ): Promise<{ order: ShopOrder; redirectUrl: string }> {
    const order = await this.orderModel.findOne({ orderNumber }).exec();
    if (!order) throw new NotFoundException('Order not found');

    if (!this.safeEqual(order.accessToken, accessToken)) {
      throw new UnauthorizedException('Invalid token');
    }

    if (order.payment.status === 'paid') {
      return { order, redirectUrl: this.buildResultUrl(order) };
    }

    const bankOrderId =
      order.payment.bankOrderId ?? order.payment.transactionId ?? '';

    try {
      const result = await this.paymentProvider.checkStatus(
        bankOrderId,
        orderNumber,
      );
      if (result.status === 'paid') {
        await this.markPaid(order, result);
      } else if (result.status === 'failed') {
        await this.markFailed(order);
      }
      // 'pending' — Angular page will poll; reconciler will clean up.
    } catch (err) {
      this.logger.warn(
        `processPaymentReturn: status check failed for ${orderNumber}: ${(err as Error).message}`,
      );
    }

    return { order, redirectUrl: this.buildResultUrl(order) };
  }

  // -----------------------------------------------------------------
  // Mark paid / failed — idempotent, called from the handlers above and
  // from reconciliation.
  // -----------------------------------------------------------------
  private async markPaid(
    order: ShopOrder,
    result: PaymentStatusResult,
  ): Promise<ShopOrder> {
    // Idempotency guard — never run twice.
    if (order.payment.status === 'paid') return order;

    order.payment.status = 'paid';
    if (result.transactionId) {
      order.payment.transactionId = result.transactionId;
    }
    if (result.bankOrderId) order.payment.bankOrderId = result.bankOrderId;
    order.payment.paidAt = result.paidAt ?? new Date();
    if (result.raw) order.payment.raw = result.raw;
    order.status = 'paid';
    order.reservationExpiresAt = undefined;
    order.history.push({
      timestamp: new Date(),
      event: 'payment_received',
      note: `provider=${order.payment.provider} txn=${order.payment.transactionId ?? ''}`,
    });

    // Promo usage only increments on actual payment.
    if (order.promoCodeId) {
      await this.promoModel
        .updateOne({ _id: order.promoCodeId }, { $inc: { usedCount: 1 } })
        .exec();
    }

    await order.save();
    this.logger.log(`Order ${order.orderNumber} paid`);

    // Fire-and-forget: notifications must never throw up to the caller.
    this.notifications
      .notifyOrderPaid(order)
      .catch((err) =>
        this.logger.warn(
          `notifyOrderPaid dispatch failed for ${order.orderNumber}: ${(err as Error).message}`,
        ),
      );

    // Fiscal receipt — flag as pending synchronously so admins see it right
    // away, then kick off the (stubbed) issuance. A real e-HDM provider will
    // persist the returned receipt number; the noop provider leaves it empty
    // and the order simply stays in `pending`.
    this.orderModel
      .updateOne(
        { _id: order._id },
        { $set: { 'fiscalReceipt.status': 'pending' } },
      )
      .exec()
      .catch((err) =>
        this.logger.warn(
          `fiscalReceipt pending flag failed for ${order.orderNumber}: ${(err as Error).message}`,
        ),
      );

    this.fiscal
      .issueReceipt(order)
      .then((result) => {
        if (result.number) {
          this.orderModel
            .updateOne(
              { _id: order._id },
              {
                $set: {
                  'fiscalReceipt.status': 'issued',
                  'fiscalReceipt.number': result.number,
                  'fiscalReceipt.issuedAt': result.issuedAt,
                },
              },
            )
            .exec()
            .catch((err) =>
              this.logger.warn(
                `fiscalReceipt issued update failed for ${order.orderNumber}: ${(err as Error).message}`,
              ),
            );
        }
      })
      .catch((err) =>
        this.logger.warn(
          `fiscal issueReceipt failed for ${order.orderNumber}: ${(err as Error).message}`,
        ),
      );

    return order;
  }

  private async markFailed(order: ShopOrder): Promise<ShopOrder> {
    // Never downgrade a paid order.
    if (order.payment.status === 'paid') return order;
    // Idempotency: if already cancelled/failed, do not restore stock twice.
    if (order.status === 'cancelled' && order.payment.status === 'failed') {
      return order;
    }

    // Release reserved stock for in_stock lines.
    for (const line of order.lines) {
      if (line.fulfilment !== 'in_stock') continue;
      try {
        await this.productModel
          .updateOne(
            { _id: line.productId, 'variants.sku': line.sku },
            { $inc: { 'variants.$.stock': line.quantity } },
          )
          .exec();
      } catch (err) {
        this.logger.warn(
          `markFailed: failed to restore stock for ${order.orderNumber} sku ${line.sku}: ${(err as Error).message}`,
        );
      }
    }

    order.payment.status = 'failed';
    order.status = 'cancelled';
    order.reservationExpiresAt = undefined;
    order.history.push({
      timestamp: new Date(),
      event: 'payment_failed',
      note: 'Payment declined or timed out',
    });
    await order.save();
    this.logger.log(`Order ${order.orderNumber} payment failed; stock released`);
    return order;
  }

  // -----------------------------------------------------------------
  // Refund (admin-triggered)
  // -----------------------------------------------------------------
  async processRefund(
    orderNumber: string,
    amount?: number,
  ): Promise<ShopOrder> {
    const order = await this.orderModel.findOne({ orderNumber }).exec();
    if (!order) throw new NotFoundException('Order not found');
    if (order.payment.status !== 'paid') {
      throw new BadRequestException('Order is not paid');
    }

    const bankOrderId =
      order.payment.bankOrderId ?? order.payment.transactionId ?? '';
    const refundAmount = amount ?? order.total;

    const result = await this.paymentProvider.refund(
      bankOrderId,
      refundAmount,
      orderNumber,
    );
    if (!result.success) {
      throw new BadRequestException('Refund failed at payment provider');
    }

    order.payment.status = 'refunded';
    if (result.raw) {
      order.payment.raw = { ...(order.payment.raw ?? {}), refund: result.raw };
    }
    order.status = 'refunded';
    order.history.push({
      timestamp: new Date(),
      event: 'refunded',
      note: `Amount: ${refundAmount} AMD`,
    });
    await order.save();
    this.logger.log(
      `Order ${orderNumber} refunded ${refundAmount} AMD at provider ${order.payment.provider}`,
    );
    return order;
  }

  // -----------------------------------------------------------------
  // Reconciliation — called from ShopOrdersScheduler every 10 minutes.
  // Re-checks orders stuck in payment_pending to pull late payments the
  // return URL never reached us for.
  // -----------------------------------------------------------------
  async findPendingPaymentsForReconciliation(
    notBefore: Date,
  ): Promise<ShopOrder[]> {
    return this.orderModel
      .find({
        status: 'payment_pending',
        'payment.status': 'pending',
        createdAt: { $gte: notBefore },
      })
      .limit(100)
      .exec();
  }

  async reconcileOrder(order: ShopOrder): Promise<void> {
    // Hard guards — never re-check a terminal order.
    if (order.payment.status === 'paid') return;
    if (order.payment.status === 'refunded') return;
    if (order.status === 'cancelled') return;
    if (order.status === 'refunded') return;

    const bankOrderId =
      order.payment.bankOrderId ?? order.payment.transactionId ?? '';
    if (!bankOrderId) return;

    try {
      const result = await this.paymentProvider.checkStatus(
        bankOrderId,
        order.orderNumber,
      );
      if (result.status === 'paid') {
        await this.markPaid(order, result);
      } else if (result.status === 'failed') {
        await this.markFailed(order);
      }
      // 'pending' — leave for the reservation-expiry cron.
    } catch (err) {
      this.logger.warn(
        `reconcileOrder: status check failed for ${order.orderNumber}: ${(err as Error).message}`,
      );
    }
  }

  // -----------------------------------------------------------------
  // Admin
  // -----------------------------------------------------------------
  async findAllAdmin(query: {
    status?: string;
    search?: string;
    page?: number;
    limit?: number;
  }): Promise<{
    items: ShopOrder[];
    total: number;
    page: number;
    limit: number;
  }> {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(query.limit) || 50));

    const filter: FilterQuery<ShopOrder> = {};
    if (query.status && ALLOWED_STATUSES.includes(query.status as OrderStatus)) {
      filter.status = query.status as OrderStatus;
    }
    if (query.search) {
      const safe = query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const rx = new RegExp(safe, 'i');
      filter.$or = [
        { orderNumber: rx },
        { 'contact.email': rx },
        { 'contact.phone': rx },
        { 'contact.firstName': rx },
        { 'contact.lastName': rx },
      ];
    }

    const [items, total] = await Promise.all([
      this.orderModel
        .find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .exec(),
      this.orderModel.countDocuments(filter).exec(),
    ]);

    return { items, total, page, limit };
  }

  async findOneAdmin(orderNumber: string): Promise<ShopOrder> {
    const doc = await this.orderModel.findOne({ orderNumber }).exec();
    if (!doc) throw new NotFoundException('Order not found');
    return doc;
  }

  async updateStatus(
    orderNumber: string,
    status: string,
    note?: string,
  ): Promise<ShopOrder> {
    if (!ALLOWED_STATUSES.includes(status as OrderStatus)) {
      throw new BadRequestException('Invalid status');
    }
    const doc = await this.orderModel.findOne({ orderNumber }).exec();
    if (!doc) throw new NotFoundException('Order not found');

    doc.status = status as OrderStatus;
    doc.history.push({
      timestamp: new Date(),
      event: `status:${status}`,
      note,
    });
    await doc.save();

    // Customer email notifications — fire-and-forget, never block the response.
    if (status === 'shipped') {
      this.notifications
        .notifyCustomerShipped(doc)
        .catch((err) =>
          this.logger.warn(`notifyCustomerShipped failed for ${doc.orderNumber}: ${(err as Error).message}`),
        );
    } else if (status === 'processing' && doc.delivery?.method === 'pickup') {
      this.notifications
        .notifyCustomerReadyForPickup(doc)
        .catch((err) =>
          this.logger.warn(`notifyCustomerReadyForPickup failed for ${doc.orderNumber}: ${(err as Error).message}`),
        );
    }

    return doc;
  }

  // -----------------------------------------------------------------
  // Cron-driven expiry: release reservations for orders that never paid.
  // -----------------------------------------------------------------
  async releaseExpiredReservations(): Promise<{ released: number }> {
    const now = new Date();
    const expired = await this.orderModel
      .find({
        status: 'payment_pending',
        reservationExpiresAt: { $lt: now },
      })
      .exec();

    let released = 0;
    for (const order of expired) {
      for (const line of order.lines) {
        if (line.fulfilment !== 'in_stock') continue;
        try {
          await this.productModel
            .updateOne(
              {
                _id: line.productId,
                'variants.sku': line.sku,
              },
              { $inc: { 'variants.$.stock': line.quantity } },
            )
            .exec();
        } catch (err) {
          this.logger.warn(
            `Failed to restore stock for order ${order.orderNumber} sku ${line.sku}: ${(err as Error).message}`,
          );
        }
      }
      order.status = 'cancelled';
      order.payment.status = 'failed';
      order.reservationExpiresAt = undefined;
      order.history.push({
        timestamp: now,
        event: 'reservation_expired',
        note: 'Order auto-cancelled; stock restored',
      });
      await order.save();
      released++;
    }

    if (released > 0) {
      this.logger.log(`Released ${released} expired reservations`);
    }
    return { released };
  }

  // -----------------------------------------------------------------
  // Helpers
  // -----------------------------------------------------------------
  private evaluatePromo(
    promo: any,
    subtotal: number,
    lines: QuoteLineResult[],
  ): { discountAmount: number; error?: string } {
    if (!promo) return { discountAmount: 0, error: 'invalid' };
    if (!promo.isActive) return { discountAmount: 0, error: 'inactive' };
    if (promo.expiresAt && new Date(promo.expiresAt) < new Date()) {
      return { discountAmount: 0, error: 'expired' };
    }
    if (
      promo.maxUsages !== undefined &&
      promo.maxUsages !== null &&
      promo.usedCount >= promo.maxUsages
    ) {
      return { discountAmount: 0, error: 'used_up' };
    }
    if (promo.minOrderAmount && subtotal < promo.minOrderAmount) {
      return { discountAmount: 0, error: 'min_order' };
    }

    // Applicability — restrict to matching lines when limits exist
    let base = subtotal;
    const hasProductFilter = (promo.appliesToProducts ?? []).length > 0;
    const hasCategoryFilter = (promo.appliesToCategories ?? []).length > 0;
    if (hasProductFilter || hasCategoryFilter) {
      const productIds = new Set(
        (promo.appliesToProducts ?? []).map((id: any) => String(id)),
      );
      // Note: we don't have category info on the quote line, so category
      // applicability is approximated at the product level. Accurate category
      // scoping will come when we hydrate the category id into QuoteLineResult.
      base = lines
        .filter((l) => !l.error)
        .filter((l) =>
          hasProductFilter ? productIds.has(String(l.productId)) : true,
        )
        .reduce((n, l) => n + l.unitPrice * l.quantity, 0);
      if (base <= 0) {
        return { discountAmount: 0, error: 'not_applicable' };
      }
    }

    let discount = 0;
    if (promo.type === 'percent') {
      discount = Math.round((base * promo.value) / 100);
    } else {
      discount = Math.min(base, promo.value);
    }

    return { discountAmount: discount };
  }

  private async getSettings(): Promise<ShopSettings> {
    const doc = await this.settingsModel.findOne({ key: 'global' }).exec();
    if (doc) return doc;
    // Insert a default singleton so downstream reads always succeed.
    return this.settingsModel.create({
      key: 'global',
      deliveryPrices: { courier_yerevan: 500, haypost: 1500 },
      freeDeliveryThreshold: 15000,
      pickupAddress: { hy: '', en: '', ru: '' },
      defaultMadeToOrderDays: 14,
      lowStockThreshold: 2,
      notifications: { emails: [], telegramChatIds: [] },
      orderNumberPrefix: 'CS',
    });
  }

  /**
   * URL the bank should hit after payment. We expose this via
   * /api/shop/payments/return so the server can validate the access token
   * and, for ACBA, pull live status from getOrderStatusExtended.do before
   * redirecting the browser to the Angular result page.
   */
  private buildReturnUrl(orderNumber: string, accessToken: string): string {
    const base =
      this.config.get<string>('ACBA_VPOS_RETURN_BASE_URL') ??
      this.config.get<string>('SHOP_FRONTEND_BASE_URL') ??
      '';
    const params = new URLSearchParams({
      orderNumber,
      token: accessToken,
    }).toString();
    return `${base}/api/shop/payments/return?${params}`;
  }

  /**
   * Final Angular page the browser lands on. Lang defaults to 'hy' because
   * that is the shop's canonical locale and the lang-guard will redirect
   * the user from the unknown-lang slug if needed.
   */
  private buildResultUrl(order: ShopOrder, lang = 'hy'): string {
    const base = this.config.get<string>('SHOP_FRONTEND_BASE_URL') ?? '';
    return `${base}/${lang}/shop/order/${order.orderNumber}?token=${order.accessToken}`;
  }

  /** Constant-time string compare that is safe against length mismatches. */
  private safeEqual(a: string, b: string): boolean {
    if (typeof a !== 'string' || typeof b !== 'string') return false;
    const bufA = Buffer.from(a);
    const bufB = Buffer.from(b);
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  }
}
