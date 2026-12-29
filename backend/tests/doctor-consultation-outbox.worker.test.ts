import test from 'node:test';
import assert from 'node:assert/strict';
import {
  consultationNotificationCopy,
  doctorConsultationNotificationCopy,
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


test('doctor lifecycle notification copy is limited to supported non-clinical events', () => {
  const expected = [
    'PAYMENT_EXPIRED',
    'PATIENT_CANCELLED',
    'CONSULTATION_COMPLETED',
    'CONSULTATION_FAILED',
  ];
  for (const eventType of expected) {
    const copy = doctorConsultationNotificationCopy(eventType);
    assert.ok(copy, `expected doctor copy for ${eventType}`);
    assert.ok(copy.titleHi.length > 0);
    assert.ok(copy.titleEn.length > 0);
    assert.ok(copy.bodyHi.length > 0);
    assert.ok(copy.bodyEn.length > 0);
    assert.doesNotMatch(
      `${copy.titleHi} ${copy.titleEn} ${copy.bodyHi} ${copy.bodyEn}`,
      /patient name|phone|diagnosis|medicine|clinical notes|symptom/i
    );
  }
  assert.equal(doctorConsultationNotificationCopy('DOCTOR_ACCEPTED'), null);
  assert.equal(doctorConsultationNotificationCopy('PRESCRIPTION_FINALIZED'), null);
  assert.equal(doctorConsultationNotificationCopy('UNKNOWN_EVENT'), null);
});

test('consultation outbox retries use bounded exponential backoff', () => {
  assert.equal(consultationOutboxRetryDelayMs(1), 60_000);
  assert.equal(consultationOutboxRetryDelayMs(2), 120_000);
  assert.equal(consultationOutboxRetryDelayMs(3), 240_000);
  assert.equal(consultationOutboxRetryDelayMs(99), 3_600_000);
  assert.equal(consultationOutboxRetryDelayMs(0), 60_000);
});

import {
  shouldExpireUnpaidConsultation,
  shouldMarkDoctorNoAnswer,
} from '../src/modules/doctor-consultations/doctor-consultation-timeout.worker.ts';

test('scheduled timeout helpers expire only due unpaid intents', () => {
  const now = new Date('2026-12-30T12:00:00.000Z');
  assert.equal(shouldExpireUnpaidConsultation({ status: 'PAYMENT_PENDING', expiresAt: '2026-12-30T11:59:59.000Z' }, now), true);
  assert.equal(shouldExpireUnpaidConsultation({ status: 'PAYMENT_PENDING', expiresAt: '2026-12-30T12:00:01.000Z' }, now), false);
  assert.equal(shouldExpireUnpaidConsultation({ status: 'PAYMENT_AUTHORIZED', expiresAt: '2026-12-30T11:00:00.000Z' }, now), false);
  assert.equal(shouldExpireUnpaidConsultation({ status: 'PAYMENT_PENDING', expiresAt: null }, now), false);
});

test('scheduled timeout helpers mark only due ringing consultations as no-answer', () => {
  const now = new Date('2026-12-30T12:00:00.000Z');
  assert.equal(shouldMarkDoctorNoAnswer({ status: 'RINGING', ringExpiresAt: '2026-12-30T11:59:59.000Z' }, now), true);
  assert.equal(shouldMarkDoctorNoAnswer({ status: 'RINGING', ringExpiresAt: '2026-12-30T12:00:01.000Z' }, now), false);
  assert.equal(shouldMarkDoctorNoAnswer({ status: 'ACCEPTED', ringExpiresAt: '2026-12-30T11:00:00.000Z' }, now), false);
  assert.equal(shouldMarkDoctorNoAnswer({ status: 'RINGING', ringExpiresAt: null }, now), false);
});
