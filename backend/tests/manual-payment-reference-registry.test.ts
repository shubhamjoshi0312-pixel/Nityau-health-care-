import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { testPrismaAdapter } from './helpers/in-memory-prisma-adapter.js';

describe('Shared manual payment reference registry adapter', () => {
  beforeEach(() => testPrismaAdapter.reset());

  it('reserves a normalized reference globally across marketplace and consultation workflows', async () => {
    await (testPrismaAdapter as any).manualPaymentReferenceClaim.create({
      data: {
        normalizedReference: 'UTRGLOBAL12345',
        workflow: 'MARKETPLACE_BOOKING',
        status: 'PENDING',
        amountPaise: 12500,
        currency: 'INR',
        submittedByUserId: 'patient-user-1',
        marketplacePaymentLedgerEntryId: 'marketplace-payment-1',
      },
    });

    await assert.rejects(
      (testPrismaAdapter as any).manualPaymentReferenceClaim.create({
        data: {
          normalizedReference: 'UTRGLOBAL12345',
          workflow: 'DOCTOR_CONSULTATION',
          status: 'PENDING',
          amountPaise: 12500,
          currency: 'INR',
          submittedByUserId: 'patient-user-2',
          consultationPaymentId: 'consultation-payment-1',
        },
      }),
      (error: any) => error.code === 'P2002' &&
        error.meta?.target?.includes('normalizedReference')
    );
  });

  it('keeps rejected references reserved instead of releasing them for reuse', async () => {
    await (testPrismaAdapter as any).manualPaymentReferenceClaim.create({
      data: {
        normalizedReference: 'UTRREJECTED123',
        workflow: 'MARKETPLACE_BOOKING',
        status: 'REJECTED',
        amountPaise: 25000,
        currency: 'INR',
        submittedByUserId: 'patient-user-1',
        reviewedByAdminUserId: 'finance-user-1',
        rejectionReason: 'Credit not found',
        submittedAt: new Date(),
        reviewedAt: new Date(),
        marketplacePaymentLedgerEntryId: 'marketplace-payment-2',
      },
    });

    await assert.rejects(
      (testPrismaAdapter as any).manualPaymentReferenceClaim.create({
        data: {
          normalizedReference: 'UTRREJECTED123',
          workflow: 'DOCTOR_CONSULTATION',
          status: 'PENDING',
          amountPaise: 25000,
          currency: 'INR',
          submittedByUserId: 'patient-user-2',
          consultationPaymentId: 'consultation-payment-2',
        },
      }),
      (error: any) => error.code === 'P2002'
    );
  });

  it('rolls back a registry reservation when the surrounding transaction fails', async () => {
    await assert.rejects(
      testPrismaAdapter.$transaction(async (tx: any) => {
        await tx.manualPaymentReferenceClaim.create({
          data: {
            normalizedReference: 'UTRROLLBACK123',
            workflow: 'MARKETPLACE_BOOKING',
            status: 'PENDING',
            amountPaise: 50000,
            currency: 'INR',
            submittedByUserId: 'patient-user-3',
            marketplacePaymentLedgerEntryId: 'marketplace-payment-3',
          },
        });
        throw new Error('simulate payment ledger failure');
      }),
      /simulate payment ledger failure/
    );

    const claim = await (testPrismaAdapter as any).manualPaymentReferenceClaim.findUnique({
      where: { normalizedReference: 'UTRROLLBACK123' },
    });
    assert.equal(claim, null);
  });
});
