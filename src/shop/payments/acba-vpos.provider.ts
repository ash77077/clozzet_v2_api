import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as https from 'https';
import { URL, URLSearchParams } from 'url';
import {
  IPaymentProvider,
  PaymentIntent,
  PaymentStatusResult,
  RefundResult,
} from './payment-provider.interface';

// ---------------------------------------------------------------------------
// ACBA vPOS (ArCa / BPC iPay REST) integration.
//
// This module implements the standard ArCa iPay REST pattern used by most
// Armenian banks (ACBA, Ameriabank, Converse, VTB...). The exact URLs,
// amount format, currency code, language codes, status codes and errorCode
// semantics must be confirmed with ACBA before go-live — see
// docs/shop/ACBA-INTEGRATION.md for the checklist.
//
// Required env:
//   ACBA_VPOS_BASE_URL        — https://ipaytest.arca.am/payment/rest (test)
//                                or whatever ACBA provides for production
//   ACBA_VPOS_USERNAME        — merchant login provided by ACBA
//   ACBA_VPOS_PASSWORD        — merchant password (kept secret, never logged)
//   ACBA_VPOS_RETURN_BASE_URL — optional, defaults to SHOP_FRONTEND_BASE_URL
//
// SECURITY: scrubSecrets() strips userName/password from any response before
// it is persisted on the order. Never log the request body as-is.
// ---------------------------------------------------------------------------

/**
 * Language codes accepted by ArCa iPay. ArCa historically did not ship an
 * Armenian hosted-page translation — 'hy' falls back to 'ru'. Confirm with
 * ACBA whether their deployment serves a native Armenian page now.
 */
const LANG_MAP: Record<string, string> = {
  hy: 'ru', // TODO: confirm — ArCa may now support 'hy'
  en: 'en',
  ru: 'ru',
};

/**
 * ArCa orderStatus enumeration (standard BPC iPay REST values).
 * 0 — registered, not yet paid
 * 1 — pre-authorised (hold)
 * 2 — authorised / paid
 * 3 — authorisation cancelled
 * 4 — refunded
 * 5 — ACS authorisation initiated
 * 6 — declined
 * Confirm these with ACBA.
 */
const STATUS_PAID = 2;
const STATUS_CANCELLED = 3;
const STATUS_DECLINED = 6;

@Injectable()
export class AcbaVposProvider implements IPaymentProvider {
  private readonly logger = new Logger(AcbaVposProvider.name);
  private readonly baseUrl: string;
  private readonly username: string;
  private readonly password: string;
  private readonly returnBaseUrl: string;

  constructor(private readonly config: ConfigService) {
    // Lazily resolve env vars so that running with SHOP_PAYMENT_PROVIDER=mock
    // (no ACBA creds configured) does not crash. The factory only wires this
    // provider when provider === 'acba', at which point missing vars must
    // fail loudly.
    this.baseUrl = this.config.get<string>('ACBA_VPOS_BASE_URL') ?? '';
    this.username = this.config.get<string>('ACBA_VPOS_USERNAME') ?? '';
    this.password = this.config.get<string>('ACBA_VPOS_PASSWORD') ?? '';
    this.returnBaseUrl =
      this.config.get<string>('ACBA_VPOS_RETURN_BASE_URL') ??
      this.config.get<string>('SHOP_FRONTEND_BASE_URL') ??
      '';
  }

  async createPaymentIntent(params: {
    orderNumber: string;
    amount: number;
    lang: string;
    returnUrl: string;
    description?: string;
  }): Promise<PaymentIntent> {
    this.assertConfigured();

    // ArCa expects amounts in minor units (AMD × 100). TODO: confirm.
    const amountMinorUnits = Math.round(params.amount * 100);

    const body = new URLSearchParams({
      userName: this.username,
      password: this.password,
      orderNumber: params.orderNumber,
      amount: String(amountMinorUnits),
      currency: '051', // AMD ISO 4217 numeric — TODO: confirm with ACBA
      returnUrl: params.returnUrl,
      description:
        params.description ?? `Clozzet order ${params.orderNumber}`,
      language: LANG_MAP[params.lang] ?? 'ru',
      // TODO: add sessionTimeoutSecs, pageView (DESKTOP/MOBILE) if required
    });

    const response = await this.post<{
      orderId?: string;
      formUrl?: string;
      errorCode?: string;
      errorMessage?: string;
    }>('/register.do', body);

    // ArCa convention: errorCode '0' or absent means success.
    if (response.errorCode && response.errorCode !== '0') {
      this.logger.error(
        `ACBA register.do error ${response.errorCode}: ${response.errorMessage} for order ${params.orderNumber}`,
      );
      throw new Error(
        `Payment registration failed: ${response.errorMessage ?? response.errorCode}`,
      );
    }

    if (!response.formUrl || !response.orderId) {
      throw new Error('ACBA register.do returned no formUrl or orderId');
    }

    this.logger.log(
      `ACBA registered payment for ${params.orderNumber}: bankOrderId=${response.orderId}`,
    );

    return {
      transactionId: params.orderNumber,
      bankOrderId: response.orderId,
      redirectUrl: response.formUrl,
      raw: this.scrubSecrets(response),
    };
  }

