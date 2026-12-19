/**
 * Minimal interface for a fiscal receipt (e-HDM) provider. Real integrations
 * will need to pass richer order payloads; the stub below logs a message and
 * returns an empty receipt number so the caller can leave the order flagged
 * as pending.
 */
export interface FiscalReceiptProvider {
  issueReceipt(order: any): Promise<{ number: string; issuedAt: Date }>;
}
