import test from 'node:test';
import assert from 'node:assert/strict';
import { createSingleFlight } from './refresh-single-flight.js';

function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

test('concurrent refresh callers share one in-flight operation', async () => {
  const gate = deferred();
  let calls = 0;
  const refresh = createSingleFlight(async () => {
    calls += 1;
    return gate.promise;
  });

  const first = refresh();
  const second = refresh();
  await Promise.resolve();
  assert.equal(calls, 1);

  gate.resolve({ status: 'refreshed' });
  const [firstResult, secondResult] = await Promise.all([first, second]);
  assert.deepEqual(firstResult, { status: 'refreshed' });
  assert.deepEqual(secondResult, { status: 'refreshed' });
  assert.equal(calls, 1);
});

test('a later refresh can run after the previous operation settles', async () => {
  let calls = 0;
  const refresh = createSingleFlight(async () => {
    calls += 1;
    return calls;
  });

  assert.equal(await refresh(), 1);
  assert.equal(await refresh(), 2);
  assert.equal(calls, 2);
});

test('a failed refresh is shared and the coordinator resets for a later retry', async () => {
  let calls = 0;
  const refresh = createSingleFlight(async () => {
    calls += 1;
    if (calls === 1) throw new Error('temporary network failure');
    return 'recovered';
  });

  const concurrent = [refresh(), refresh()];
  const results = await Promise.allSettled(concurrent);
  assert.equal(results.filter((item) => item.status === 'rejected').length, 2);
  assert.equal(calls, 1);
  assert.equal(await refresh(), 'recovered');
  assert.equal(calls, 2);
});
