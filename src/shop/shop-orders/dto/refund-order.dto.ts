import { IsNumber, IsOptional, Min } from 'class-validator';

/**
 * Body for POST /api/shop-admin/orders/:orderNumber/refund.
 * Amount is optional — the service defaults to the full order total.
 * All validation is run by the global ValidationPipe (whitelist: true).
 */
export class RefundOrderDto {
  @IsOptional()
  @IsNumber()
  @Min(1)
  amount?: number;
}
