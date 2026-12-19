import {
  Body,
  Controller,
  Get,
  Header,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Response } from 'express';
import { ShopOrdersService } from './shop-orders.service';

/**
 * Local-dev mock-payment page.
 *
 * MockPaymentProvider redirects the browser here instead of the bank's
 * hosted page. The HTML has two buttons: Pay (success) and Fail (decline).
 * Submitting either POSTs back to /confirm, which flips the order's payment
 * status via ShopOrdersService.processMockPaymentReturn and finally
 * redirects to the Angular order page.
 *
 * Only reachable when SHOP_PAYMENT_PROVIDER=mock — in production the redirect
 * URL points to ACBA's formUrl and this controller is simply never hit.
 * Hidden from Swagger as it is an internal dev affordance.
 */
@ApiExcludeController()
@Controller('shop/payments/mock')
export class MockPaymentController {
  constructor(private readonly ordersService: ShopOrdersService) {}

  @Get('pay')
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  payPage(
    @Query('orderNumber') orderNumber: string,
    @Query('amount') amount: string,
    @Query('token') token: string,
  ): string {
    const safeOrder = this.escapeHtml(orderNumber ?? '');
    const safeAmount = this.escapeHtml(amount ?? '');
    const safeToken = this.escapeHtml(token ?? '');

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Mock Payment — Clozzet</title>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <style>
    body { font: 16px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; max-width: 480px; margin: 60px auto; padding: 0 24px; color: #111; }
    h2 { margin-bottom: 4px; }
    .meta { color: #666; font-size: 13px; margin-bottom: 24px; }
    .row { margin: 8px 0; }
    .btn { display: inline-block; padding: 12px 32px; border-radius: 8px; cursor: pointer; font-size: 16px; border: none; font-weight: 500; }
    .btn-pay { background: #111; color: #fff; }
    .btn-fail { background: #ef4444; color: #fff; margin-left: 12px; }
    form { margin-top: 24px; }
  </style>
</head>
<body>
  <h2>Mock Payment</h2>
  <p class="meta">Test mode — pick an outcome to simulate the bank's hosted page.</p>
  <div class="row">Order: <strong>${safeOrder}</strong></div>
  <div class="row">Amount: <strong>${safeAmount} AMD</strong></div>
  <form method="POST" action="/api/shop/payments/mock/confirm">
    <input type="hidden" name="orderNumber" value="${safeOrder}">
    <input type="hidden" name="token" value="${safeToken}">
    <button class="btn btn-pay" name="result" value="success" type="submit">Pay (success)</button>
    <button class="btn btn-fail" name="result" value="fail" type="submit">Fail (decline)</button>
  </form>
</body>
</html>`;
  }

  @Post('confirm')
  async confirm(
    @Body('orderNumber') orderNumber: string,
    @Body('token') token: string,
    @Body('result') result: string,
    @Res() res: Response,
  ): Promise<void> {
    try {
      const paid = result === 'success';
      const { redirectUrl } = await this.ordersService.processMockPaymentReturn(
        orderNumber,
        token,
        paid,
      );
      res.redirect(302, redirectUrl);
    } catch {
      // Any error (bad token, missing order) — send the user back to the shop.
      res.redirect(302, '/hy/shop');
    }
  }

  /** Minimal HTML escaper for the handful of query params we echo. */
  private escapeHtml(s: string): string {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
}
