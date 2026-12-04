import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  decryptFieldAes256Gcm,
  encryptFieldAes256Gcm,
} from '../src/common/utils/crypto.util.js';

describe('Sensitive field encryption key isolation', () => {
  const originalEnv = {
    NODE_ENV: process.env.NODE_ENV,
    JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET,
    MARKETPLACE_FIELD_ENCRYPTION_KEY: process.env.MARKETPLACE_FIELD_ENCRYPTION_KEY,
  };

  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    process.env.JWT_ACCESS_SECRET = 'test-jwt-secret-that-is-only-for-unit-tests';
    delete process.env.MARKETPLACE_FIELD_ENCRYPTION_KEY;
  });

  afterEach(() => {
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('encrypts and decrypts sensitive fields with authenticated AES-256-GCM envelopes', () => {
    const plaintext = 'Patient visit address and private clinical note';
    const ciphertext = encryptFieldAes256Gcm(plaintext);
    assert.match(ciphertext, /^v1:[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]*$/);
    assert.notEqual(ciphertext, plaintext);
    assert.equal(decryptFieldAes256Gcm(ciphertext), plaintext);
  });

  it('uses a fresh random IV for each encryption of the same plaintext', () => {
    const first = encryptFieldAes256Gcm('same sensitive value');
    const second = encryptFieldAes256Gcm('same sensitive value');
    assert.notEqual(first, second);
    assert.equal(decryptFieldAes256Gcm(first), 'same sensitive value');
    assert.equal(decryptFieldAes256Gcm(second), 'same sensitive value');
  });

  it('rejects modified ciphertext or authentication tags', () => {
    const ciphertext = encryptFieldAes256Gcm('tamper-evident patient data');
    const parts = ciphertext.split(':');
    parts[2] = parts[2].startsWith('0') ? '1' + parts[2].slice(1) : '0' + parts[2].slice(1);
    assert.throws(() => decryptFieldAes256Gcm(parts.join(':')));
  });

  it('requires a dedicated field-encryption key in production instead of falling back to JWT secret', () => {
    process.env.NODE_ENV = 'production';
    process.env.JWT_ACCESS_SECRET = 'valid-production-jwt-signing-secret-at-least-32-bytes';
    delete process.env.MARKETPLACE_FIELD_ENCRYPTION_KEY;
    assert.throws(
      () => encryptFieldAes256Gcm('sensitive patient data'),
      /MARKETPLACE_FIELD_ENCRYPTION_KEY must be explicitly configured/
    );
  });

  it('rejects a long placeholder value as a production encryption key', () => {
    process.env.NODE_ENV = 'production';
    process.env.JWT_ACCESS_SECRET = 'valid-production-jwt-signing-secret-at-least-32-bytes';
    process.env.MARKETPLACE_FIELD_ENCRYPTION_KEY = 'replace_with_a_separate_32_byte_minimum_random_secret';
    assert.throws(
      () => encryptFieldAes256Gcm('sensitive patient data'),
      /MARKETPLACE_FIELD_ENCRYPTION_KEY must be explicitly configured/
    );
  });

  it('keeps field encryption independent from JWT secret rotation', () => {
    process.env.NODE_ENV = 'production';
    process.env.JWT_ACCESS_SECRET = 'production-jwt-secret-version-one-at-least-32-bytes';
    process.env.MARKETPLACE_FIELD_ENCRYPTION_KEY = 'dedicated-field-encryption-key-at-least-32-bytes!';
    const ciphertext = encryptFieldAes256Gcm('patient address');

    process.env.JWT_ACCESS_SECRET = 'production-jwt-secret-version-two-at-least-32-bytes';
    assert.equal(decryptFieldAes256Gcm(ciphertext), 'patient address');

    process.env.MARKETPLACE_FIELD_ENCRYPTION_KEY = 'different-dedicated-encryption-key-at-least-32-bytes';
    assert.throws(() => decryptFieldAes256Gcm(ciphertext));
  });
});
