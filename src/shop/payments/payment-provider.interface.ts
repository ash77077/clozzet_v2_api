/**
 * Payment-provider abstraction used by ShopOrdersService.
 *
 * Two concrete implementations exist today:
 *   - MockPaymentProvider  — local dev, renders a pay/fail HTML page
 *   - AcbaVposProvider     — production, talks to ACBA / ArCa iPay REST API
 *
 * The selection is made at bootstrap time by paymentProviderFactory based on
 * the SHOP_PAYMENT_PROVIDER env var ('mock' | 'acba').
 */

export interface PaymentIntent {
  /** Our internal reference. For the mock we mint one; ACBA reuses orderNumber. */
  transactionId: string;
  /** Bank's own reference (ACBA register.do → orderId). Optional for mock. */
  bankOrderId?: string;
  /** Where to send the browser next (ACBA formUrl, or the mock pay page). */
  redirectUrl: string;
  /** Short token used by the return-URL handler to verify the callback. */
  callbackToken?: string;
  /** Scrubbed raw response from the provider (no credentials). */
  raw?: Record<string, any>;
}

export interface PaymentStatusResult {
  transactionId: string;
  bankOrderId?: string;
  status: 'pending' | 'paid' | 'failed';
  paidAt?: Date;
  /** Scrubbed raw provider response — persisted for reconciliation. */
  raw?: Record<string, any>;
}

export interface RefundResult {
  success: boolean;
  raw?: Record<string, any>;
}

export const PAYMENT_PROVIDER = 'PAYMENT_PROVIDER';

export interface IPaymentProvider {
  createPaymentIntent(params: {
    orderNumber: string;
    /** AMD, major units — provider converts to minor units if needed. */
    amount: number;
    /** 'hy' | 'en' | 'ru' — provider maps to its own code if needed. */
    lang: string;
    /** Absolute URL the bank should redirect the browser to after payment. */
    returnUrl: string;
    description?: string;
  }): Promise<PaymentIntent>;

  checkStatus(
    bankOrderId: string,
    orderNumber: string,
  ): Promise<PaymentStatusResult>;

  refund(
    bankOrderId: string,
    amount: number,
    orderNumber: string,
  ): Promise<RefundResult>;
}
