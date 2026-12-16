import test from 'node:test';
import assert from 'node:assert/strict';
import { retryOnceAfterRefresh } from './refresh-retry.js';

test('successful refresh retries the original request exactly once', async () => {
  let refreshCalls = 0;
  let retryCalls = 0;
  const outcome = await retryOnceAfterRefresh(
    { status: 401, attempt: 0 },
    (response) => response.status === 401,
    false,
    async () => {
      refreshCalls += 1;
      return { status: 'refreshed' };
    },
    async () => {
      retryCalls += 1;
      return { status: 200, attempt: 1 };
    }
  );

  assert.deepEqual(outcome.response, { status: 200, attempt: 1 });
  assert.equal(outcome.refreshResult.status, 'refreshed');
  assert.equal(refreshCalls, 1);
  assert.equal(retryCalls, 1);
});

test('a second 401 after the one retry is returned without another refresh', async () => {
  let refreshCalls = 0;
  let retryCalls = 0;
  const outcome = await retryOnceAfterRefresh(
    { status: 401, attempt: 0 },
    (response) => response.status === 401,
    false,
    async () => {
      refreshCalls += 1;
      return { status: 'refreshed' };
    },
    async () => {
      retryCalls += 1;
      return { status: 401, attempt: 1 };
    }
  );

  assert.deepEqual(outcome.response, { status: 401, attempt: 1 });
  assert.equal(refreshCalls, 1);
  assert.equal(retryCalls, 1);
});

test('refresh-excluded auth endpoints are never refreshed or retried', async () => {
  let refreshCalls = 0;
  let retryCalls = 0;
  const original = { status: 401 };
  const outcome = await retryOnceAfterRefresh(
    original,
    (response) => response.status === 401,
    true,
    async () => {
      refreshCalls += 1;
      return { status: 'refreshed' };
    },
    async () => {
      retryCalls += 1;
      return { status: 200 };
    }
  );

  assert.equal(outcome.response, original);
  assert.equal(outcome.refreshResult, null);
  assert.equal(refreshCalls, 0);
  assert.equal(retryCalls, 0);
});

test('invalid refresh credential returns original 401 without retry', async () => {
  let retryCalls = 0;
  const outcome = await retryOnceAfterRefresh(
    { status: 401 },
    (response) => response.status === 401,
    false,
    async () => ({ status: 'invalid' }),
    async () => {
      retryCalls += 1;
      return { status: 200 };
    }
  );

  assert.equal(outcome.response.status, 401);
  assert.equal(outcome.refreshResult.status, 'invalid');
  assert.equal(retryCalls, 0);
});

import { isRefreshExcludedPath } from './refresh-retry.js';

test('all credential lifecycle endpoints are excluded from automatic refresh', () => {
  for (const path of [
    '/auth/login',
    '/auth/register',
    '/auth/logout',
    '/auth/logout/refresh-session',
    '/auth/refresh',
    '/auth/change-password',
  ]) {
    assert.equal(isRefreshExcludedPath(path), true, path);
  }
});

test('ordinary authenticated endpoints remain eligible for refresh', () => {
  assert.equal(isRefreshExcludedPath('/auth/me'), false);
  assert.equal(isRefreshExcludedPath('/patient/profile'), false);
});
