import crypto from 'crypto';

/**
 * Generates a stable, non-sequential, human-readable Patient ID
 * Format: NA-P-XXXXXXXX (e.g. NA-P-7K9M2W4X)
 * Safe to display to patient / support staff.
 * Contains no embedded mobile number or date of birth.
 */
export function generatePatientId(): string {
  // 32 high-contrast alphanumeric characters (excluding ambiguous: 0, O, 1, I)
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const bytes = crypto.randomBytes(8);
  let result = '';
  for (let i = 0; i < 8; i++) {
    result += alphabet[bytes[i] % alphabet.length];
  }
  return `NA-P-${result}`;
}
