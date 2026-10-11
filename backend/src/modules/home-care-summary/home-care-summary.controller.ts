import { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from '../../common/types/common.types.js';
import { sendSuccess } from '../../common/utils/response.util.js';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { homeCareSummaryService } from './home-care-summary.service.js';

export class HomeCareSummaryController {
  private getClientContext(req: AuthenticatedRequest) {
    return {
      ip: req.ip || req.socket.remoteAddress,
      userAgent: req.get('user-agent'),
    };
  }

  async createSummaryForAssignment(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const assignmentId = req.params.id as string;
      const staffUserId = req.user?.id || req.user?.userId;

      if (!staffUserId) {
        throw AppError.unauthorized('Staff identity not found in token', ErrorCodes.UNAUTHORIZED);
      }

      const result = await homeCareSummaryService.createSummaryForAssignment(
        assignmentId,
        staffUserId,
        req.body,
        this.getClientContext(req)
      );

      sendSuccess(res, result, 201);
    } catch (error) {
      next(error);
    }
  }

  async getSummaryForAssignment(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const assignmentId = req.params.id as string;
      const staffUserId = req.user?.id || req.user?.userId;

      if (!staffUserId) {
        throw AppError.unauthorized('Staff identity not found in token', ErrorCodes.UNAUTHORIZED);
      }

      const result = await homeCareSummaryService.getSummaryForAssignment(
        assignmentId,
        staffUserId,
        this.getClientContext(req)
      );

      sendSuccess(res, result, 200);
    } catch (error) {
      next(error);
    }
  }

  async finalizeSummaryForAssignment(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const assignmentId = req.params.id as string;
      const staffUserId = req.user?.id || req.user?.userId;

      if (!staffUserId) {
        throw AppError.unauthorized('Staff identity not found in token', ErrorCodes.UNAUTHORIZED);
      }

      const result = await homeCareSummaryService.finalizeSummaryForAssignment(
        assignmentId,
        staffUserId,
        this.getClientContext(req)
      );

      sendSuccess(res, result, 200);
    } catch (error) {
      next(error);
    }
  }

  async getSummaryForPatientBooking(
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

      const result = await homeCareSummaryService.getSummaryForPatientBooking(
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

export const homeCareSummaryController = new HomeCareSummaryController();
