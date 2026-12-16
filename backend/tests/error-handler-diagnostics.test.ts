import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';
import { errorHandler } from '../src/common/middleware/error-handler.middleware.js';
import { requestIdMiddleware } from '../src/common/middleware/request-id.middleware.js';

test('P2011 diagnostics expose only allowlisted Prisma model and constraint names', async () => {
  const previousNodeEnv = process.env.NODE_ENV;
  const originalConsoleError = console.error;
  const captured: string[] = [];

  process.env.NODE_ENV = 'development';
  console.error = (...args: unknown[]) => captured.push(args.map(String).join(' '));

  try {
    const app = express();
    app.use(requestIdMiddleware);
    app.get('/diagnostic-test', (_req, _res, next) => {
      next({
        name: 'PrismaClientKnownRequestError',
        code: 'P2011',
        message: 'Null constraint violation',
        meta: {
          modelName: 'PaymentLedgerEntry',
          constraint: 'PaymentLedgerEntry_verifiedByAdminUserId_fkey',
          sensitiveRowValue: 'must-not-be-logged',
        },
      });
    });
    app.use(errorHandler);

    const response = await request(app).get('/diagnostic-test');

    assert.equal(response.status, 500);
    assert.equal(response.body.success, false);
    assert.equal(captured.length, 1);
    assert.match(captured[0], /"errorCode":"P2011"/);
    assert.match(captured[0], /"prismaModelName":"PaymentLedgerEntry"/);
    assert.match(captured[0], /"prismaConstraint":"PaymentLedgerEntry_verifiedByAdminUserId_fkey"/);
    assert.doesNotMatch(captured[0], /must-not-be-logged|sensitiveRowValue/);
    assert.doesNotMatch(JSON.stringify(response.body), /PaymentLedgerEntry|must-not-be-logged/);
  } finally {
    console.error = originalConsoleError;
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
  }
});
