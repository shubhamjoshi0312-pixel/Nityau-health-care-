import type { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from '../../common/types/common.types.js';
import { sendSuccess } from '../../common/utils/response.util.js';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { homeCareAssignmentService } from './home-care-assignment.service.js';
import { HomeCareAssignmentStatus } from '@prisma/client';

export class HomeCareAssignmentController {
  /**
   * GET /api/v1/staff/home-care/matching/:bookingId
   * Return deterministic eligible staff candidates for a specified booking
   */
  async findEligibleCandidates(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const bookingId = req.params.bookingId as string;
      const actorUserId = req.user?.id || req.user?.userId;

      if (!actorUserId) {
        throw AppError.unauthorized('User identity not found in token', ErrorCodes.UNAUTHORIZED);
      }

      const clientContext = {
        ip: req.ip || req.socket.remoteAddress,
        userAgent: req.get('user-agent'),
      };

      const result = await homeCareAssignmentService.findEligibleCandidates(
        bookingId,
        actorUserId,
        clientContext
      );

      sendSuccess(res, result, 200);
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/v1/staff/home-care/assignments
   * Create an assignment offer for a booking and staff member
   */
  async createAssignment(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const actorUserId = req.user?.id || req.user?.userId;
      if (!actorUserId) {
        throw AppError.unauthorized('User identity not found in token', ErrorCodes.UNAUTHORIZED);
      }

      const { bookingId, staffUserId, availabilityId } = req.body || {};

      const clientContext = {
        ip: req.ip || req.socket.remoteAddress,
        userAgent: req.get('user-agent'),
      };

      const assignment = await homeCareAssignmentService.createAssignment(
        { bookingId, staffUserId, availabilityId },
        actorUserId,
        clientContext
      );

      sendSuccess(res, assignment, 201);
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/v1/staff/home-care/assignments
   * List assignments for the authenticated staff member (bounded pagination)
   */
  async listAssignments(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const staffUserId = req.user?.id || req.user?.userId;
      if (!staffUserId) {
        throw AppError.unauthorized('Staff identity not found in token', ErrorCodes.UNAUTHORIZED);
      }

      const statusFilter = req.query.status as HomeCareAssignmentStatus | undefined;

      const assignments = await homeCareAssignmentService.listStaffAssignments(
        staffUserId,
        statusFilter,
        req.query as Record<string, unknown>
      );

      sendSuccess(res, assignments, 200);
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/v1/staff/home-care/assignments/:id
   * Get single assignment details for the authenticated staff member (IDOR protected)
   */
  async getAssignment(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const id = req.params.id as string;
      const staffUserId = req.user?.id || req.user?.userId;
      if (!staffUserId) {
        throw AppError.unauthorized('Staff identity not found in token', ErrorCodes.UNAUTHORIZED);
      }

      const clientContext = {
        ip: req.ip || req.socket.remoteAddress,
        userAgent: req.get('user-agent'),
      };

      const assignment = await homeCareAssignmentService.getStaffAssignmentById(
        staffUserId,
        id,
        clientContext
      );

      sendSuccess(res, assignment, 200);
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/v1/staff/home-care/assignments/:id/accept
   * Accept an offered assignment (transactional & concurrency safe)
   */
  async acceptAssignment(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const id = req.params.id as string;
      const staffUserId = req.user?.id || req.user?.userId;
      if (!staffUserId) {
        throw AppError.unauthorized('Staff identity not found in token', ErrorCodes.UNAUTHORIZED);
      }

      const clientContext = {
        ip: req.ip || req.socket.remoteAddress,
        userAgent: req.get('user-agent'),
      };

      const assignment = await homeCareAssignmentService.acceptAssignment(
        staffUserId,
        id,
        clientContext
      );

      sendSuccess(res, assignment, 200);
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/v1/staff/home-care/assignments/:id/reject
   * Reject an offered assignment with a reason
   */
  async rejectAssignment(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const id = req.params.id as string;
      const staffUserId = req.user?.id || req.user?.userId;
      if (!staffUserId) {
        throw AppError.unauthorized('Staff identity not found in token', ErrorCodes.UNAUTHORIZED);
      }

      const { rejectionReason } = req.body || {};

      const clientContext = {
        ip: req.ip || req.socket.remoteAddress,
        userAgent: req.get('user-agent'),
      };

      const assignment = await homeCareAssignmentService.rejectAssignment(
        staffUserId,
        id,
        { rejectionReason },
        clientContext
      );

      sendSuccess(res, assignment, 200);
    } catch (error) {
      next(error);
    }
  }
}

export const homeCareAssignmentController = new HomeCareAssignmentController();
