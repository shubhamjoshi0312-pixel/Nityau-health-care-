import crypto from 'crypto';
import { z } from 'zod';
import { AuditAction, CareTaskStatus, ShiftAttendanceStatus } from '@prisma/client';
import { prisma, type HomeCareCareTaskEntity } from '../../database/prisma.js';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { auditService } from '../../common/services/audit.service.js';
import { parseBoundedPagination } from '../../common/types/common.types.js';

export interface CareTaskRecord {
  id: string;
  assignmentId: string;
  title: string;
  category: string;
  description: string | null;
  status: CareTaskStatus;
  completionNotes: string | null;
  skippedReason: string | null;
  completedByUserId: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}
export const CareTaskRecord = {};

export interface ShiftHandoverRecord {
  id: string;
  assignmentId: string;
  outgoingShift: string;
  incomingShift: string;
  handoverNotes: string;
  recordedByUserId: string;
  attendanceStatus: ShiftAttendanceStatus;
  recordedAt: string;
}
export const ShiftHandoverRecord = {};

const SHIFT_HANDOVER_CATEGORY = 'SHIFT_HANDOVER';

const createTaskZodSchema = z
  .object({
    title: z.string().trim().min(1, 'Task title is required').max(200),
    category: z.string().trim().min(1, 'Task category is required').max(100),
    description: z.string().trim().max(500).nullable().optional(),
    notes: z.string().trim().max(500).nullable().optional(),
  })
  .strict();

const createHandoverZodSchema = z
  .object({
    outgoingShift: z.string().trim().min(1, 'outgoingShift is required').max(60),
    incomingShift: z.string().trim().min(1, 'incomingShift is required').max(60),
    handoverNotes: z.string().trim().min(3, 'handoverNotes must be at least 3 characters').max(500),
  })
  .strict();

const updateTaskStatusZodSchema = z
  .object({
    status: z.nativeEnum(CareTaskStatus),
    completionNotes: z.string().trim().max(500).nullable().optional(),
    skippedReason: z.string().trim().max(500).nullable().optional(),
  })
  .strict();

export class HomeCareCareTaskService {
  static clearTestStore(): void {
    // Persistent storage is managed via prisma / injected test adapter
  }

  static mapEntityToRecord(entity: HomeCareCareTaskEntity): CareTaskRecord {
    return {
      id: entity.id,
      assignmentId: entity.assignmentId,
      title: entity.title,
      category: entity.category,
      description: entity.description,
      status: entity.status,
      completionNotes: entity.completionNotes,
      skippedReason: entity.skippedReason,
      completedByUserId: entity.completedByUserId,
      startedAt: entity.startedAt ? entity.startedAt.toISOString() : null,
      completedAt: entity.completedAt ? entity.completedAt.toISOString() : null,
      createdAt: entity.createdAt.toISOString(),
      updatedAt: entity.updatedAt.toISOString(),
    };
  }

