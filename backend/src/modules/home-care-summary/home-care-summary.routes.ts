import { Router } from 'express';
import { authenticateToken, requireRole } from '../../common/middleware/auth.middleware.js';
import { validateRequest } from '../../common/middleware/validate.middleware.js';
import { UserRole } from '../../common/types/roles.enum.js';
import { homeCareSummaryController } from './home-care-summary.controller.js';
import {
  createHomeCareShiftSummarySchema,
  finalizeHomeCareShiftSummarySchema,
  patientBookingParamsSchema,
  staffAssignmentParamsSchema,
} from './home-care-summary.schemas.js';

const STAFF_ROLES = [
  UserRole.STAFF_NURSE,
  UserRole.GDA,
  UserRole.CRITICAL_CARE_NURSE,
  UserRole.ICU_NURSE,
];

/**
 * Staff Shift Summary Routes
 * Mounted at: /api/v1/staff/home-care/assignments
 *
 * POST /:id/summary          - Submit shift summary after completed shift
 * GET  /:id/summary          - View submitted shift summary
 * POST /:id/summary/finalize - Finalize shift summary (becomes permanently immutable)
 */
export const staffHomeCareSummaryRoutes = Router({ mergeParams: true });
staffHomeCareSummaryRoutes.use(authenticateToken);
staffHomeCareSummaryRoutes.use(requireRole(...STAFF_ROLES));

staffHomeCareSummaryRoutes.post(
  '/:id/summary',
  validateRequest({
    params: staffAssignmentParamsSchema,
    body: createHomeCareShiftSummarySchema,
  }),
  (req, res, next) => {
    homeCareSummaryController.createSummaryForAssignment(req, res, next);
  }
);

staffHomeCareSummaryRoutes.get(
  '/:id/summary',
  validateRequest({ params: staffAssignmentParamsSchema }),
  (req, res, next) => {
    homeCareSummaryController.getSummaryForAssignment(req, res, next);
  }
);

staffHomeCareSummaryRoutes.post(
  '/:id/summary/finalize',
  validateRequest({
    params: staffAssignmentParamsSchema,
    body: finalizeHomeCareShiftSummarySchema,
  }),
  (req, res, next) => {
    homeCareSummaryController.finalizeSummaryForAssignment(req, res, next);
  }
);

/**
 * Patient Shift Summary Routes
 * Mounted at: /api/v1/patient/home-care/bookings
 *
 * GET /:id/summary - View shift summary for own booking (Read-only)
 */
export const patientHomeCareSummaryRoutes = Router({ mergeParams: true });
patientHomeCareSummaryRoutes.use(authenticateToken);
patientHomeCareSummaryRoutes.use(requireRole(UserRole.PATIENT));

patientHomeCareSummaryRoutes.get(
  '/:id/summary',
  validateRequest({ params: patientBookingParamsSchema }),
  (req, res, next) => {
    homeCareSummaryController.getSummaryForPatientBooking(req, res, next);
  }
);
