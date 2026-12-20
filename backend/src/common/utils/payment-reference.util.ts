/**
 * Shared normalization for manual payment references (UTR).
 * Keep this policy consistent across Marketplace and Doctor consultation payments.
 * The accepted alphabet intentionally matches the existing Marketplace contract.
 */
export const MANUAL_PAYMENT_REFERENCE_REGEX = /^[A-Z0-9_-]{6,64}$/;

export function normalizeManualPaymentReference(value: string): string {
  return value.trim().toUpperCase();
}
