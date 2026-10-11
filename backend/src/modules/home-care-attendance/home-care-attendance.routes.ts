import { Router } from 'express';
import { authenticateToken, requireRole } from '../../common/middleware/auth.middleware.js';
import { validateRequest } from '../../common/middleware/validate.middleware.js';
import { UserRole } from '../../common/types/roles.enum.js';
import { homeCareAttendanceController } from './home-care-attendance.controller.js';
import {
  attendanceAssignmentParamsSchema,
  patientBookingParamsSchema,
  verifyOtpSchema,
} from './home-care-attendance.schemas.js';

const STAFF_ROLES = [
  UserRole.STAFF_NURSE,
  UserRole.GDA,
  UserRole.CRITICAL_CARE_NURSE,
  UserRole.ICU_NURSE,
];

/**
 * Staff Shift Attendance & OTP Routes:
 * POST   /api/v1/staff/home-care/assignments/:id/start-otp/request
 * POST   /api/v1/staff/home-care/assignments/:id/start-otp/verify
 * POST   /api/v1/staff/home-care/assignments/:id/end-otp/request
 * POST   /api/v1/staff/home-care/assignments/:id/end-otp/verify
 * GET    /api/v1/staff/home-care/assignments/:id/attendance
 */
export const staffShiftAttendanceRoutes = Router({ mergeParams: true });
staffShiftAttendanceRoutes.use(authenticateToken);
staffShiftAttendanceRoutes.use(requireRole(...STAFF_ROLES));

staffShiftAttendanceRoutes.post(
  '/:id/start-otp/request',
  validateRequest({ params: attendanceAssignmentParamsSchema }),
  (req, res, next) => {
    homeCareAttendanceController.requestStartOtp(req, res, next);
  }
);

staffShiftAttendanceRoutes.post(
  '/:id/start-otp/verify',
  validateRequest({
    params: attendanceAssignmentParamsSchema,
    body: verifyOtpSchema,
  }),
  (req, res, next) => {
    homeCareAttendanceController.verifyStartOtp(req, res, next);
  }
);

staffShiftAttendanceRoutes.post(
  '/:id/end-otp/request',
  validateRequest({ params: attendanceAssignmentParamsSchema }),
  (req, res, next) => {
    homeCareAttendanceController.requestEndOtp(req, res, next);
  }
);

staffShiftAttendanceRoutes.post(
  '/:id/end-otp/verify',
  validateRequest({
    params: attendanceAssignmentParamsSchema,
    body: verifyOtpSchema,
  }),
  (req, res, next) => {
    homeCareAttendanceController.verifyEndOtp(req, res, next);
  }
);

staffShiftAttendanceRoutes.get(
  '/:id/attendance',
  validateRequest({ params: attendanceAssignmentParamsSchema }),
  (req, res, next) => {
    homeCareAttendanceController.getAttendance(req, res, next);
  }
);

/**
 * Patient Shift OTP Route (Patient view):
 * GET /api/v1/patient/home-care/bookings/:id/shift-otp
 */
export const patientShiftOtpRoutes = Router({ mergeParams: true });
patientShiftOtpRoutes.use(authenticateToken);
patientShiftOtpRoutes.use(requireRole(UserRole.PATIENT));

patientShiftOtpRoutes.get(
  '/:id/shift-otp',
  validateRequest({ params: patientBookingParamsSchema }),
  (req, res, next) => {
    homeCareAttendanceController.getPatientShiftOtp(req, res, next);
  }
);
