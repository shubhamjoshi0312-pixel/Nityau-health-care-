import { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from '../../common/types/common.types.js';
import { sendSuccess } from '../../common/utils/response.util.js';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { UserRole } from '../../common/types/roles.enum.js';
import { homeCareCareTaskService } from './home-care-care-task.service.js';

export class HomeCareCareTaskController {
  private getClientContext(req: AuthenticatedRequest) {
    return {
      ip: req.ip || req.socket.remoteAddress,
      userAgent: req.get('user-agent'),
    };
  }

  async getTasksForAssignment(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const assignmentId = req.params.id as string;
      const staffUserId = req.user?.id || req.user?.userId;
      const staffRole = (req.user?.role ?? UserRole.STAFF_NURSE) as UserRole;

      if (!staffUserId) {
        throw AppError.unauthorized('Staff identity not found in token', ErrorCodes.UNAUTHORIZED);
      }

      const result = await homeCareCareTaskService.getTasksForAssignment(
        assignmentId,
        staffUserId,
        staffRole
      );

      sendSuccess(res, result, 200);
    } catch (error) {
      next(error);
    }
  }

  async createTaskForAssignment(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const assignmentId = req.params.id as string;
      const staffUserId = req.user?.id || req.user?.userId;
      const staffRole = (req.user?.role ?? UserRole.STAFF_NURSE) as UserRole;

      if (!staffUserId) {
        throw AppError.unauthorized('Staff identity not found in token', ErrorCodes.UNAUTHORIZED);
      }

      const result = await homeCareCareTaskService.createTaskForAssignment(
        assignmentId,
        staffUserId,
        staffRole,
        req.body,
        this.getClientContext(req)
      );

      sendSuccess(res, result, 201);
    } catch (error) {
      next(error);
    }
  }

  async initializeDefaultTasks(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const assignmentId = req.params.id as string;
      const staffUserId = req.user?.id || req.user?.userId;
      const staffRole = (req.user?.role ?? UserRole.STAFF_NURSE) as UserRole;

      if (!staffUserId) {
        throw AppError.unauthorized('Staff identity not found in token', ErrorCodes.UNAUTHORIZED);
      }

      const result = await homeCareCareTaskService.initializeDefaultTasks(
        assignmentId,
        staffUserId,
        staffRole,
        this.getClientContext(req)
      );

      sendSuccess(res, result, 200);
    } catch (error) {
      next(error);
    }
  }

  async updateTaskStatus(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const assignmentId = req.params.id as string;
      const taskId = req.params.taskId as string;
      const staffUserId = req.user?.id || req.user?.userId;
      const staffRole = (req.user?.role ?? UserRole.STAFF_NURSE) as UserRole;

      if (!staffUserId) {
        throw AppError.unauthorized('Staff identity not found in token', ErrorCodes.UNAUTHORIZED);
      }

      const result = await homeCareCareTaskService.updateTaskStatus(
        assignmentId,
        taskId,
        staffUserId,
        staffRole,
        req.body,
        this.getClientContext(req)
      );

      sendSuccess(res, result, 200);
    } catch (error) {
      next(error);
    }
  }

  async completeTask(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const assignmentId = req.params.id as string;
      const taskId = req.params.taskId as string;
      const staffUserId = req.user?.id || req.user?.userId;
      const staffRole = (req.user?.role ?? UserRole.STAFF_NURSE) as UserRole;

      if (!staffUserId) {
        throw AppError.unauthorized('Staff identity not found in token', ErrorCodes.UNAUTHORIZED);
      }

      const result = await homeCareCareTaskService.completeTask(
        assignmentId,
        taskId,
        staffUserId,
        staffRole,
        req.body,
        this.getClientContext(req)
      );

      sendSuccess(res, result, 200);
    } catch (error) {
      next(error);
    }
  }

  async skipTask(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const assignmentId = req.params.id as string;
      const taskId = req.params.taskId as string;
      const staffUserId = req.user?.id || req.user?.userId;
      const staffRole = (req.user?.role ?? UserRole.STAFF_NURSE) as UserRole;

      if (!staffUserId) {
        throw AppError.unauthorized('Staff identity not found in token', ErrorCodes.UNAUTHORIZED);
      }

      const result = await homeCareCareTaskService.skipTask(
        assignmentId,
        taskId,
        staffUserId,
        staffRole,
        req.body,
        this.getClientContext(req)
      );

      sendSuccess(res, result, 200);
    } catch (error) {
      next(error);
    }
  }

  async getTasksForPatientBooking(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const bookingId = req.params.id as string;
      const patientUserId = req.user?.id || req.user?.userId;

      if (!patientUserId) {
        throw AppError.unauthorized('Patient identity not found in token', ErrorCodes.UNAUTHORIZED);
      }

      const result = await homeCareCareTaskService.getTasksForPatientBooking(
        bookingId,
        patientUserId,
        this.getClientContext(req)
      );

      sendSuccess(res, result, 200);
    } catch (error) {
      next(error);
    }
  }
}

export const homeCareCareTaskController = new HomeCareCareTaskController();
