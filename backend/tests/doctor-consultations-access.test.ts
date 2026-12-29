import { test, describe, before } from 'node:test';
import assert from 'node:assert';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { canJoinConsultationRoom, consultationPublishSources, matchesConsultationIdempotencyReplay, shouldExpireUnpaidConsultation, shouldMarkDoctorNoAnswer, verifyLiveKitWebhook } from '../src/modules/doctor-consultations/doctor-consultations.routes.js';
import { UserRole } from '../src/common/types/roles.enum.js';
import { cryptoUtil } from '../src/common/utils/crypto.util.js';
import { injectTestDatabaseAdapter } from '../src/database/prisma.js';
import { testPrismaAdapter } from './helpers/in-memory-prisma-adapter.ts';

describe('Doctor live consultation access boundaries', () => {
  const app = createApp();

  before(() => {
    testPrismaAdapter.reset();
    injectTestDatabaseAdapter(testPrismaAdapter);
    testPrismaAdapter.seedTestUser({
      id: 'consultation-doctor-001',
      mobile: '9811200011',
      role: UserRole.DOCTOR,
      fullName: 'Consultation Doctor',
    });
    testPrismaAdapter.seedTestUser({
      id: 'consultation-patient-001',
      mobile: '9811200012',
      role: UserRole.PATIENT,
      fullName: 'Consultation Patient',
    });
  });

  const patientToken = cryptoUtil.signAccessToken({
    userId: 'consultation-patient-001',
    mobile: '9811200012',
    role: UserRole.PATIENT,
  });

  test('LiveKit webhook verification checks JWT issuer, expiry, and exact raw-body digest', () => {
    const apiKey = 'test-livekit-key';
    const apiSecret = 'test-livekit-secret';
    const body = JSON.stringify({
      id: 'livekit-event-001',
      event: 'room_started',
      room: { name: 'ayuvdwar-consultation-test' },
    });
    const sha256 = crypto.createHash('sha256').update(Buffer.from(body, 'utf8')).digest('base64');
    const token = jwt.sign({ sha256 }, apiSecret, {
      algorithm: 'HS256',
      issuer: apiKey,
      expiresIn: '5m',
    });
    const event = verifyLiveKitWebhook(Buffer.from(body, 'utf8'), token, apiKey, apiSecret);
    assert.strictEqual(event.id, 'livekit-event-001');
    assert.throws(() => verifyLiveKitWebhook(Buffer.from(body + ' ', 'utf8'), token, apiKey, apiSecret));
    const wrongIssuer = jwt.sign({ sha256 }, apiSecret, {
      algorithm: 'HS256',
      issuer: 'another-project',
      expiresIn: '5m',
    });
    assert.throws(() => verifyLiveKitWebhook(body, wrongIssuer, apiKey, apiSecret));
  });

  test('idempotency replay accepts only the same patient, doctor, and consultation mode', () => {
    const original = {
      patientId: 'patient-1',
      doctorProfileId: 'doctor-1',
      mode: 'VIDEO' as const,
    };
    assert.strictEqual(matchesConsultationIdempotencyReplay(original, original), true);
    assert.strictEqual(matchesConsultationIdempotencyReplay(original, {
      ...original,
      doctorProfileId: 'doctor-2',
    }), false);
    assert.strictEqual(matchesConsultationIdempotencyReplay(original, {
      ...original,
      mode: 'AUDIO',
    }), false);
    assert.strictEqual(matchesConsultationIdempotencyReplay(original, {
      ...original,
      patientId: 'patient-2',
    }), false);
  });

  test('LiveKit publishing permissions match the booked consultation mode', () => {
    assert.deepStrictEqual(consultationPublishSources('AUDIO'), ['microphone']);
    assert.deepStrictEqual(consultationPublishSources('VIDEO'), ['camera', 'microphone']);
  });

  test('LiveKit room access is limited to the patient or assigned doctor after acceptance', () => {
    const consultation = {
      patientId: 'patient-1',
      doctorUserId: 'doctor-user-1',
      status: 'ACCEPTED',
      payments: [{ status: 'CAPTURED' }],
    };
    assert.strictEqual(canJoinConsultationRoom(consultation, { id: 'patient-1', role: UserRole.PATIENT }), true);
    assert.strictEqual(canJoinConsultationRoom(consultation, { id: 'doctor-user-1', role: UserRole.DOCTOR }), true);
    for (const paymentStatus of ['PENDING', 'AUTHORIZED', 'FAILED', 'VOID_PENDING', 'VOIDED', 'REFUND_PENDING', 'REFUNDED']) {
      assert.strictEqual(
        canJoinConsultationRoom({ ...consultation, payments: [{ status: paymentStatus }] }, { id: 'patient-1', role: UserRole.PATIENT }),
        false,
        `room access must be denied for payment status ${paymentStatus}`
      );
    }
    assert.strictEqual(
      canJoinConsultationRoom({ ...consultation, payments: [] }, { id: 'patient-1', role: UserRole.PATIENT }),
      false,
      'room access must be denied when no payment record exists'
    );
    assert.strictEqual(canJoinConsultationRoom(consultation, { id: 'other-patient', role: UserRole.PATIENT }), false);
    assert.strictEqual(canJoinConsultationRoom(consultation, { id: 'other-doctor', role: UserRole.DOCTOR }), false);
    assert.strictEqual(canJoinConsultationRoom(consultation, { id: 'patient-1', role: UserRole.SUPER_ADMIN }), false);
    for (const status of [
      'CREATED',
      'PAYMENT_PENDING',
      'PAYMENT_AUTHORIZED',
      'PAYMENT_EXPIRED',
      'RINGING',
      'DOCTOR_NO_ANSWER',
      'PATIENT_CANCELLED',
      'DOCTOR_DECLINED',
      'FAILED',
      'REFUND_PENDING',
      'REFUNDED',
      'DISPUTED',
    ]) {
      assert.strictEqual(
        canJoinConsultationRoom({ ...consultation, status }, { id: 'patient-1', role: UserRole.PATIENT }),
        false,
        `patient must not join a consultation in ${status}`
      );
      assert.strictEqual(
        canJoinConsultationRoom({ ...consultation, status }, { id: 'doctor-user-1', role: UserRole.DOCTOR }),
        false,
        `doctor must not join a consultation in ${status}`
      );
    }
  });

  test('doctor no-answer timeout applies only to expired ringing requests', () => {
    const now = new Date('2026-12-19T20:00:00.000Z');
    assert.strictEqual(shouldMarkDoctorNoAnswer({
      status: 'RINGING',
      ringExpiresAt: new Date('2026-12-19T19:59:59.000Z'),
    }, now), true);
    assert.strictEqual(shouldMarkDoctorNoAnswer({
      status: 'RINGING',
      ringExpiresAt: new Date('2026-12-19T20:00:01.000Z'),
    }, now), false);
    assert.strictEqual(shouldMarkDoctorNoAnswer({
      status: 'ACCEPTED',
      ringExpiresAt: new Date('2026-12-19T19:00:00.000Z'),
    }, now), false);
    assert.strictEqual(shouldMarkDoctorNoAnswer({
      status: 'RINGING',
      ringExpiresAt: null,
    }, now), false);
  });

  test('only expired unpaid consultation intents are eligible for lazy expiry', () => {
    const now = new Date('2026-12-19T20:00:00.000Z');
    assert.strictEqual(shouldExpireUnpaidConsultation({
      status: 'PAYMENT_PENDING',
      expiresAt: new Date('2026-12-19T19:59:59.000Z'),
    }, now), true);
    assert.strictEqual(shouldExpireUnpaidConsultation({
      status: 'PAYMENT_PENDING',
      expiresAt: new Date('2026-12-19T20:00:01.000Z'),
    }, now), false);
    for (const status of ['PAYMENT_AUTHORIZED', 'RINGING', 'ACCEPTED', 'IN_PROGRESS', 'COMPLETED']) {
      assert.strictEqual(shouldExpireUnpaidConsultation({
        status,
        expiresAt: new Date('2026-12-19T19:00:00.000Z'),
      }, now), false, `must not expire consultation in ${status}`);
    }
  });

  test('all private doctor availability and consultation controls reject unauthenticated requests', async () => {
    const endpoints = [
      request(app).get('/api/v1/doctors/me/availability'),
      request(app).patch('/api/v1/doctors/me/availability').send({ status: 'ONLINE' }),
      request(app).get('/api/v1/doctors/me/settings'),
      request(app).post('/api/v1/doctors/me/heartbeat').send({}),
      request(app).put('/api/v1/doctors/me/fees').send({ videoFeePaise: 10000, audioFeePaise: 5000 }),
      request(app).get('/api/v1/doctors/me/consultations/incoming'),
      request(app).get('/api/v1/doctors/me/consultations/active'),
      request(app).post('/api/v1/doctors/me/consultations/consultation-unknown/accept').send({}),
      request(app).post('/api/v1/doctors/me/consultations/consultation-unknown/decline').send({}),
    ];
    for (const endpoint of endpoints) {
      const response = await endpoint;
      assert.strictEqual(response.status, 401);
      assert.strictEqual(response.body.error.code, 'UNAUTHORIZED');
    }
  });

  test('private doctor controls reject patient-role tokens before accessing doctor data', async () => {
    const endpoints = [
      request(app).get('/api/v1/doctors/me/availability'),
      request(app).patch('/api/v1/doctors/me/availability').send({ status: 'ONLINE' }),
      request(app).get('/api/v1/doctors/me/settings'),
      request(app).post('/api/v1/doctors/me/heartbeat').send({}),
      request(app).put('/api/v1/doctors/me/fees').send({ videoFeePaise: 10000, audioFeePaise: 5000 }),
      request(app).get('/api/v1/doctors/me/consultations/incoming'),
      request(app).get('/api/v1/doctors/me/consultations/active'),
      request(app).post('/api/v1/doctors/me/consultations/consultation-unknown/accept').send({}),
      request(app).post('/api/v1/doctors/me/consultations/consultation-unknown/decline').send({}),
    ];
    for (const endpoint of endpoints) {
      const response = await endpoint.set('Authorization', `Bearer ${patientToken}`);
      assert.strictEqual(response.status, 403);
      assert.strictEqual(response.body.error.code, 'INSUFFICIENT_PERMISSIONS');
    }
  });

  test('doctor active consultation worklist rejects unauthenticated requests', async () => {
    const response = await request(app).get('/api/v1/doctors/me/consultations/active');
    assert.strictEqual(response.status, 401);
    assert.strictEqual(response.body.error.code, 'UNAUTHORIZED');
  });

  test('doctor active consultation worklist rejects patient accounts', async () => {
    const patientToken = cryptoUtil.signAccessToken({
      userId: 'consultation-patient-001',
      mobile: '9811200012',
      role: UserRole.PATIENT,
    });
    const response = await request(app)
      .get('/api/v1/doctors/me/consultations/active')
      .set('Authorization', `Bearer ${patientToken}`);
    assert.strictEqual(response.status, 403);
    assert.strictEqual(response.body.error.code, 'INSUFFICIENT_PERMISSIONS');
  });

  test('doctor notification inbox rejects unauthenticated requests', async () => {
    const response = await request(app).get('/api/v1/doctors/me/notifications');
    assert.strictEqual(response.status, 401);
    assert.strictEqual(response.body.error.code, 'UNAUTHORIZED');
  });

  test('doctor notification inbox rejects patient accounts', async () => {
    const response = await request(app)
      .get('/api/v1/doctors/me/notifications')
      .set('Authorization', `Bearer ${patientToken}`);
    assert.strictEqual(response.status, 403);
    assert.strictEqual(response.body.error.code, 'INSUFFICIENT_PERMISSIONS');
  });

  test('doctor notification inbox fails closed when doctor profile is not verified/public', async () => {
    const doctorToken = cryptoUtil.signAccessToken({
      userId: 'consultation-doctor-001',
      mobile: '9811200011',
      role: UserRole.DOCTOR,
    });
    const endpoints = [
      request(app).get('/api/v1/doctors/me/notifications'),
      request(app).patch('/api/v1/doctors/me/notifications/notification-1/read'),
      request(app).post('/api/v1/doctors/me/notifications/read-all'),
    ];
    for (const endpoint of endpoints) {
      const response = await endpoint.set('Authorization', `Bearer ${doctorToken}`);
      assert.strictEqual(response.status, 403);
      assert.strictEqual(response.body.error.code, 'INSUFFICIENT_PERMISSIONS');
    }
  });

  test('doctor notification read endpoints reject unauthenticated requests', async () => {
    const readOne = await request(app)
      .patch('/api/v1/doctors/me/notifications/notification-1/read');
    const readAll = await request(app)
      .post('/api/v1/doctors/me/notifications/read-all');
    assert.strictEqual(readOne.status, 401);
    assert.strictEqual(readAll.status, 401);
  });

  test('patient consultation inbox rejects unauthenticated requests', async () => {
    const response = await request(app).get('/api/v1/doctors/consultations');
    assert.strictEqual(response.status, 401);
    assert.strictEqual(response.body.error.code, 'UNAUTHORIZED');
  });

  test('patient consultation inbox rejects doctor accounts', async () => {
    const doctorToken = cryptoUtil.signAccessToken({
      userId: 'consultation-doctor-001',
      mobile: '9811200011',
      role: UserRole.DOCTOR,
    });
    const response = await request(app)
      .get('/api/v1/doctors/consultations')
      .set('Authorization', `Bearer ${doctorToken}`);
    assert.strictEqual(response.status, 403);
    assert.strictEqual(response.body.error.code, 'INSUFFICIENT_PERMISSIONS');
  });

  test('patient prescription endpoint rejects unauthenticated requests', async () => {
    const response = await request(app)
      .get('/api/v1/doctors/consultations/consultation-unknown/prescription');
    assert.strictEqual(response.status, 401);
    assert.strictEqual(response.body.error.code, 'UNAUTHORIZED');
  });

  test('patient prescription endpoint rejects doctor accounts', async () => {
    const doctorToken = cryptoUtil.signAccessToken({
      userId: 'consultation-doctor-001',
      mobile: '9811200011',
      role: UserRole.DOCTOR,
    });
    const response = await request(app)
      .get('/api/v1/doctors/consultations/consultation-unknown/prescription')
      .set('Authorization', `Bearer ${doctorToken}`);
    assert.strictEqual(response.status, 403);
    assert.strictEqual(response.body.error.code, 'INSUFFICIENT_PERMISSIONS');
  });

  test('patient prescription inbox rejects unauthenticated requests', async () => {
    const response = await request(app).get('/api/v1/doctors/me/prescriptions');
    assert.strictEqual(response.status, 401);
    assert.strictEqual(response.body.error.code, 'UNAUTHORIZED');
  });

  test('patient prescription inbox rejects doctor accounts', async () => {
    const doctorToken = cryptoUtil.signAccessToken({
      userId: 'consultation-doctor-001',
      mobile: '9811200011',
      role: UserRole.DOCTOR,
    });
    const response = await request(app)
      .get('/api/v1/doctors/me/prescriptions')
      .set('Authorization', `Bearer ${doctorToken}`);
    assert.strictEqual(response.status, 403);
    assert.strictEqual(response.body.error.code, 'INSUFFICIENT_PERMISSIONS');
  });

  test('completed consultation worklist rejects unauthenticated requests', async () => {
    const response = await request(app).get('/api/v1/doctors/me/consultations/completed');
    assert.strictEqual(response.status, 401);
    assert.strictEqual(response.body.error.code, 'UNAUTHORIZED');
  });

  test('completed consultation worklist is restricted to doctor accounts', async () => {
    const response = await request(app)
      .get('/api/v1/doctors/me/consultations/completed')
      .set('Authorization', `Bearer ${patientToken}`);
    assert.strictEqual(response.status, 403);
    assert.strictEqual(response.body.error.code, 'INSUFFICIENT_PERMISSIONS');
  });

  test('incoming consultation list rejects unauthenticated requests', async () => {
    const response = await request(app).get('/api/v1/doctors/me/consultations/incoming');
    assert.strictEqual(response.status, 401);
    assert.strictEqual(response.body.error.code, 'UNAUTHORIZED');
  });

  test('incoming consultation list is restricted to doctor accounts', async () => {
    const response = await request(app)
      .get('/api/v1/doctors/me/consultations/incoming')
      .set('Authorization', `Bearer ${patientToken}`);
    assert.strictEqual(response.status, 403);
    assert.strictEqual(response.body.error.code, 'INSUFFICIENT_PERMISSIONS');
  });
  test('doctor prescription draft endpoint rejects unauthenticated requests', async () => {
    const response = await request(app)
      .get('/api/v1/doctors/me/consultations/consultation-unknown/prescription');
    assert.strictEqual(response.status, 401);
    assert.strictEqual(response.body.error.code, 'UNAUTHORIZED');
  });

  test('doctor prescription draft endpoint rejects patient accounts', async () => {
    const response = await request(app)
      .get('/api/v1/doctors/me/consultations/consultation-unknown/prescription')
      .set('Authorization', `Bearer ${patientToken}`);
    assert.strictEqual(response.status, 403);
    assert.strictEqual(response.body.error.code, 'INSUFFICIENT_PERMISSIONS');
  });

  test('doctor prescription write endpoint rejects unauthenticated requests', async () => {
    const response = await request(app)
      .put('/api/v1/doctors/me/consultations/consultation-unknown/prescription')
      .send({ items: [{ itemType: 'INSTRUCTION', displayName: 'Test' }] });
    assert.strictEqual(response.status, 401);
    assert.strictEqual(response.body.error.code, 'UNAUTHORIZED');
  });

  test('doctor prescription write endpoint rejects patient accounts', async () => {
    const response = await request(app)
      .put('/api/v1/doctors/me/consultations/consultation-unknown/prescription')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({ items: [{ itemType: 'INSTRUCTION', displayName: 'Test' }] });
    assert.strictEqual(response.status, 403);
    assert.strictEqual(response.body.error.code, 'INSUFFICIENT_PERMISSIONS');
  });

});
