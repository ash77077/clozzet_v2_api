import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { ShopOrdersService } from './shop-orders.service';

/**
 * How far back in time we still bother reconciling. Older pending orders
 * will have been cancelled by releaseExpiredReservations already, so pulling
 * status for them just wastes bank quota.
 */
const RECONCILE_WINDOW_MS = 2 * 60 * 60 * 1000; // 2 hours

@Injectable()
export class ShopOrdersScheduler {
  private readonly logger = new Logger(ShopOrdersScheduler.name);

  constructor(private readonly ordersService: ShopOrdersService) {}

  // Every 5 minutes release reservations whose payment window expired.
  @Cron('0 */5 * * * *')
  async releaseExpiredReservations(): Promise<void> {
    try {
      await this.ordersService.releaseExpiredReservations();
    } catch (err) {
      this.logger.error(
        'Failed to release expired reservations',
        (err as Error).stack,
      );
    }
  }

  /**
   * Every 10 minutes, pull live status for recent payment_pending orders.
   * Guards against lost-return-URL cases — e.g. the customer closes the
   * browser between "Pay at bank" and the final redirect, or the bank's
   * callback is slow.
   */
  @Cron('0 */10 * * * *')
  async reconcilePendingPayments(): Promise<void> {
    try {
      const notBefore = new Date(Date.now() - RECONCILE_WINDOW_MS);
      const orders =
        await this.ordersService.findPendingPaymentsForReconciliation(notBefore);
      if (orders.length === 0) return;
      this.logger.log(
        `Reconciling ${orders.length} pending payment(s)`,
      );
      for (const order of orders) {
        try {
          await this.ordersService.reconcileOrder(order);
        } catch (err) {
          this.logger.warn(
            `Reconcile failed for ${order.orderNumber}: ${(err as Error).message}`,
          );
        }
      }
    } catch (err) {
      this.logger.error(
        'Failed to reconcile pending payments',
        (err as Error).stack,
      );
    }
  }
}
