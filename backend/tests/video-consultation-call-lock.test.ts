import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { InMemoryPrismaAdapter } from './helpers/in-memory-prisma-adapter.js';

describe('Video consultation doctor call lock', () => {
  it('allows one active call per doctor and rejects a second patient call', async () => {
    const db = new InMemoryPrismaAdapter();

    await db.videoConsultationCallLock.create({
      data: { doctorUserId: 'doctor-1', encounterId: 'encounter-1' },
    });

    await assert.rejects(
      db.videoConsultationCallLock.create({
        data: { doctorUserId: 'doctor-1', encounterId: 'encounter-2' },
      }),
      (error: any) => error?.code === 'P2002' &&
        Array.isArray(error?.meta?.target) &&
        error.meta.target.includes('doctorUserId')
    );
  });

  it('prevents the same consultation from being accepted twice by different doctors', async () => {
    const db = new InMemoryPrismaAdapter();

    await db.videoConsultationCallLock.create({
      data: { doctorUserId: 'doctor-1', encounterId: 'encounter-1' },
    });

    await assert.rejects(
      db.videoConsultationCallLock.create({
        data: { doctorUserId: 'doctor-2', encounterId: 'encounter-1' },
      }),
      (error: any) => error?.code === 'P2002' &&
        Array.isArray(error?.meta?.target) &&
        error.meta.target.includes('encounterId')
    );
  });
});
