import crypto from 'crypto';
import {
  HomeCareAssignmentStatus,
  HomeCareBookingStatus,
  ShiftAttendanceStatus,
  CareTaskStatus,
} from '@prisma/client';
import { prisma, runSerializableTransaction, isPrismaSerializationError, isPrismaUniqueConstraintError } from '../../database/prisma.js';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { auditService } from '../../common/services/audit.service.js';

const REQUEST_TTL_MS = 5 * 60 * 1000;
type ApprovalAction = 'START' | 'END';

export class HomeCareShiftApprovalService {
  async requestByStaff(staffUserId: string, assignmentId: string, action: ApprovalAction) {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + REQUEST_TTL_MS);
    try {
      return await runSerializableTransaction(async (tx) => {
        const assignment = await tx.homeCareAssignment.findUnique({ where: { id: assignmentId } });
        if (!assignment) throw AppError.notFound('Assignment not found', ErrorCodes.RESOURCE_NOT_FOUND);
        if (assignment.staffUserId !== staffUserId) {
          await auditService.record({
            actorId: staffUserId,
            action: 'UNAUTHORIZED_ACCESS_BLOCKED',
            resourceType: 'HomeCareAssignment',
            resourceId: assignmentId,
            details: { reason: 'CROSS_STAFF_SHIFT_APPROVAL_REQUEST_BLOCKED' },
          }, tx);
          throw AppError.forbidden('Staff member is not assigned to this shift', ErrorCodes.INSUFFICIENT_PERMISSIONS);
        }
        const booking = await tx.homeCareBooking.findUnique({ where: { id: assignment.bookingId } });
        if (!booking) throw AppError.notFound('Booking not found', ErrorCodes.RESOURCE_NOT_FOUND);
        const expectedAssignment = action === 'START' ? HomeCareAssignmentStatus.ACCEPTED : HomeCareAssignmentStatus.IN_PROGRESS;
        const expectedBooking = action === 'START' ? HomeCareBookingStatus.ASSIGNED : HomeCareBookingStatus.IN_PROGRESS;
        const expectedAttendance = action === 'START' ? ShiftAttendanceStatus.PENDING_START : ShiftAttendanceStatus.IN_PROGRESS;
        if (assignment.status !== expectedAssignment || booking.status !== expectedBooking) {
          throw AppError.conflict('Shift is not in a state that allows this approval request', ErrorCodes.CONFLICT);
        }
        let attendance = await tx.homeCareAttendance.findUnique({ where: { assignmentId } });
        if (action === 'START' && !attendance) {
          attendance = await tx.homeCareAttendance.create({
            data: {
              assignmentId,
              staffUserId,
              status: ShiftAttendanceStatus.PENDING_START,
              startOtpHash: null,
              startOtpExpiresAt: null,
              endOtpHash: null,
              endOtpExpiresAt: null,
              startedAt: null,
              completedAt: null,
            },
          });
        }
        if (!attendance || attendance.staffUserId !== staffUserId || attendance.status !== expectedAttendance) {
          throw AppError.conflict('Attendance state does not allow this approval request', ErrorCodes.CONFLICT);
        }
        if (action === 'END') {
          if (!assignment.taskPolicyVersion) {
            throw AppError.conflict('Shift completion is blocked until an approved care-task policy is assigned', ErrorCodes.CONFLICT);
          }
          const tasks = await tx.homeCareCareTask.findMany({ where: { assignmentId } });
          if (tasks.length === 0 || tasks.some((task) =>
            task.policyVersion !== assignment.taskPolicyVersion ||
            task.isRequired === null ||
            (task.isRequired && (
              task.status !== CareTaskStatus.COMPLETED ||
              !task.clinicalReviewedAt ||
              !task.clinicalReviewedByUserId
            ))
          )) {
            throw AppError.conflict('Required care tasks and clinical review must be completed before requesting shift-end approval', ErrorCodes.CONFLICT);
          }
        }
        const previous = await tx.homeCareShiftApprovalRequest.findMany({
          where: { assignmentId, action, status: 'PENDING' },
        });
        for (const request of previous) {
          if (request.expiresAt.getTime() <= now.getTime()) {
            await tx.homeCareShiftApprovalRequest.update({
              where: { id: request.id },
              data: { status: 'EXPIRED' },
            });
          } else {
            throw AppError.conflict('A patient approval request is already waiting', ErrorCodes.CONFLICT);
          }
        }
        const requestHash = crypto.createHash('sha256').update(crypto.randomBytes(32)).digest('hex');
        const created = await tx.homeCareShiftApprovalRequest.create({
          data: {
            assignmentId,
            patientUserId: booking.patientUserId,
            staffUserId,
            action,
            status: 'PENDING',
            requestHash,
            expiresAt,
            decidedAt: null,
            decidedByUserId: null,
          },
        });
        return {
          id: created.id,
          assignmentId,
          action,
          status: created.status,
          expiresAt: created.expiresAt.toISOString(),
        };
      });
    } catch (error) {
      if (isPrismaSerializationError(error) || isPrismaUniqueConstraintError(error)) {
        throw AppError.conflict('Another approval request was created concurrently; refresh and try again', ErrorCodes.CONFLICT);
      }
      throw error;
    }
  }

  async listPendingForPatient(patientUserId: string) {
    const now = new Date();
    const requests = await prisma.homeCareShiftApprovalRequest.findMany({
      where: { patientUserId, status: 'PENDING' },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    const visible = [];
    for (const request of requests) {
      if (request.expiresAt.getTime() <= now.getTime()) {
        await prisma.homeCareShiftApprovalRequest.update({ where: { id: request.id }, data: { status: 'EXPIRED' } });
        continue;
      }
      const assignment = await prisma.homeCareAssignment.findUnique({ where: { id: request.assignmentId } });
      const booking = assignment ? await prisma.homeCareBooking.findUnique({ where: { id: assignment.bookingId } }) : null;
      const staff = await prisma.user.findUnique({ where: { id: request.staffUserId } });
      if (!assignment || !booking || booking.patientUserId !== patientUserId || assignment.staffUserId !== request.staffUserId) continue;
      visible.push({
        id: request.id,
        bookingId: booking.id,
        bookingReference: booking.bookingReference,
        serviceType: booking.serviceType,
        serviceDate: booking.serviceDate,
        action: request.action,
        staffName: staff?.fullName ?? 'Assigned care professional',
        expiresAt: request.expiresAt.toISOString(),
        createdAt: request.createdAt.toISOString(),
      });
    }
    return { items: visible };
  }

  async decideByPatient(patientUserId: string, requestId: string, decision: 'APPROVE' | 'REJECT') {
    const now = new Date();
    try {
      const result = await runSerializableTransaction(async (tx) => {
        const request = await tx.homeCareShiftApprovalRequest.findUnique({ where: { id: requestId } });
        if (!request) throw AppError.notFound('Approval request not found', ErrorCodes.RESOURCE_NOT_FOUND);
        if (request.patientUserId !== patientUserId) {
          await auditService.record({
            actorId: patientUserId,
            action: 'UNAUTHORIZED_ACCESS_BLOCKED',
            resourceType: 'HomeCareShiftApprovalRequest',
            resourceId: requestId,
            details: { reason: 'CROSS_PATIENT_SHIFT_APPROVAL_BLOCKED' },
          }, tx);
          throw AppError.forbidden('This approval request does not belong to you', ErrorCodes.INSUFFICIENT_PERMISSIONS);
        }
        if (request.status !== 'PENDING') throw AppError.conflict('This approval request has already been decided', ErrorCodes.CONFLICT);
        if (request.expiresAt.getTime() <= now.getTime()) {
          await tx.homeCareShiftApprovalRequest.update({ where: { id: requestId }, data: { status: 'EXPIRED' } });
          return { id: requestId, action: request.action, status: 'EXPIRED' as const };
        }
        const assignment = await tx.homeCareAssignment.findUnique({ where: { id: request.assignmentId } });
        if (!assignment || assignment.staffUserId !== request.staffUserId) {
          await tx.homeCareShiftApprovalRequest.update({ where: { id: requestId }, data: { status: 'CANCELLED' } });
          return { id: requestId, action: request.action, status: 'CANCELLED' as const };
        }
        const booking = await tx.homeCareBooking.findUnique({ where: { id: assignment.bookingId } });
        if (!booking || booking.patientUserId !== patientUserId) throw AppError.forbidden('Booking ownership could not be verified', ErrorCodes.INSUFFICIENT_PERMISSIONS);
        if (decision === 'REJECT') {
          await tx.homeCareShiftApprovalRequest.update({
            where: { id: requestId },
            data: { status: 'REJECTED', decidedAt: now, decidedByUserId: patientUserId },
          });
          return { id: requestId, action: request.action, status: 'REJECTED' };
        }
        const expectedAssignment = request.action === 'START' ? HomeCareAssignmentStatus.ACCEPTED : HomeCareAssignmentStatus.IN_PROGRESS;
        const expectedBooking = request.action === 'START' ? HomeCareBookingStatus.ASSIGNED : HomeCareBookingStatus.IN_PROGRESS;
        const expectedAttendance = request.action === 'START' ? ShiftAttendanceStatus.PENDING_START : ShiftAttendanceStatus.IN_PROGRESS;
        if (assignment.status !== expectedAssignment || booking.status !== expectedBooking) {
          throw AppError.conflict('Shift state changed; approval cannot be applied', ErrorCodes.CONFLICT);
        }
        const attendance = await tx.homeCareAttendance.findUnique({ where: { assignmentId: assignment.id } });
        if (!attendance || attendance.staffUserId !== request.staffUserId || attendance.status !== expectedAttendance) {
          throw AppError.conflict('Attendance state changed; approval cannot be applied', ErrorCodes.CONFLICT);
        }
        if (request.action === 'END') {
          if (!assignment.taskPolicyVersion) throw AppError.conflict('Approved care-task policy is required before shift completion', ErrorCodes.CONFLICT);
          const tasks = await tx.homeCareCareTask.findMany({ where: { assignmentId: assignment.id } });
          if (tasks.length === 0 || tasks.some((task) =>
            task.policyVersion !== assignment.taskPolicyVersion ||
            task.isRequired === null ||
            (task.isRequired && (
              task.status !== CareTaskStatus.COMPLETED ||
              !task.clinicalReviewedAt ||
              !task.clinicalReviewedByUserId
            ))
          )) throw AppError.conflict('Required care tasks and clinical review are incomplete', ErrorCodes.CONFLICT);
        }
        await tx.homeCareShiftApprovalRequest.update({
          where: { id: requestId },
          data: { status: 'APPROVED', decidedAt: now, decidedByUserId: patientUserId },
        });
        if (request.action === 'START') {
          await tx.homeCareAttendance.update({
            where: { assignmentId: assignment.id },
            data: { status: ShiftAttendanceStatus.IN_PROGRESS, startedAt: now, startOtpHash: null, startOtpExpiresAt: null },
          });
          await tx.homeCareAssignment.update({ where: { id: assignment.id }, data: { status: HomeCareAssignmentStatus.IN_PROGRESS } });
          await tx.homeCareBooking.update({ where: { id: booking.id }, data: { status: HomeCareBookingStatus.IN_PROGRESS } });
          await auditService.record({
            actorId: patientUserId,
            action: 'HOMECARE_SHIFT_STARTED',
            resourceType: 'HomeCareAttendance',
            resourceId: attendance.id,
            details: { assignmentId: assignment.id, approvalRequestId: requestId },
          }, tx);
        } else {
          await tx.homeCareAttendance.update({
            where: { assignmentId: assignment.id },
            data: { status: ShiftAttendanceStatus.COMPLETED, completedAt: now, endOtpHash: null, endOtpExpiresAt: null },
          });
          await tx.homeCareAssignment.update({ where: { id: assignment.id }, data: { status: HomeCareAssignmentStatus.COMPLETED } });
          await tx.homeCareBooking.update({ where: { id: booking.id }, data: { status: HomeCareBookingStatus.COMPLETED } });
          await auditService.record({
            actorId: patientUserId,
            action: 'HOMECARE_SHIFT_COMPLETED',
            resourceType: 'HomeCareAttendance',
            resourceId: attendance.id,
            details: { assignmentId: assignment.id, approvalRequestId: requestId },
          }, tx);
        }
        return { id: requestId, action: request.action, status: 'APPROVED' };
      });
      if (result.status === 'EXPIRED') throw AppError.conflict('This approval request has expired', ErrorCodes.CONFLICT);
      if (result.status === 'CANCELLED') throw AppError.conflict('The assigned care professional has changed; request a new approval', ErrorCodes.CONFLICT);
      return result;
    } catch (error) {
      if (isPrismaSerializationError(error) || isPrismaUniqueConstraintError(error)) {
        throw AppError.conflict('Approval was modified concurrently; refresh and try again', ErrorCodes.CONFLICT);
      }
      throw error;
    }
  }
}

export const homeCareShiftApprovalService = new HomeCareShiftApprovalService();
