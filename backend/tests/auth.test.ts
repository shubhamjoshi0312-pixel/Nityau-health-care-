import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { cryptoUtil } from '../src/common/utils/crypto.util.js';

describe('Auth Module - OTP & Verification', () => {
  const app = createApp();

  beforeEach(() => {
    AuthService.clearStores();
  });

  test('POST /api/v1/auth/request-otp rejects invalid mobile number format', async () => {
    const res = await request(app)
      .post('/api/v1/auth/request-otp')
      .send({ mobile: '12345' });

    assert.strictEqual(res.status, 422);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'VALIDATION_ERROR');
    assert.ok(Array.isArray(res.body.error.details));
  });

  test('POST /api/v1/auth/request-otp rejects mobile with non-Indian starting digit', async () => {
    const res = await request(app)
      .post('/api/v1/auth/request-otp')
      .send({ mobile: '1234567890' }); // Starts with 1 (invalid for Indian mobile)

    assert.strictEqual(res.status, 422);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'VALIDATION_ERROR');
  });

  test('POST /api/v1/auth/request-otp succeeds with valid 10-digit mobile', async () => {
    const res = await request(app)
      .post('/api/v1/auth/request-otp')
      .send({ mobile: '9876543210' });

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.success, true);
    assert.ok(res.body.data.message.includes('OTP has been dispatched'));
    assert.strictEqual(res.body.data.expiresInSeconds, 300);
  });

  test('POST /api/v1/auth/request-otp rejects rapid requests during cooldown period', async () => {
    // First request
    await request(app)
      .post('/api/v1/auth/request-otp')
      .send({ mobile: '9811122233' });

    // Immediate second request
    const res = await request(app)
      .post('/api/v1/auth/request-otp')
      .send({ mobile: '9811122233' });

    assert.strictEqual(res.status, 400);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'OTP_COOLDOWN_ACTIVE');
  });

  test('POST /api/v1/auth/verify-otp handles expired OTP correctly', async () => {
    const testMobile = '9844455566';
    const expiredTimestamp = Date.now() - 1000; // 1 second in the past
    const salt = cryptoUtil.generateSalt(16);

    AuthService.setMockOtpRecord(testMobile, {
      mobile: testMobile,
      salt,
      hashedOtp: cryptoUtil.hashOtp(testMobile, '123456', salt),
      expiresAt: expiredTimestamp,
      attemptsRemaining: 3,
      lastRequestedAt: Date.now() - 301000,
    });

    const res = await request(app)
      .post('/api/v1/auth/verify-otp')
      .send({ mobile: testMobile, otp: '123456' });

    assert.strictEqual(res.status, 400);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'OTP_EXPIRED');
  });

  test('POST /api/v1/auth/verify-otp enforces max attempts limit', async () => {
    const testMobile = '9855566677';
    const salt = cryptoUtil.generateSalt(16);
    const hashed = cryptoUtil.hashOtp(testMobile, '654321', salt);

    AuthService.setMockOtpRecord(testMobile, {
      mobile: testMobile,
      salt,
      hashedOtp: hashed,
      expiresAt: Date.now() + 300000,
      attemptsRemaining: 1, // Only 1 attempt remaining
      lastRequestedAt: Date.now(),
    });

    // Provide incorrect OTP
    const res = await request(app)
      .post('/api/v1/auth/verify-otp')
      .send({ mobile: testMobile, otp: '000000' });

    assert.strictEqual(res.status, 400);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'OTP_MAX_ATTEMPTS_EXCEEDED');
  });

  test('POST /api/v1/auth/verify-otp succeeds with correct OTP and generates tokens', async () => {
    const testMobile = '9877788899';
    const otpValue = '882211';
    const salt = cryptoUtil.generateSalt(16);
    const hashed = cryptoUtil.hashOtp(testMobile, otpValue, salt);

    AuthService.setMockOtpRecord(testMobile, {
      mobile: testMobile,
      salt,
      hashedOtp: hashed,
      expiresAt: Date.now() + 300000,
      attemptsRemaining: 3,
      lastRequestedAt: Date.now(),
    });

    const res = await request(app)
      .post('/api/v1/auth/verify-otp')
      .send({ mobile: testMobile, otp: otpValue });

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.success, true);
    assert.strictEqual(res.body.data.user.mobile, testMobile);
    assert.ok(typeof res.body.data.tokens.accessToken === 'string');
    assert.ok(typeof res.body.data.tokens.refreshToken === 'string');
    assert.strictEqual(res.body.data.tokens.tokenType, 'Bearer');

    // Verify token can be parsed and verified
    const decoded = cryptoUtil.verifyAccessToken(res.body.data.tokens.accessToken);
    assert.strictEqual(decoded.mobile, testMobile);

    // CRITICAL SINGLE-USE TEST: Verifying again with same OTP must fail because it was consumed
    const reuseRes = await request(app)
      .post('/api/v1/auth/verify-otp')
      .send({ mobile: testMobile, otp: otpValue });

    assert.strictEqual(reuseRes.status, 400);
    assert.strictEqual(reuseRes.body.success, false);
    assert.strictEqual(reuseRes.body.error.code, 'INVALID_OTP');
  });
});
