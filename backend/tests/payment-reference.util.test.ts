import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MANUAL_PAYMENT_REFERENCE_REGEX,
  normalizeManualPaymentReference,
} from '../src/common/utils/payment-reference.util.js';

test('normalizes manual payment references consistently', () => {
  assert.equal(normalizeManualPaymentReference('  ab12_cd-34  '), 'AB12_CD-34');
});

test('accepts the existing Marketplace UTR alphabet and length', () => {
  for (const value of ['ABC123', 'ABC_123', 'ABC-123', 'A'.repeat(64)]) {
    assert.equal(MANUAL_PAYMENT_REFERENCE_REGEX.test(value), true);
  }
});

test('rejects references outside the shared length and alphabet', () => {
  for (const value of ['ABCDE', 'A'.repeat(65), 'ABC 123', 'ABC.123', '']) {
    assert.equal(MANUAL_PAYMENT_REFERENCE_REGEX.test(value), false);
  }
});
