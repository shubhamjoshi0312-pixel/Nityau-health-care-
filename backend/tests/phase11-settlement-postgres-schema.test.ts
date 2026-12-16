import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { evaluateDisposablePostgresTestGate } from './helpers/postgres-test-gate.js';

describe('Phase 11 — Partner settlement PostgreSQL schema compatibility', () => {
  const gateDecision = evaluateDisposablePostgresTestGate(process.env);
  // Missing opt-in is an ordinary local-test skip. A rejected configuration is
  // deliberately NOT skipped: the test must fail closed so an unsafe or
  // misconfigured CI database target cannot appear as a green skipped check.
  const skipReason =
    gateDecision.status === 'SKIP' ? gateDecision.reason : false;

  it(
    'allows eligibleForPayoutAt to remain NULL while a verified payment is held in escrow',
    { skip: skipReason },
    async () => {
      assert.equal(gateDecision.status, 'ALLOW');

      const client = new PrismaClient({
        datasources: { db: { url: gateDecision.connectionUrl } },
      });

      try {
        await client.$connect();

        const databaseRows = await client.$queryRaw<Array<{ database_name: string }>>`
          SELECT current_database() AS database_name
        `;
        const expectedDatabase = decodeURIComponent(
          new URL(gateDecision.connectionUrl).pathname.slice(1),
        );
        assert.equal(
          databaseRows[0]?.database_name,
          expectedDatabase,
          'PostgreSQL schema contract test must run only against the explicitly selected disposable database',
        );

        const columnRows = await client.$queryRaw<Array<{ is_nullable: string }>>`
          SELECT is_nullable
          FROM information_schema.columns
          WHERE table_schema = current_schema()
            AND table_name = 'PartnerSettlementLedger'
            AND column_name = 'eligibleForPayoutAt'
        `;

        assert.equal(
          columnRows.length,
          1,
          'PartnerSettlementLedger.eligibleForPayoutAt must exist in the migrated schema',
        );
        assert.equal(
          columnRows[0]?.is_nullable,
          'YES',
          'New settlements are held in escrow before service completion, so payout eligibility must remain unsettable',
        );
      } finally {
        await client.$disconnect();
      }
    },
  );
});
