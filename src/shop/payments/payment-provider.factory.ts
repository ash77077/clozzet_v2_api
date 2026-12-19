import { Logger, Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MockPaymentProvider } from './mock-payment.provider';
import { AcbaVposProvider } from './acba-vpos.provider';
import {
  IPaymentProvider,
  PAYMENT_PROVIDER,
} from './payment-provider.interface';

/**
 * Dynamic provider: picks the concrete IPaymentProvider at bootstrap time
 * based on SHOP_PAYMENT_PROVIDER. Defaults to 'mock' so local dev does not
 * need ACBA credentials.
 */
export const paymentProviderFactory: Provider = {
  provide: PAYMENT_PROVIDER,
  inject: [ConfigService, MockPaymentProvider, AcbaVposProvider],
  useFactory: (
    config: ConfigService,
    mock: MockPaymentProvider,
    acba: AcbaVposProvider,
  ): IPaymentProvider => {
    const choice =
      (config.get<string>('SHOP_PAYMENT_PROVIDER') ?? 'mock').toLowerCase();
    const logger = new Logger('PaymentProviderFactory');
    if (choice === 'acba') {
      logger.log('Using ACBA vPOS payment provider');
      return acba;
    }
    logger.log('Using mock payment provider (local dev)');
    return mock;
  },
};
