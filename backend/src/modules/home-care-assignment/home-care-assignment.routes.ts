import { Router } from 'express';
import { authenticateToken, requireRole } from '../../common/middleware/auth.middleware.js';
import { validateRequest } from '../../common/middleware/validate.middleware.js';
import { UserRole } from '../../common/types/roles.enum.js';
import { homeCareAssignmentController } from './home-care-assignment.controller.js';
import {
  assignmentIdParamsSchema,
  createAssignmentSchema,
  matchingParamsSchema,
  rejectAssignmentSchema,
} from './home-care-assignment.schemas.js';

const homeCareAssignmentRoutes = Router();

// Authentication required for all endpoints
homeCareAssignmentRoutes.use(authenticateToken);

const STAFF_ROLES = [
  UserRole.STAFF_NURSE,
  UserRole.GDA,
  UserRole.CRITICAL_CARE_NURSE,
  UserRole.ICU_NURSE,
];

const ADMIN_AND_STAFF_ROLES = [
  ...STAFF_ROLES,
  UserRole.OPERATIONS_ADMIN,
  UserRole.SUPER_ADMIN,
  UserRole.CLINICAL_ADMIN,
];

/**
 * GET /api/v1/staff/home-care/matching/:bookingId
 * Evaluates deterministic eligible candidates for the specified booking
 */
export const homeCareMatchingRoutes = Router();
homeCareMatchingRoutes.use(authenticateToken);
homeCareMatchingRoutes.use(requireRole(...ADMIN_AND_STAFF_ROLES));
homeCareMatchingRoutes.get(
  '/:bookingId',
  validateRequest({ params: matchingParamsSchema }),
  (req, res, next) => {
    homeCareAssignmentController.findEligibleCandidates(req, res, next);
  }
);

/**
 * Staff Assignment Routes:
 * POST   /api/v1/staff/home-care/assignments
 * GET    /api/v1/staff/home-care/assignments
 * GET    /api/v1/staff/home-care/assignments/:id
 * POST   /api/v1/staff/home-care/assignments/:id/accept
 * POST   /api/v1/staff/home-care/assignments/:id/reject
 */
homeCareAssignmentRoutes.post(
  '/',
  requireRole(...ADMIN_AND_STAFF_ROLES),
  validateRequest({ body: createAssignmentSchema }),
  (req, res, next) => {
    homeCareAssignmentController.createAssignment(req, res, next);
  }
);

homeCareAssignmentRoutes.get(
  '/',
  requireRole(...STAFF_ROLES),
  (req, res, next) => {
    homeCareAssignmentController.listAssignments(req, res, next);
  }
);

homeCareAssignmentRoutes.get(
  '/:id',
  requireRole(...STAFF_ROLES),
  validateRequest({ params: assignmentIdParamsSchema }),
  (req, res, next) => {
    homeCareAssignmentController.getAssignment(req, res, next);
  }
);

homeCareAssignmentRoutes.post(
  '/:id/accept',
  requireRole(...STAFF_ROLES),
  validateRequest({ params: assignmentIdParamsSchema }),
  (req, res, next) => {
    homeCareAssignmentController.acceptAssignment(req, res, next);
  }
);

homeCareAssignmentRoutes.post(
  '/:id/reject',
  requireRole(...STAFF_ROLES),
  validateRequest({
    params: assignmentIdParamsSchema,
    body: rejectAssignmentSchema,
  }),
  (req, res, next) => {
    homeCareAssignmentController.rejectAssignment(req, res, next);
  }
);

export { homeCareAssignmentRoutes };
