import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyRefreshResponse } from './refresh-result.js';

test('refresh 401 is a definitive invalid credential', () => {
  assert.deepEqual(classifyRefreshResponse(401, null), { status: 'invalid' });
});

test('refresh 403 is a security rejection, not an invalid credential', () => {
  assert.deepEqual(classifyRefreshResponse(403, null), { status: 'rejected' });
});

test('refresh 5xx is transient and must preserve the current session', () => {
  assert.deepEqual(classifyRefreshResponse(503, null), { status: 'transient' });
});

test('refresh network status 0 is transient', () => {
  assert.deepEqual(classifyRefreshResponse(0, null), { status: 'transient' });
});

test('successful refresh returns only the access token for in-memory use', () => {
  assert.deepEqual(
    classifyRefreshResponse(200, {
      success: true,
      data: { accessToken: 'new-access-token' },
    }),
    { status: 'refreshed', accessToken: 'new-access-token' }
  );
});

test('malformed success response is transient, not logout', () => {
  assert.deepEqual(
    classifyRefreshResponse(200, { success: true, data: {} }),
    { status: 'transient' }
  );
});

test('unsuccessful API envelope is transient, not logout', () => {
  assert.deepEqual(
    classifyRefreshResponse(200, {
      success: false,
      data: { accessToken: 'should-not-be-used' },
    }),
    { status: 'transient' }
  );
});
