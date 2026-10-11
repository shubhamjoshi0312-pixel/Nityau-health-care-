import { test, describe } from 'node:test';
import assert from 'node:assert';
import request from 'supertest';
import { createApp } from '../src/app.js';

describe('System Health & Info Endpoints', () => {
  const app = createApp();

  test('GET /health returns 200 with service status and environment', async () => {
    const res = await request(app).get('/health');

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.success, true);
    assert.strictEqual(res.body.data.status, 'ok');
    assert.strictEqual(res.body.data.service, 'nityaayu-backend');
    assert.ok(typeof res.body.data.timestamp === 'string');
    assert.ok(typeof res.body.data.uptimeSeconds === 'number');
    assert.ok(res.body.data.database !== undefined);
  });

  test('GET /api/v1 returns 200 with platform API metadata', async () => {
    const res = await request(app).get('/api/v1');

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.success, true);
    assert.strictEqual(res.body.data.brand, 'NityaAyu (नित्यायु)');
    assert.strictEqual(res.body.data.apiVersion, 'v1');
    assert.strictEqual(res.body.data.status, 'online');
    assert.ok(res.body.data.modules.auth.includes('IMPLEMENTED'));
  });

  test('GET /non-existent-route returns structured 404 error without stack trace', async () => {
    const res = await request(app).get('/non-existent-route');

    assert.strictEqual(res.status, 404);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'RESOURCE_NOT_FOUND');
    assert.ok(typeof res.body.error.message === 'string');
    assert.ok(res.headers['x-request-id'] !== undefined);
    // Stack trace must NEVER be leaked to clients
    assert.strictEqual(res.body.error.stack, undefined);
  });
});