  /**
   * Verifies that the assignment exists, belongs to the authenticated staff member,
   * and currently has an active shift attendance (status === 'IN_PROGRESS').
   */
  private async assertActiveShiftAndOwnership(
    staffUserId: string,
    assignmentId: string
  ): Promise<void> {
    const assignment = await prisma.homeCareAssignment.findUnique({
      where: { id: assignmentId },
    });
    if (!assignment) {
      throw AppError.notFound('Assignment not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }
    if (assignment.staffUserId !== staffUserId) {
      await auditService.record({
        actorId: staffUserId,
        action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
        resourceType: 'HomeCareAssignment',
        resourceId: assignmentId,
        details: { reason: 'CROSS_STAFF_CARE_TASK_ACCESS_BLOCKED' },
      });
      throw AppError.forbidden(
        'Access forbidden: staff member does not own this assignment',
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }

    const attendance = await prisma.homeCareAttendance.findUnique({
      where: { assignmentId },
    });
    if (!attendance || attendance.status !== ShiftAttendanceStatus.IN_PROGRESS) {
      throw AppError.badRequest(
        'Active shift attendance (IN_PROGRESS) is required: care task operation requires an active shift attendance',
        ErrorCodes.BAD_REQUEST
      );
    }
  }

  async listTasks(
    staffUserId: string,
    assignmentId: string,
    query: Record<string, unknown> = {}
  ): Promise<CareTaskRecord[]> {
    const assignment = await prisma.homeCareAssignment.findUnique({
      where: { id: assignmentId },
    });
    if (!assignment) {
      throw AppError.notFound('Assignment not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }
    if (assignment.staffUserId !== staffUserId) {
      await auditService.record({
        actorId: staffUserId,
        action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
        resourceType: 'HomeCareAssignment',
        resourceId: assignmentId,
        details: { reason: 'CROSS_STAFF_CARE_TASK_LIST_BLOCKED' },
      });
      throw AppError.forbidden(
        'Access forbidden: staff member does not own this assignment',
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }

    const { limit, offset } = parseBoundedPagination(query, 20, 50);
    const entities = await prisma.homeCareCareTask.findMany({
      where: { assignmentId },
      orderBy: { createdAt: 'asc' },
      take: limit,
      skip: offset,
    });
    return entities
      .filter((e) => e.category !== SHIFT_HANDOVER_CATEGORY)
      .map((e) => HomeCareCareTaskService.mapEntityToRecord(e));
  }

  async initializeDefaultTasks(
    staffUserId: string,
    assignmentId: string
  ): Promise<CareTaskRecord[]> {
    await this.assertActiveShiftAndOwnership(staffUserId, assignmentId);

    const defaults = [
      { title: 'Baseline Vital Signs Assessment', category: 'VITAL_SIGNS' },
      { title: 'Scheduled Medication Administration Check', category: 'MEDICATION' },
    ];

    const created: CareTaskRecord[] = [];
    for (const item of defaults) {
      const task = await this.createTask(staffUserId, assignmentId, item);
      created.push(task);
    }
    return created;
  }

  async createTask(
    staffUserId: string,
    assignmentId: string,
    rawBody: unknown
  ): Promise<CareTaskRecord> {
    const parsed = createTaskZodSchema.safeParse(rawBody);
    if (!parsed.success) {
      const msg = parsed.error.issues.map((i) => i.message).join('; ');
      throw AppError.validation(msg || 'Invalid care task payload', parsed.error.issues);
    }
    const body = parsed.data;

    await this.assertActiveShiftAndOwnership(staffUserId, assignmentId);

    const created = await prisma.$transaction(async (tx) => {
      const record = await tx.homeCareCareTask.create({
        data: {
          id: crypto.randomUUID(),
          assignmentId,
          title: body.title,
          category: body.category,
          description: body.description ?? null,
          status: CareTaskStatus.PENDING,
          completionNotes: null,
          skippedReason: null,
          completedByUserId: null,
          startedAt: null,
          completedAt: null,
        },
      });

      await auditService.record(
        {
          actorId: staffUserId,
          action: AuditAction.HOMECARE_TASK_CREATED,
          resourceType: 'HomeCareTask',
          resourceId: record.id,
          details: { assignmentId, title: record.title, category: record.category },
        },
        tx
      );

      return record;
    });

    return HomeCareCareTaskService.mapEntityToRecord(created);
  }

  async updateTaskStatus(
    staffUserId: string,
    assignmentId: string,
    taskId: string,
    rawBody: unknown
  ): Promise<CareTaskRecord> {
    const parsed = updateTaskStatusZodSchema.safeParse(rawBody);
    if (!parsed.success) {
      const msg = parsed.error.issues.map((i) => i.message).join('; ');
      throw AppError.validation(msg || 'Invalid status update payload', parsed.error.issues);
    }
    const body = parsed.data;
    const targetStatus = body.status;

    await this.assertActiveShiftAndOwnership(staffUserId, assignmentId);

    const task = await prisma.homeCareCareTask.findUnique({
      where: { id: taskId },
    });
    if (!task || task.assignmentId !== assignmentId) {
      throw AppError.notFound('Care task not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }

    // State-machine hardening: once SKIPPED or COMPLETED, disallow invalid regressions
    if (
      task.status === CareTaskStatus.SKIPPED &&
      (targetStatus === CareTaskStatus.COMPLETED || targetStatus === CareTaskStatus.IN_PROGRESS)
    ) {
      throw AppError.conflict(
        `Invalid state transition from ${task.status} to ${targetStatus}`,
        ErrorCodes.CONFLICT
      );
    }
    if (task.status === CareTaskStatus.COMPLETED && targetStatus !== CareTaskStatus.COMPLETED) {
      throw AppError.conflict(
        `Invalid state transition from ${task.status} to ${targetStatus}`,
        ErrorCodes.CONFLICT
      );
    }

    if (targetStatus === CareTaskStatus.SKIPPED) {
      if (!body.skippedReason || String(body.skippedReason).trim().length === 0) {
        throw AppError.validation('skippedReason is required when skipping a task');
      }
    }

    const now = new Date();
    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.homeCareCareTask.update({
        where: { id: taskId },
        data: {
          status: targetStatus,
          startedAt:
            targetStatus === CareTaskStatus.IN_PROGRESS && !task.startedAt ? now : task.startedAt,
          completedAt: targetStatus === CareTaskStatus.COMPLETED ? now : task.completedAt,
          completedByUserId:
            targetStatus === CareTaskStatus.COMPLETED ? staffUserId : task.completedByUserId,
          completionNotes:
            targetStatus === CareTaskStatus.COMPLETED
              ? body.completionNotes
                ? String(body.completionNotes).trim()
                : null
              : task.completionNotes,
          skippedReason:
            targetStatus === CareTaskStatus.SKIPPED
              ? String(body.skippedReason).trim()
              : task.skippedReason,
        },
      });

      await auditService.record(
        {
          actorId: staffUserId,
          action: AuditAction.HOMECARE_TASK_MUTATED,
          resourceType: 'HomeCareTask',
          resourceId: saved.id,
          details: { assignmentId, targetStatus },
        },
        tx
      );

      return saved;
    });

    return HomeCareCareTaskService.mapEntityToRecord(updated);
  }

  async skipTask(
    staffUserId: string,
    assignmentId: string,
    taskId: string,
    skippedReason: string
  ): Promise<CareTaskRecord> {
    return this.updateTaskStatus(staffUserId, assignmentId, taskId, {
      status: CareTaskStatus.SKIPPED,
      skippedReason,
    });
  }

  async completeTask(
    staffUserId: string,
    assignmentId: string,
    taskId: string,
    completionNotes?: string
  ): Promise<CareTaskRecord> {
    return this.updateTaskStatus(staffUserId, assignmentId, taskId, {
      status: CareTaskStatus.COMPLETED,
      completionNotes,
    });
  }

  /**
   * Records a clinical shift handover note for an assignment.
   * Requires assignment ownership and verified attendance (IN_PROGRESS or COMPLETED).
   */
  async recordShiftHandover(
    staffUserId: string,
    assignmentId: string,
    rawBody: unknown
  ): Promise<ShiftHandoverRecord> {
    const parsed = createHandoverZodSchema.safeParse(rawBody);
    if (!parsed.success) {
      const msg = parsed.error.issues.map((i) => i.message).join('; ');
      throw AppError.validation(msg || 'Invalid shift handover payload', parsed.error.issues);
    }
    const body = parsed.data;

    const assignment = await prisma.homeCareAssignment.findUnique({
      where: { id: assignmentId },
    });
    if (!assignment) {
      throw AppError.notFound('Assignment not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }
    if (assignment.staffUserId !== staffUserId) {
      await auditService.record({
        actorId: staffUserId,
        action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
        resourceType: 'ShiftHandover',
        resourceId: assignmentId,
        details: { reason: 'CROSS_STAFF_HANDOVER_WRITE_BLOCKED' },
      });
      throw AppError.forbidden(
        'Access forbidden: staff member does not own this assignment',
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }

    const attendance = await prisma.homeCareAttendance.findUnique({
      where: { assignmentId },
    });
    if (
      !attendance ||
      (attendance.status !== ShiftAttendanceStatus.IN_PROGRESS &&
        attendance.status !== ShiftAttendanceStatus.COMPLETED)
    ) {
      throw AppError.badRequest(
        'Verified shift attendance (IN_PROGRESS or COMPLETED) is required before recording a shift handover note',
        ErrorCodes.BAD_REQUEST
      );
    }

    const now = new Date();
    const shiftHeader = `${body.outgoingShift} -> ${body.incomingShift}`;

    const created = await prisma.$transaction(async (tx) => {
      const record = await tx.homeCareCareTask.create({
        data: {
          id: crypto.randomUUID(),
          assignmentId,
          title: `Shift Handover (${shiftHeader})`,
          category: SHIFT_HANDOVER_CATEGORY,
          description: shiftHeader,
          status: CareTaskStatus.COMPLETED,
          completionNotes: body.handoverNotes,
          skippedReason: null,
          completedByUserId: staffUserId,
          startedAt: now,
          completedAt: now,
        },
      });

      await auditService.record(
        {
          actorId: staffUserId,
          action: AuditAction.HOMECARE_TASK_CREATED,
          resourceType: 'ShiftHandover',
          resourceId: record.id,
          details: {
            assignmentId,
            outgoingShift: body.outgoingShift,
            incomingShift: body.incomingShift,
            attendanceStatus: attendance.status,
          },
        },
        tx
      );

      return record;
    });

    return {
      id: created.id,
      assignmentId: created.assignmentId,
      outgoingShift: body.outgoingShift,
      incomingShift: body.incomingShift,
      handoverNotes: created.completionNotes || body.handoverNotes,
      recordedByUserId: created.completedByUserId || staffUserId,
      attendanceStatus: attendance.status,
      recordedAt: (created.completedAt || created.createdAt).toISOString(),
    };
  }

  /**
   * Lists shift handover notes for an assignment owned by the authenticated staff member.
   */
  async listShiftHandovers(
    staffUserId: string,
    assignmentId: string
  ): Promise<ShiftHandoverRecord[]> {
    const assignment = await prisma.homeCareAssignment.findUnique({
      where: { id: assignmentId },
    });
    if (!assignment) {
      throw AppError.notFound('Assignment not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }
    if (assignment.staffUserId !== staffUserId) {
      await auditService.record({
        actorId: staffUserId,
        action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
        resourceType: 'ShiftHandover',
        resourceId: assignmentId,
        details: { reason: 'CROSS_STAFF_HANDOVER_READ_BLOCKED' },
      });
      throw AppError.forbidden(
        'Access forbidden: staff member does not own this assignment',
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }

    const attendance = await prisma.homeCareAttendance.findUnique({
      where: { assignmentId },
    });
    const currentAttendanceStatus = attendance?.status ?? ShiftAttendanceStatus.PENDING_START;

    const entities = await prisma.homeCareCareTask.findMany({
      where: { assignmentId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    return entities
      .filter((e) => e.category === SHIFT_HANDOVER_CATEGORY)
      .map((e) => {
        const parts = (e.description || 'MORNING -> AFTERNOON').split('->');
        const outgoingShift = (parts[0] || 'MORNING').trim();
        const incomingShift = (parts[1] || 'AFTERNOON').trim();
        return {
          id: e.id,
          assignmentId: e.assignmentId,
          outgoingShift,
          incomingShift,
          handoverNotes: e.completionNotes || '',
          recordedByUserId: e.completedByUserId || staffUserId,
          attendanceStatus: currentAttendanceStatus,
          recordedAt: (e.completedAt || e.createdAt).toISOString(),
        };
      });
  }
}

export const homeCareCareTaskService = new HomeCareCareTaskService();
