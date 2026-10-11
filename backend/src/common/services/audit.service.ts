import { isDatabaseConnected, prisma } from '../../database/prisma.js';
import { logger } from '../utils/logger.util.js';
import { AuditAction } from '@prisma/client';

export interface AuditLogParams {
  actorId?: string;
  action: AuditAction;
  resourceType: string;
  resourceId?: string;
  ipAddress?: string;
  userAgent?: string;
  details?: Record<string, unknown>;
}

export class AuditService {
  /**
   * Persists an audit log event into the database when connected.
   * If database is offline, logs as structured security event without crashing request.
   */
  async record(params: AuditLogParams): Promise<void> {
    const { actorId, action, resourceType, resourceId, ipAddress, userAgent, details } = params;

    if (isDatabaseConnected()) {
      try {
        await prisma.auditLog.create({
          data: {
            actorId: actorId ?? null,
            action,
            resourceType,
            resourceId: resourceId ?? null,
            ipAddress: ipAddress ?? null,
            userAgent: userAgent ?? null,
            detailsJson: details ? JSON.stringify(details) : null,
          },
        });
        return;
      } catch (err) {
        logger.error('Failed to write audit log to database', err, { action, resourceType });
      }
    }

    // Structured logging fallback for audit observability
    logger.info(`[AUDIT EVENT: ${action}]`, {
      actorId,
      action,
      resourceType,
      resourceId,
      details,
    });
  }
}

export const auditService = new AuditService();
