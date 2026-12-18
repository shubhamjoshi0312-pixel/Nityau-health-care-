import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  decryptPartnerStorageObjectKeyAtRest,
  encryptPartnerStorageObjectKeyAtRest,
} from '../src/modules/medical-records/google-drive-storage.provider.js';
import { test } from 'node:test';
import {
  decryptFieldAes256Gcm,
  encryptFieldAes256Gcm,
  getWebhookSigningSecret,
} from '../src/common/utils/crypto.util.js';

function withEnv(values: Record<string, string | undefined>, run: () => void): void {
  const previous = new Map<string, string | undefined>();
  for (const key of Object.keys(values)) previous.set(key, process.env[key]);
  try {
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    run();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test('new sensitive fields use the dedicated v2 key in staging', () => {
  withEnv({
    NODE_ENV: 'staging',
    JWT_ACCESS_SECRET: 'legacy-jwt-secret-for-v1-compatibility-0123456789',
    MARKETPLACE_FIELD_ENCRYPTION_KEY: 'dedicated-field-encryption-secret-0123456789',
  }, () => {
    const encrypted = encryptFieldAes256Gcm('partner-license-test-value');
    assert.match(encrypted, /^v2:/);
    assert.equal(decryptFieldAes256Gcm(encrypted), 'partner-license-test-value');
  });
});

test('legacy v1 ciphertext remains decryptable with the legacy JWT-derived key', () => {
  withEnv({
    NODE_ENV: 'staging',
    JWT_ACCESS_SECRET: 'legacy-jwt-secret-for-v1-compatibility-0123456789',
    MARKETPLACE_FIELD_ENCRYPTION_KEY: 'dedicated-field-encryption-secret-0123456789',
  }, () => {
    const legacySecret = process.env.JWT_ACCESS_SECRET!;
    const key = crypto.createHash('sha256')
      .update(`nityaayu-aes256gcm-v1:${legacySecret}`, 'utf8')
      .digest();
    const iv = Buffer.from('0102030405060708090a0b0c', 'hex');
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const ciphertext = Buffer.concat([
      cipher.update('legacy-partner-registration-value', 'utf8'),
      cipher.final(),
    ]);
    const envelope = `v1:${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${ciphertext.toString('hex')}`;
    assert.equal(decryptFieldAes256Gcm(envelope), 'legacy-partner-registration-value');
  });
});

test('staging refuses new field encryption without a dedicated key', () => {
  withEnv({
    NODE_ENV: 'staging',
    JWT_ACCESS_SECRET: 'legacy-jwt-secret-for-v1-compatibility-0123456789',
    MARKETPLACE_FIELD_ENCRYPTION_KEY: undefined,
  }, () => {
    assert.throws(
      () => encryptFieldAes256Gcm('must-not-be-written'),
      /MARKETPLACE_FIELD_ENCRYPTION_KEY must be explicitly configured/
    );
  });
});

test('staging requires a provider-specific webhook secret and ignores the generic fallback', () => {
  withEnv({
    NODE_ENV: 'staging',
    JWT_ACCESS_SECRET: 'legacy-jwt-secret-for-v1-compatibility-0123456789',
    MARKETPLACE_WEBHOOK_SECRET: 'generic-secret-that-must-not-be-used',
    MARKETPLACE_WEBHOOK_SECRET_NITYAAYU_PG: undefined,
  }, () => {
    assert.throws(
      () => getWebhookSigningSecret('NITYAAYU_PG'),
      /MARKETPLACE_WEBHOOK_SECRET_NITYAAYU_PG must be explicitly configured/
    );
  });
});

test('staging accepts only an explicitly configured provider-specific webhook secret', () => {
  withEnv({
    NODE_ENV: 'staging',
    JWT_ACCESS_SECRET: 'legacy-jwt-secret-for-v1-compatibility-0123456789',
    MARKETPLACE_WEBHOOK_SECRET_NITYAAYU_PG: 'provider-specific-webhook-secret-0123456789',
  }, () => {
    assert.equal(
      getWebhookSigningSecret('NITYAAYU_PG'),
      'provider-specific-webhook-secret-0123456789'
    );
  });
});

test('invalid AES-256-GCM envelope hex is rejected before decryption', () => {
  withEnv({
    NODE_ENV: 'staging',
    JWT_ACCESS_SECRET: 'legacy-jwt-secret-for-v1-compatibility-0123456789',
    MARKETPLACE_FIELD_ENCRYPTION_KEY: 'dedicated-field-encryption-secret-0123456789',
  }, () => {
    assert.throws(
      () => decryptFieldAes256Gcm('v2:zz:00112233445566778899aabbccddeeff:00'),
      /Invalid AES-256-GCM serialized ciphertext envelope/
    );
  });
});


test('partner Drive object references are encrypted with a purpose-separated key', () => {
  withEnv({
    NODE_ENV: 'staging',
    JWT_ACCESS_SECRET: 'legacy-jwt-secret-for-v1-compatibility-0123456789',
    GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY: 'drive-encryption-master-key-for-staging-0123456789',
  }, () => {
    const encrypted = encryptPartnerStorageObjectKeyAtRest('drive-file-id-secret');
    assert.match(encrypted, /^pck1:/);
    assert.equal(encrypted.includes('drive-file-id-secret'), false);
    assert.equal(decryptPartnerStorageObjectKeyAtRest(encrypted), 'drive-file-id-secret');
    assert.throws(() => decryptPartnerStorageObjectKeyAtRest(encrypted.slice(0, -1) + '0'));
  });
});

test('partner Drive references use a distinct envelope from OAuth token ciphertext', () => {
  withEnv({
    NODE_ENV: 'staging',
    JWT_ACCESS_SECRET: 'legacy-jwt-secret-for-v1-compatibility-0123456789',
    GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY: 'drive-encryption-master-key-for-staging-0123456789',
  }, () => {
    const encrypted = encryptPartnerStorageObjectKeyAtRest('drive-file-id-secret');
    assert.throws(() => decryptOAuthTokenAtRest(encrypted), /Malformed encrypted OAuth token payload/);
  });
});
