import crypto from 'crypto';
import { AuditAction } from '@prisma/client';
import { prisma, isDatabaseConnected, type DatabaseClient } from '../../database/prisma.js';

export interface AuditEventInput {
  actorId: string;
  action: AuditAction | string;
  resourceType: string;
  resourceId: string;
  ipAddress?: string;
  userAgent?: string;
  details?: Record<string, unknown>;
}
export const AuditEventInput = {};

export interface AuditEventRecord extends AuditEventInput {
  id: string;
  createdAt: string;
}
export const AuditEventRecord = {};

const FORBIDDEN_AUDIT_KEYS = new Set([
  'password',
  'passwordhash',
  'passwordsalt',
  'token',
  'accesstoken',
  'refreshtoken',
  'otp',
  'testotp',
  'pendingstartotp',
  'pendingendotp',
  'startotphash',
  'endotphash',
  'secret',
  'accountnumber',
  'ifsccode',
  'upiid',
  'accountdetailsencrypted',
  'accountdestination',
  'registrationnumber',
  'registrationnumberencrypted',
  'clinicaddress',
  'clinicaddressencrypted',
  'patientaddress',
  'patientaddressencrypted',
  'clinicalnotes',
  'clinicalnotesencrypted',
  'completionotp',
  'completionotpciphertext',
  'completionotphmac',
  'webhooksignature',
]);

function sanitizeAuditDetails(
  details?: Record<string, unknown>
): Record<string, unknown> | undefined {
  if (!details) return undefined;
  const sanitized: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(details)) {
    if (FORBIDDEN_AUDIT_KEYS.has(k.toLowerCase())) {
      continue;
    }
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      sanitized[k] = sanitizeAuditDetails(v as Record<string, unknown>);
    } else {
      sanitized[k] = v;
    }
  }
  return sanitized;
}

class AuditService {
  private readonly events: AuditEventRecord[] = [];

  async record(input: AuditEventInput, tx?: DatabaseClient): Promise<AuditEventRecord> {
    const safeDetails = sanitizeAuditDetails(input.details);
    const dbClient = tx || prisma;

    if (isDatabaseConnected()) {
      const created = await dbClient.auditLog.create({
        data: {
          actorId: input.actorId,
          action: input.action as AuditAction,
          resourceType: input.resourceType,
          resourceId: input.resourceId,
          ipAddress: input.ipAddress ?? null,
          userAgent: input.userAgent ?? null,
          detailsJson: safeDetails ? JSON.stringify(safeDetails) : null,
        },
      });
      const entry: AuditEventRecord = {
        id: created.id,
        actorId: created.actorId,
        action: created.action,
        resourceType: created.resourceType,
        resourceId: created.resourceId,
        ipAddress: created.ipAddress ?? undefined,
        userAgent: created.userAgent ?? undefined,
        details: safeDetails,
        createdAt: created.createdAt.toISOString(),
      };
      if (!tx) {
        this.events.push(entry);
      }
      return entry;
    }

    const fallbackEntry: AuditEventRecord = {
      id: crypto.randomUUID(),
      actorId: input.actorId,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
      details: safeDetails,
      createdAt: new Date().toISOString(),
    };
    this.events.push(fallbackEntry);
    return fallbackEntry;
  }

  getRecordedEvents(): AuditEventRecord[] {
    return [...this.events];
  }

  clearTestStore(): void {
    this.events.length = 0;
  }
}

export const auditService = new AuditService();
