import { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from '../../common/types/common.types.js';
import { sendSuccess } from '../../common/utils/response.util.js';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { patientService } from './patient.service.js';
import { UpdatePatientProfileInput } from './patient.schemas.js';

export class PatientController {
  /**
   * GET /api/v1/patient/profile
   * Retrieves authenticated patient profile
   */
  async getProfile(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.id || req.user?.userId;
      if (!userId) {
        throw AppError.unauthorized('User identity not found in token', ErrorCodes.UNAUTHORIZED);
      }

      const profile = await patientService.getProfile(userId);
      sendSuccess(res, profile, 200);
    } catch (error) {
      next(error);
    }
  }

  /**
   * PATCH /api/v1/patient/profile
   * Updates allowed patient profile fields
   */
  async updateProfile(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.id || req.user?.userId;
      if (!userId) {
        throw AppError.unauthorized('User identity not found in token', ErrorCodes.UNAUTHORIZED);
      }

      const input = req.body as UpdatePatientProfileInput;
      const clientContext = {
        ip: req.ip || req.socket.remoteAddress,
        userAgent: req.get('user-agent'),
      };

      const updated = await patientService.updateProfile(userId, input, clientContext);
      sendSuccess(res, updated, 200);
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/v1/patient/profile/completion
   * Returns deterministic completion statistics
   */
  async getCompletion(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.id || req.user?.userId;
      if (!userId) {
        throw AppError.unauthorized('User identity not found in token', ErrorCodes.UNAUTHORIZED);
      }

      const completion = await patientService.getProfileCompletion(userId);
      sendSuccess(res, completion, 200);
    } catch (error) {
      next(error);
    }
  }
}

export const patientController = new PatientController();
