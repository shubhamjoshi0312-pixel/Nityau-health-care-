import { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from '../../common/types/common.types.js';
import { sendSuccess } from '../../common/utils/response.util.js';
import { authService } from './auth.service.js';
import { RequestOtpInput, VerifyOtpInput } from './auth.schemas.js';

export class AuthController {
  async requestOtp(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const input = req.body as RequestOtpInput;
      const clientContext = {
        ip: req.ip || req.socket.remoteAddress,
        userAgent: req.get('user-agent'),
      };
      const result = await authService.requestOtp(input, req.id, clientContext);
      sendSuccess(res, result, 200);
    } catch (error) {
      next(error);
    }
  }

  async verifyOtp(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const input = req.body as VerifyOtpInput;
      const clientContext = {
        ip: req.ip || req.socket.remoteAddress,
        userAgent: req.get('user-agent'),
      };
      const result = await authService.verifyOtp(input, req.id, clientContext);
      sendSuccess(res, result, 200);
    } catch (error) {
      next(error);
    }
  }
}

export const authController = new AuthController();
