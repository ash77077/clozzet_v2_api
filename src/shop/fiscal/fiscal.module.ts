import { Module } from '@nestjs/common';
import { NoopFiscalProvider } from './noop-fiscal.provider';

/**
 * DI token for the active e-HDM fiscal provider. Swap the `useClass` below
 * when a real provider implementation lands — see `docs/shop/EHDM.md`.
 */
export const FISCAL_PROVIDER = 'FISCAL_PROVIDER';

@Module({
  providers: [{ provide: FISCAL_PROVIDER, useClass: NoopFiscalProvider }],
  exports: [FISCAL_PROVIDER],
})
export class FiscalModule {}
