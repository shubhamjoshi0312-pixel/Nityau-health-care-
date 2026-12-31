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

import { sanitizeAuditPayload } from '../utils/audit-redaction.util.js';

class AuditService {
  private readonly events: AuditEventRecord[] = [];

  async record(input: AuditEventInput, tx?: DatabaseClient): Promise<AuditEventRecord> {
    const safeDetails = sanitizeAuditPayload(input.details) as Record<string, unknown> | undefined;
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
