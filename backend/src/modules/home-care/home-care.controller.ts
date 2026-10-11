import { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from '../../common/types/common.types.js';
import { sendSuccess } from '../../common/utils/response.util.js';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { homeCareService } from './home-care.service.js';
import {
  CancelHomeCareBookingInputType,
  CreateHomeCareBookingInputType,
} from './home-care.schemas.js';

export class HomeCareController {
  /**
   * POST /api/v1/patient/home-care/bookings
   * Creates a new Home Care booking request
   */
  async createBooking(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.id || req.user?.userId;
      if (!userId) {
        throw AppError.unauthorized('User identity not found in token', ErrorCodes.UNAUTHORIZED);
      }

      const input = req.body as CreateHomeCareBookingInputType;
      const clientContext = {
        ip: req.ip || req.socket.remoteAddress,
        userAgent: req.get('user-agent'),
      };

      const booking = await homeCareService.createBooking(userId, input, clientContext);
      sendSuccess(res, booking, 201);
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/v1/patient/home-care/bookings
   * Lists all home care bookings for the authenticated patient
   */
  async listBookings(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.id || req.user?.userId;
      if (!userId) {
        throw AppError.unauthorized('User identity not found in token', ErrorCodes.UNAUTHORIZED);
      }

      const bookings = await homeCareService.listPatientBookings(userId);
      sendSuccess(res, bookings, 200);
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/v1/patient/home-care/bookings/:id
   * Retrieves single booking by ID or reference, ensuring patient ownership
   */
  async getBooking(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.id || req.user?.userId;
      if (!userId) {
        throw AppError.unauthorized('User identity not found in token', ErrorCodes.UNAUTHORIZED);
      }

      const rawId = req.params.id;
      if (!rawId) {
        throw AppError.badRequest('Booking ID parameter is required', ErrorCodes.BAD_REQUEST);
      }
      const bookingId = Array.isArray(rawId) ? rawId[0] : String(rawId);

      const clientContext = {
        ip: req.ip || req.socket.remoteAddress,
        userAgent: req.get('user-agent'),
      };

      const booking = await homeCareService.getBookingById(userId, bookingId, clientContext);
      sendSuccess(res, booking, 200);
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/v1/patient/home-care/bookings/:id/cancel
   * Cancels a booking with reason if eligible
   */
  async cancelBooking(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.id || req.user?.userId;
      if (!userId) {
        throw AppError.unauthorized('User identity not found in token', ErrorCodes.UNAUTHORIZED);
      }

      const rawId = req.params.id;
      if (!rawId) {
        throw AppError.badRequest('Booking ID parameter is required', ErrorCodes.BAD_REQUEST);
      }
      const bookingId = Array.isArray(rawId) ? rawId[0] : String(rawId);

      const input = req.body as CancelHomeCareBookingInputType;
      const clientContext = {
        ip: req.ip || req.socket.remoteAddress,
        userAgent: req.get('user-agent'),
      };

      const cancelled = await homeCareService.cancelBooking(userId, bookingId, input, clientContext);
      sendSuccess(res, cancelled, 200);
    } catch (error) {
      next(error);
    }
  }
}

export const homeCareController = new HomeCareController();
