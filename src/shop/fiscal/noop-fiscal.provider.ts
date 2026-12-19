import { Injectable, Logger } from '@nestjs/common';
import { FiscalReceiptProvider } from './fiscal-receipt.interface';

/**
 * Stub e-HDM provider. Does NOT talk to any real fiscal device — it only logs
 * a warning so operators know a real provider still needs to be wired in. The
 * order's `fiscalReceipt.status` is left as `pending` by the caller until a
 * real implementation is swapped in via `fiscal.module.ts`.
 */
@Injectable()
export class NoopFiscalProvider implements FiscalReceiptProvider {
  private readonly logger = new Logger(NoopFiscalProvider.name);

  async issueReceipt(
    order: any,
  ): Promise<{ number: string; issuedAt: Date }> {
    this.logger.log(
      `[fiscal-stub] Receipt pending for order ${order.orderNumber}. Wire a real e-HDM provider here.`,
    );
    return { number: '', issuedAt: new Date() };
  }
}
