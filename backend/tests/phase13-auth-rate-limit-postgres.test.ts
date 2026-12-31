import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { AuthRateLimiter } from '../src/common/middleware/rate-limit.middleware.js';
import type { DatabaseClient } from '../src/database/prisma.js';
import { evaluateDisposablePostgresTestGate } from './helpers/postgres-test-gate.js';

describe('AUTH-RATE-01 — shared authentication limiter on disposable PostgreSQL', () => {
  const gateDecision = evaluateDisposablePostgresTestGate(process.env);
  const skipReason = gateDecision.status === 'SKIP' ? gateDecision.reason : false;
  const firstClient = gateDecision.status === 'ALLOW'
    ? new PrismaClient({ datasources: { db: { url: gateDecision.connectionUrl } } })
    : null;
  const secondClient = gateDecision.status === 'ALLOW'
    ? new PrismaClient({ datasources: { db: { url: gateDecision.connectionUrl } } })
    : null;

  after(async () => {
    await Promise.all([
      firstClient?.$disconnect(),
      secondClient?.$disconnect(),
    ]);
  });

  const invoke = async (
    limiter: AuthRateLimiter,
    input: { ip: string; path: string; mobile: string }
  ) => {
    const headers: Record<string, string> = {};
    let error: unknown;
    await limiter.middleware(
      {
        ip: input.ip,
        baseUrl: '/api/v1/auth',
        path: input.path,
        body: { mobile: input.mobile },
        socket: { remoteAddress: input.ip },
      } as any,
      { setHeader: (name: string, value: string) => { headers[name] = value; } } as any,
      (nextError?: unknown) => { error = nextError; }
    );
    return { headers, error };
  };

  it(
    'serializes concurrent attempts across two independent PostgreSQL clients and preserves the limit after creating a new limiter instance',
    { skip: skipReason },
    async () => {
      assert.equal(gateDecision.status, 'ALLOW');
      assert.ok(firstClient && secondClient);
      await Promise.all([firstClient.$connect(), secondClient.$connect()]);

      const databaseNames = await Promise.all([
        firstClient.$queryRaw<Array<{ database_name: string }>>`SELECT current_database() AS database_name`,
        secondClient.$queryRaw<Array<{ database_name: string }>>`SELECT current_database() AS database_name`,
      ]);
      const expectedDatabase = decodeURIComponent(
        new URL(gateDecision.connectionUrl).pathname.slice(1)
      );
      assert.equal(databaseNames[0][0]?.database_name, expectedDatabase);
      assert.equal(databaseNames[1][0]?.database_name, expectedDatabase);

      const input = {
        ip: '198.51.100.77',
        path: `/__auth_rate_limit_${randomUUID()}`,
        mobile: `9${Date.now().toString().slice(-9)}`,
      };
      const limiterA = new AuthRateLimiter(firstClient as unknown as DatabaseClient);
      const limiterB = new AuthRateLimiter(secondClient as unknown as DatabaseClient);
      limiterA.configureForTests({ windowMs: 60_000, maxAttempts: 1 });
      limiterB.configureForTests({ windowMs: 60_000, maxAttempts: 1 });

      const concurrent = await Promise.all([
        invoke(limiterA, input),
        invoke(limiterB, input),
      ]);
      assert.equal(
        concurrent.filter((result) => !result.error).length,
        1,
        'only one concurrent request may consume the final attempt'
      );
      const rejected = concurrent.find((result) => Boolean(result.error));
      assert.ok(rejected?.error);
      assert.equal((rejected.error as { code?: string }).code, 'RATE_LIMIT_EXCEEDED');

      const restartedLimiter = new AuthRateLimiter(secondClient as unknown as DatabaseClient);
      restartedLimiter.configureForTests({ windowMs: 60_000, maxAttempts: 1 });
      const afterRestart = await invoke(restartedLimiter, input);
      assert.equal(
        (afterRestart.error as { code?: string } | undefined)?.code,
        'RATE_LIMIT_EXCEEDED',
        'a fresh limiter instance must observe the persisted PostgreSQL attempts'
      );

      const otherMobile = await invoke(restartedLimiter, {
        ...input,
        mobile: `8${Date.now().toString().slice(-9)}`,
      });
      assert.equal(otherMobile.error, undefined, 'a different mobile key remains distinct under the IP aggregate allowance');
    }
  );

  it(
    'expires attempts at the rolling-window boundary',
    { skip: skipReason },
    async () => {
      assert.equal(gateDecision.status, 'ALLOW');
      assert.ok(firstClient);
      await firstClient.$connect();

      const limiter = new AuthRateLimiter(firstClient as unknown as DatabaseClient);
      limiter.configureForTests({ windowMs: 100, maxAttempts: 1 });
      const input = {
        ip: '198.51.100.78',
        path: `/__auth_rate_limit_expiry_${randomUUID()}`,
        mobile: `7${Date.now().toString().slice(-9)}`,
      };

      assert.equal((await invoke(limiter, input)).error, undefined);
      assert.equal(
        ((await invoke(limiter, input)).error as { code?: string } | undefined)?.code,
        'RATE_LIMIT_EXCEEDED'
      );
      await new Promise((resolve) => setTimeout(resolve, 130));
      assert.equal((await invoke(limiter, input)).error, undefined);
    }
  );
});