  async checkStatus(
    bankOrderId: string,
    orderNumber: string,
  ): Promise<PaymentStatusResult> {
    this.assertConfigured();

    const body = new URLSearchParams({
      userName: this.username,
      password: this.password,
      orderId: bankOrderId,
      language: 'en',
    });

    const response = await this.post<any>(
      '/getOrderStatusExtended.do',
      body,
    );

    const orderStatus = Number(
      response.orderStatus ?? response.OrderStatus ?? -1,
    );

    let status: 'pending' | 'paid' | 'failed';
    let paidAt: Date | undefined;

    if (orderStatus === STATUS_PAID) {
      status = 'paid';
      paidAt = new Date();
    } else if (
      orderStatus === STATUS_CANCELLED ||
      orderStatus === STATUS_DECLINED
    ) {
      status = 'failed';
    } else {
      status = 'pending';
    }

    return {
      transactionId: orderNumber,
      bankOrderId,
      status,
      paidAt,
      raw: this.scrubSecrets(response),
    };
  }

  async refund(
    bankOrderId: string,
    amount: number,
    orderNumber: string,
  ): Promise<RefundResult> {
    this.assertConfigured();

    const amountMinorUnits = Math.round(amount * 100); // TODO: confirm minor units

    const body = new URLSearchParams({
      userName: this.username,
      password: this.password,
      orderId: bankOrderId,
      amount: String(amountMinorUnits),
      // TODO: add currency if required by ACBA refund.do
    });

    const response = await this.post<any>('/refund.do', body);

    const success = !response.errorCode || response.errorCode === '0';
    this.logger.log(
      `ACBA refund for order ${orderNumber} bankOrderId=${bankOrderId}: success=${success}`,
    );

    return { success, raw: this.scrubSecrets(response) };
  }

  // ------------------------------------------------------------------
  // Internals
  // ------------------------------------------------------------------

  private assertConfigured(): void {
    if (!this.baseUrl || !this.username || !this.password) {
      throw new Error(
        'ACBA vPOS is not configured — set ACBA_VPOS_BASE_URL, ACBA_VPOS_USERNAME, ACBA_VPOS_PASSWORD',
      );
    }
  }

  private async post<T>(path: string, body: URLSearchParams): Promise<T> {
    return new Promise((resolve, reject) => {
      const url = new URL(path, this.baseUrl);
      const postData = body.toString();
      const options: https.RequestOptions = {
        hostname: url.hostname,
        port: url.port || 443,
        path: url.pathname + url.search,
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Content-Length': Buffer.byteLength(postData),
        },
        // TODO: If ACBA requires a specific CA, set `ca:` here
      };

      const req = https.request(options, (res) => {
        let data = '';
        res.on('data', (chunk) => {
          data += chunk;
        });
        res.on('end', () => {
          try {
            resolve(JSON.parse(data) as T);
          } catch {
            reject(
              new Error(`ACBA non-JSON response: ${data.slice(0, 200)}`),
            );
          }
        });
      });

      req.on('error', reject);
      req.write(postData);
      req.end();
    });
  }

  /**
   * Remove userName/password keys before persisting a bank response on an
   * order. ACBA's responses don't normally echo credentials, but this is a
   * belt-and-braces guard against future changes.
   */
  private scrubSecrets(obj: Record<string, any>): Record<string, any> {
    if (!obj || typeof obj !== 'object') return {};
    const { userName, password, ...rest } = obj;
    void userName;
    void password;
    return rest;
  }
}
