import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';

describe('AYUVDWAR Gemini assistant API', () => {
  it('keeps Gemini credentials server-side and defaults to the configured stable model', () => {
    const originalKey = process.env.GEMINI_API_KEY;
    const originalModel = process.env.GEMINI_MODEL;
    try {
      process.env.GEMINI_API_KEY = 'test-only-gemini-secret';
      delete process.env.GEMINI_MODEL;
      assert.equal(env.GEMINI_API_KEY, 'test-only-gemini-secret');
      assert.equal(env.GEMINI_MODEL, 'gemini-3.8-flash');
      process.env.GEMINI_MODEL = 'custom-model-id';
      assert.equal(env.GEMINI_MODEL, 'custom-model-id');
    } finally {
      if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = originalKey;
      if (originalModel === undefined) delete process.env.GEMINI_MODEL;
      else process.env.GEMINI_MODEL = originalModel;
    }
  });

  it('rejects unauthenticated requests before any Gemini provider call', async () => {
    const response = await request(createApp())
      .post('/api/v1/ai/chat')
      .send({ message: 'Namaste', externalAiConsent: true });
    assert.equal(response.status, 401);
    assert.equal(response.body.success, false);
  });
});
