import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { MockPaymentProvider } from './mock-payment.provider';
import { AcbaVposProvider } from './acba-vpos.provider';
import { paymentProviderFactory } from './payment-provider.factory';
import { PAYMENT_PROVIDER } from './payment-provider.interface';

/**
 * Standalone module that owns the payment-provider implementations.
 *
 * It exposes PAYMENT_PROVIDER (the resolved IPaymentProvider) plus both
 * concrete classes, so other modules (e.g. ShopOrdersModule's
 * MockPaymentController) can inject the mock directly when they need the
 * HTML-page controller regardless of the active provider.
 *
 * MockPaymentController itself lives in ShopOrdersModule to avoid a circular
 * dependency with ShopOrdersService.
 */
@Module({
  imports: [ConfigModule],
  providers: [MockPaymentProvider, AcbaVposProvider, paymentProviderFactory],
  exports: [PAYMENT_PROVIDER, MockPaymentProvider, AcbaVposProvider],
})
export class PaymentsModule {}
