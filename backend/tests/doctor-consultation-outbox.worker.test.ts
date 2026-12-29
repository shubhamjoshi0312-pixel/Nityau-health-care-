import test from 'node:test';
import assert from 'node:assert/strict';
import {
  consultationNotificationCopy,
  consultationOutboxRetryDelayMs,
} from '../src/modules/doctor-consultations/doctor-consultation-outbox.worker.ts';

test('consultation outbox notification copy is bilingual and contains no clinical detail', () => {
  const copy = consultationNotificationCopy('DOCTOR_NO_ANSWER');
  assert.ok(copy);
  assert.equal(copy.titleHi, 'डॉक्टर ने अनुरोध का उत्तर नहीं दिया');
  assert.match(copy.bodyEn, /timed out/i);
  assert.equal(consultationNotificationCopy('UNRECOGNIZED_EVENT'), null);
});

test('finalized prescriptions have a bilingual, privacy-safe patient notification', () => {
  const copy = consultationNotificationCopy('PRESCRIPTION_FINALIZED');
  assert.ok(copy);
  assert.equal(copy.type, 'CONSULTATION_PRESCRIPTION_READY');
  assert.match(copy.titleHi, /पर्ची तैयार है/);
  assert.match(copy.bodyEn, /secure patient record/i);
  assert.doesNotMatch(copy.bodyEn, /diagnosis|medicine|clinical notes/i);
});

test('consultation outbox retries use bounded exponential backoff', () => {
  assert.equal(consultationOutboxRetryDelayMs(1), 60_000);
  assert.equal(consultationOutboxRetryDelayMs(2), 120_000);
  assert.equal(consultationOutboxRetryDelayMs(3), 240_000);
  assert.equal(consultationOutboxRetryDelayMs(99), 3_600_000);
  assert.equal(consultationOutboxRetryDelayMs(0), 60_000);
});
