import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { authController } from './auth.controller.js';
import { validateRequest } from '../../common/middleware/validate.middleware.js';
import { requestOtpSchema, verifyOtpSchema } from './auth.schemas.js';

const router = Router();

// Strict rate-limiting for OTP endpoints to thwart brute-force attacks
const otpRequestLimiter = rateLimit({
  windowMs: 10 * 60 * 1000, // 10 minutes
  max: 5, // max 5 OTP requests per IP per window
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: 'TOO_MANY_REQUESTS',
      message: 'Too many OTP requests from this IP. Please wait 10 minutes.',
    },
  },
});

const otpVerifyLimiter = rateLimit({
  windowMs: 10 * 60 * 1000, // 10 minutes
  max: 10, // max 10 verification attempts per IP per window
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: 'TOO_MANY_REQUESTS',
      message: 'Too many verification attempts from this IP. Please wait 10 minutes.',
    },
  },
});

router.post(
  '/request-otp',
  otpRequestLimiter,
  validateRequest({ body: requestOtpSchema }),
  authController.requestOtp
);

router.post(
  '/verify-otp',
  otpVerifyLimiter,
  validateRequest({ body: verifyOtpSchema }),
  authController.verifyOtp
);

export const authRoutes = router;
