import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { UserRole } from '../src/common/types/roles.enum.js';
import { cryptoUtil } from '../src/common/utils/crypto.util.js';
import { injectTestDatabaseAdapter } from '../src/database/prisma.js';
import { testPrismaAdapter } from './helpers/in-memory-prisma-adapter.js';

async function request(
  baseUrl: string,
  method: string,
  path: string,
  token?: string,
  body?: unknown
): Promise<{ status: number; body: any }> {
  const payload = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
  return new Promise((resolve, reject) => {
    const req = http.request(new URL(path, baseUrl), {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(payload ? {
          'Content-Type': 'application/json',
          'Content-Length': String(payload.byteLength),
        } : {}),
      },
    }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        let parsed: any = raw;
        try { parsed = raw ? JSON.parse(raw) : null; } catch { /* keep raw */ }
        resolve({ status: res.statusCode ?? 500, body: parsed });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

describe('Clinical prescription API access control', () => {
  let server: http.Server;
  let baseUrl = '';
  let doctorToken = '';
  let patientToken = '';

  before(async () => {
    injectTestDatabaseAdapter(testPrismaAdapter);
    testPrismaAdapter.reset();
    const doctorId = crypto.randomUUID();
    const patientId = crypto.randomUUID();
    const doctorMobile = '9000000101';
    const patientMobile = '9000000102';
    testPrismaAdapter.seedTestUser({
      id: doctorId, mobile: doctorMobile, role: UserRole.DOCTOR,
    });
    testPrismaAdapter.seedTestUser({
      id: patientId, mobile: patientMobile, role: UserRole.PATIENT,
    });
    doctorToken = cryptoUtil.signAccessToken({
      userId: doctorId, mobile: doctorMobile, role: UserRole.DOCTOR,
    });
    patientToken = cryptoUtil.signAccessToken({
      userId: patientId, mobile: patientMobile, role: UserRole.PATIENT,
    });

    server = http.createServer(createApp());
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    injectTestDatabaseAdapter(null);
  });

  it('rejects unauthenticated access to doctor prescription drafts', async () => {
    const result = await request(baseUrl, 'POST', '/api/v1/doctor/prescriptions/drafts', undefined, {});
    assert.equal(result.status, 401);
  });

  it('prevents a patient from creating a doctor prescription draft', async () => {
    const result = await request(
      baseUrl, 'POST', '/api/v1/doctor/prescriptions/drafts', patientToken, {}
    );
    assert.equal(result.status, 403);
  });

  it('prevents a doctor from reading the patient prescription inbox', async () => {
    const result = await request(
      baseUrl, 'GET', '/api/v1/patient/prescriptions', doctorToken
    );
    assert.equal(result.status, 403);
  });

  it('prevents a patient from using the doctor consultation patient lookup', async () => {
    const result = await request(
      baseUrl,
      'GET',
      '/api/v1/doctor/patients/NA-P-ABCDEFGH/consultation-access',
      patientToken
    );
    assert.equal(result.status, 403);
  });

  it('prevents a patient from reading the doctor active consultation worklist', async () => {
    const result = await request(
      baseUrl,
      'GET',
      '/api/v1/doctor/consultations/active',
      patientToken
    );
    assert.equal(result.status, 403);
  });

  it('requires authentication for the doctor active consultation worklist', async () => {
    const result = await request(
      baseUrl,
      'GET',
      '/api/v1/doctor/consultations/active'
    );
    assert.equal(result.status, 401);
  });

  it('requires authentication for patient video consultation invitations', async () => {
    const result = await request(
      baseUrl, 'GET', '/api/v1/patient/video-consultations/invitations'
    );
    assert.equal(result.status, 401);
  });

  it('prevents a doctor from reading patient video consultation invitations', async () => {
    const result = await request(
      baseUrl, 'GET', '/api/v1/patient/video-consultations/invitations', doctorToken
    );
    assert.equal(result.status, 403);
  });

  it('prevents a patient from requesting a doctor video participant token', async () => {
    const result = await request(
      baseUrl,
      'POST',
      `/api/v1/doctor/consultations/${crypto.randomUUID()}/video-token`,
      patientToken
    );
    assert.equal(result.status, 403);
  });

  it('prevents a doctor from requesting a patient video participant token', async () => {
    const result = await request(
      baseUrl,
      'POST',
      `/api/v1/patient/video-consultations/${crypto.randomUUID()}/video-token`,
      doctorToken
    );
    assert.equal(result.status, 403);
  });

  it('requires authentication before issuing a doctor video participant token', async () => {
    const result = await request(
      baseUrl,
      'POST',
      `/api/v1/doctor/consultations/${crypto.randomUUID()}/video-token`
    );
    assert.equal(result.status, 401);
  });

  it('validates the doctor draft payload before database writes', async () => {
    const result = await request(
      baseUrl, 'POST', '/api/v1/doctor/prescriptions/drafts', doctorToken, {}
    );
    assert.equal(result.status, 422);
  });
  it('prevents a patient from accepting a doctor video invitation', async () => {
    const result = await request(
      baseUrl,
      'POST',
      `/api/v1/doctor/consultations/${crypto.randomUUID()}/video-call/accept`,
      patientToken
    );
    assert.equal(result.status, 403);
  });

  it('requires authentication before accepting a doctor video invitation', async () => {
    const result = await request(
      baseUrl,
      'POST',
      `/api/v1/doctor/consultations/${crypto.randomUUID()}/video-call/accept`
    );
    assert.equal(result.status, 401);
  });

  it('prevents a patient from ending a call through the doctor endpoint', async () => {
    const result = await request(
      baseUrl,
      'POST',
      `/api/v1/doctor/consultations/${crypto.randomUUID()}/video-call/end`,
      patientToken
    );
    assert.equal(result.status, 403);
  });

  it('prevents a doctor from ending a call through the patient endpoint', async () => {
    const result = await request(
      baseUrl,
      'POST',
      `/api/v1/patient/video-consultations/${crypto.randomUUID()}/video-call/end`,
      doctorToken
    );
    assert.equal(result.status, 403);
  });

  it('requires authentication before ending a patient video call', async () => {
    const result = await request(
      baseUrl,
      'POST',
      `/api/v1/patient/video-consultations/${crypto.randomUUID()}/video-call/end`
    );
    assert.equal(result.status, 401);
  });

  it('prevents a patient from reading doctor video invitations', async () => {
    const result = await request(
      baseUrl, 'GET', '/api/v1/doctor/video-consultations/invitations', patientToken
    );
    assert.equal(result.status, 403);
  });

});
