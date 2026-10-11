import { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from '../../common/types/common.types.js';
import { sendSuccess } from '../../common/utils/response.util.js';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { staffAvailabilityService } from './staff-availability.service.js';
import {
  CancelStaffAvailabilityInputType,
  CreateStaffAvailabilityInputType,
} from './staff-availability.schemas.js';

export class StaffAvailabilityController {
  /**
   * POST /api/v1/staff/home-care/availability
   * Declares new shift availability for authenticated staff member
   */
  async createAvailability(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.id || req.user?.userId;
      const role = req.user?.role;

      if (!userId || !role) {
        throw AppError.unauthorized('Staff identity not found in token', ErrorCodes.UNAUTHORIZED);
      }

      const input = req.body as CreateStaffAvailabilityInputType;
      const clientContext = {
        ip: req.ip || req.socket.remoteAddress,
        userAgent: req.get('user-agent'),
      };

      const availability = await staffAvailabilityService.createAvailability(
        userId,
        role,
        input,
        clientContext
      );

      sendSuccess(res, availability, 201);
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/v1/staff/home-care/availability
   * Lists availability declarations for authenticated staff member
   */
  async listAvailabilities(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.id || req.user?.userId;
      if (!userId) {
        throw AppError.unauthorized('Staff identity not found in token', ErrorCodes.UNAUTHORIZED);
      }

      const availabilities = await staffAvailabilityService.listStaffAvailabilities(userId);
      sendSuccess(res, availabilities, 200);
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/v1/staff/home-care/availability/:id
   * Retrieves single availability record ensuring strict staff ownership
   */
  async getAvailability(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.id || req.user?.userId;
      if (!userId) {
        throw AppError.unauthorized('Staff identity not found in token', ErrorCodes.UNAUTHORIZED);
      }

      const rawId = req.params.id;
      if (!rawId) {
        throw AppError.badRequest('Availability ID parameter is required', ErrorCodes.BAD_REQUEST);
      }
      const availabilityId = Array.isArray(rawId) ? rawId[0] : String(rawId);

      const clientContext = {
        ip: req.ip || req.socket.remoteAddress,
        userAgent: req.get('user-agent'),
      };

      const availability = await staffAvailabilityService.getAvailabilityById(
        userId,
        availabilityId,
        clientContext
      );

      sendSuccess(res, availability, 200);
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/v1/staff/home-care/availability/:id/cancel
   * Cancels staff availability declaration with reason
   */
  async cancelAvailability(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.id || req.user?.userId;
      if (!userId) {
        throw AppError.unauthorized('Staff identity not found in token', ErrorCodes.UNAUTHORIZED);
      }

      const rawId = req.params.id;
      if (!rawId) {
        throw AppError.badRequest('Availability ID parameter is required', ErrorCodes.BAD_REQUEST);
      }
      const availabilityId = Array.isArray(rawId) ? rawId[0] : String(rawId);

      const input = req.body as CancelStaffAvailabilityInputType;
      const clientContext = {
        ip: req.ip || req.socket.remoteAddress,
        userAgent: req.get('user-agent'),
      };

      const cancelled = await staffAvailabilityService.cancelAvailability(
        userId,
        availabilityId,
        input,
        clientContext
      );

      sendSuccess(res, cancelled, 200);
    } catch (error) {
      next(error);
    }
  }
}

export const staffAvailabilityController = new StaffAvailabilityController();
