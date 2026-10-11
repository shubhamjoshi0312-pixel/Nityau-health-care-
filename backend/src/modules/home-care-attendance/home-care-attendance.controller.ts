import { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from '../../common/types/common.types.js';
import { sendSuccess } from '../../common/utils/response.util.js';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { homeCareAttendanceService } from './home-care-attendance.service.js';

export class HomeCareAttendanceController {
  /**
   * POST /api/v1/staff/home-care/assignments/:id/start-otp/request
   */
  async requestStartOtp(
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

      const result = await homeCareAttendanceService.requestStartOtp(
        id,
        staffUserId,
        clientContext
      );

      sendSuccess(res, result, 200);
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/v1/staff/home-care/assignments/:id/start-otp/verify
   */
  async verifyStartOtp(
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

      const { otp } = req.body;

      const clientContext = {
        ip: req.ip || req.socket.remoteAddress,
        userAgent: req.get('user-agent'),
      };

      const result = await homeCareAttendanceService.verifyStartOtp(
        id,
        staffUserId,
        { otp },
        clientContext
      );

      sendSuccess(res, result, 200);
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/v1/staff/home-care/assignments/:id/end-otp/request
   */
  async requestEndOtp(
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

      const result = await homeCareAttendanceService.requestEndOtp(
        id,
        staffUserId,
        clientContext
      );

      sendSuccess(res, result, 200);
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/v1/staff/home-care/assignments/:id/end-otp/verify
   */
  async verifyEndOtp(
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

      const { otp } = req.body;

      const clientContext = {
        ip: req.ip || req.socket.remoteAddress,
        userAgent: req.get('user-agent'),
      };

      const result = await homeCareAttendanceService.verifyEndOtp(
        id,
        staffUserId,
        { otp },
        clientContext
      );

      sendSuccess(res, result, 200);
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/v1/staff/home-care/assignments/:id/attendance
   */
  async getAttendance(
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

      const attendance = await homeCareAttendanceService.getAttendance(id, staffUserId);
      sendSuccess(res, attendance, 200);
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/v1/patient/home-care/bookings/:id/shift-otp
   */
  async getPatientShiftOtp(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const id = req.params.id as string;
      const patientUserId = req.user?.id || req.user?.userId;
      if (!patientUserId) {
        throw AppError.unauthorized('Patient identity not found in token', ErrorCodes.UNAUTHORIZED);
      }

      const otpData = await homeCareAttendanceService.getPatientShiftOtp(id, patientUserId);
      sendSuccess(res, otpData, 200);
    } catch (error) {
      next(error);
    }
  }
}

export const homeCareAttendanceController = new HomeCareAttendanceController();
