import { Router } from 'express';
import { authenticateToken, requireRole } from '../../common/middleware/auth.middleware.js';
import { validateRequest } from '../../common/middleware/validate.middleware.js';
import { UserRole } from '../../common/types/roles.enum.js';
import { staffAvailabilityController } from './staff-availability.controller.js';
import {
  cancelStaffAvailabilitySchema,
  createStaffAvailabilitySchema,
} from './staff-availability.schemas.js';

const staffAvailabilityRoutes = Router();

// Strict RBAC: All endpoints require an authenticated STAFF token
staffAvailabilityRoutes.use(authenticateToken);
staffAvailabilityRoutes.use(
  requireRole(
    UserRole.STAFF_NURSE,
    UserRole.GDA,
    UserRole.CRITICAL_CARE_NURSE,
    UserRole.ICU_NURSE
  )
);

// POST /api/v1/staff/home-care/availability - Create new staff availability
staffAvailabilityRoutes.post(
  '/',
  validateRequest({ body: createStaffAvailabilitySchema }),
  (req, res, next) => {
    staffAvailabilityController.createAvailability(req, res, next);
  }
);

// GET /api/v1/staff/home-care/availability - List authenticated staff's availability
staffAvailabilityRoutes.get('/', (req, res, next) => {
  staffAvailabilityController.listAvailabilities(req, res, next);
});

// GET /api/v1/staff/home-care/availability/:id - Get single availability details
staffAvailabilityRoutes.get('/:id', (req, res, next) => {
  staffAvailabilityController.getAvailability(req, res, next);
});

// POST /api/v1/staff/home-care/availability/:id/cancel - Cancel staff availability
staffAvailabilityRoutes.post(
  '/:id/cancel',
  validateRequest({ body: cancelStaffAvailabilitySchema }),
  (req, res, next) => {
    staffAvailabilityController.cancelAvailability(req, res, next);
  }
);

export { staffAvailabilityRoutes };
