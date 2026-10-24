import crypto from 'crypto';

// Unambiguous alphanumeric alphabet excluding 0, 1, I, O
const PATIENT_ID_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const PATIENT_ID_LENGTH = 8;

/**
 * Generates a collision-resistant, non-PII patient identifier in the format NA-P-XXXXXXXX.
 * Never embeds timestamps, birthdates, or mobile numbers.
 */
export function generatePatientId(): string {
  const bytes = crypto.randomBytes(PATIENT_ID_LENGTH);
  let suffix = '';
  for (let i = 0; i < PATIENT_ID_LENGTH; i++) {
    suffix += PATIENT_ID_ALPHABET[bytes[i] % PATIENT_ID_ALPHABET.length];
  }
  return `NA-P-${suffix}`;
}
