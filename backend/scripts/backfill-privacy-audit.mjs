import crypto from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const resourceMap = new Map([
  ['PrivacyAccountRequest', 'ACCOUNT_LIFECYCLE'],
  ['PrivacyDataRightsRequest', 'DATA_RIGHTS'],
  ['PrivacyGrievanceTicket', 'PRIVACY_GRIEVANCE'],
]);
const apply = process.argv.includes('--apply');
const limitArg = process.argv.find((arg) => arg.startsWith('--limit='));
const limit = limitArg ? Number(limitArg.slice('--limit='.length)) : undefined;
if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 100000)) {
  throw new Error('--limit must be an integer between 1 and 100000');
}
const secret = (process.env.PRIVACY_DATA_ENCRYPTION_KEY || '').trim();
if (Buffer.byteLength(secret, 'utf8') < 32 ||
    /^(replace_with|changeme|placeholder|example)/i.test(secret)) {
  throw new Error('PRIVACY_DATA_ENCRYPTION_KEY must be explicitly configured (>=32 bytes) before running this script.');
}
for (const other of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'MARKETPLACE_FIELD_ENCRYPTION_KEY']) {
  if (secret === (process.env[other] || '').trim()) {
    throw new Error('PRIVACY_DATA_ENCRYPTION_KEY must be independent from JWT and marketplace encryption keys.');
  }
}
function encryptPayload(value) {
  const key = crypto.createHash('sha256')
    .update(`ayuvdwar:privacy-payload:v1:${secret}`, 'utf8').digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return `p1:${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${encrypted.toString('hex')}`;
}
const prisma = new PrismaClient();
let scanned = 0;
let migrated = 0;
let malformed = 0;
try {
  const rows = await prisma.auditLog.findMany({
    where: { resourceType: { in: [...resourceMap.keys()] }, detailsJson: { not: null } },
    orderBy: { createdAt: 'asc' },
    ...(limit ? { take: limit } : {}),
  });
  scanned = rows.length;
  if (!apply) {
    let valid = 0;
    for (const row of rows) {
      try {
        const payload = JSON.parse(row.detailsJson);
        const requestType = resourceMap.get(row.resourceType);
        const id = payload.requestId || payload.grievanceId || row.id;
        if (!requestType || !payload.patientUserId || !payload.referenceId || !id || !payload.status) throw new Error('invalid legacy payload shape');
        valid++;
      } catch { malformed++; }
    }
    process.stdout.write(JSON.stringify({ mode: 'DRY_RUN', scanned, validCandidates: valid, malformed, applyRequired: true }) + '\n');
  } else {
    for (const row of rows) {
      let payload;
      let requestType;
      let id;
      try {
        payload = JSON.parse(row.detailsJson);
        requestType = resourceMap.get(row.resourceType);
        id = payload.requestId || payload.grievanceId || row.id;
        if (!requestType || !payload.patientUserId || !payload.referenceId || !id || !payload.status) throw new Error('invalid legacy payload shape');
      } catch {
        malformed++;
        continue;
      }
      const encrypted = encryptPayload(payload);
      await prisma.$transaction(async (tx) => {
        await tx.privacyRequestRecord.upsert({
          where: { referenceId: payload.referenceId },
          create: {
            id, patientUserId: payload.patientUserId, requestType,
            referenceId: payload.referenceId, status: payload.status,
            payloadEncrypted: encrypted, createdAt: payload.createdAt ? new Date(payload.createdAt) : row.createdAt,
            updatedAt: payload.updatedAt ? new Date(payload.updatedAt) : row.createdAt,
          },
          update: {
            patientUserId: payload.patientUserId, requestType, status: payload.status,
            payloadEncrypted: encrypted,
            updatedAt: payload.updatedAt ? new Date(payload.updatedAt) : row.createdAt,
          },
        });
        await tx.auditLog.update({
          where: { id: row.id },
          data: {
            resourceType: 'PrivacyRequestRecord',
            resourceId: payload.referenceId,
            detailsJson: JSON.stringify({ requestType, status: payload.status, event: 'LEGACY_BACKFILL' }),
          },
        });
      });
      migrated++;
    }
    process.stdout.write(JSON.stringify({ mode: 'APPLY', scanned, migrated, malformed, reviewRequired: malformed > 0 }) + '\n');
    if (malformed > 0) process.exitCode = 2;
  }
} finally {
  await prisma.$disconnect();
}
