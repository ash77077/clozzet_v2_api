import { Injectable } from '@nestjs/common';
import * as crypto from 'crypto';
import {
  IPaymentProvider,
  PaymentIntent,
  PaymentStatusResult,
  RefundResult,
} from './payment-provider.interface';

/**
 * Local-dev payment provider.
 *
 * Redirects the browser to an in-app HTML page (served by
 * MockPaymentController) that offers a Pay / Fail button. Clicking either
 * posts back to /api/shop/payments/mock/confirm, which flips the order's
 * payment status and redirects to the Angular order-result page.
 *
 * Never used in production — selection happens in paymentProviderFactory via
 * the SHOP_PAYMENT_PROVIDER env var.
 */
@Injectable()
export class MockPaymentProvider implements IPaymentProvider {
  async createPaymentIntent(params: {
    orderNumber: string;
    amount: number;
    lang: string;
    returnUrl: string;
    description?: string;
  }): Promise<PaymentIntent> {
    const transactionId = `mock_${Date.now()}_${crypto
      .randomBytes(4)
      .toString('hex')}`;
    const callbackToken = crypto.randomBytes(16).toString('hex');

    const redirectUrl =
      `/api/shop/payments/mock/pay?` +
      new URLSearchParams({
        orderNumber: params.orderNumber,
        amount: String(params.amount),
        token: callbackToken,
      }).toString();

    return {
      transactionId,
      redirectUrl,
      callbackToken,
      raw: { mock: true, lang: params.lang },
    };
  }

  async checkStatus(
    bankOrderId: string,
    _orderNumber: string,
  ): Promise<PaymentStatusResult> {
    // The mock relies on the explicit pay/fail click in the HTML page rather
    // than a status query. Reconciliation on a mock order therefore just
    // reports 'pending' and lets it be cancelled by the reservation-expiry
    // cron if the user never came back.
    return { transactionId: bankOrderId, status: 'pending' };
  }

  async refund(
    _bankOrderId: string,
    _amount: number,
    _orderNumber: string,
  ): Promise<RefundResult> {
    return { success: true, raw: { mock: true } };
  }
}
