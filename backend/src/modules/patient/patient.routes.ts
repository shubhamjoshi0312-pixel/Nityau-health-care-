import { Router } from 'express';
import { authenticateToken, requireRole } from '../../common/middleware/auth.middleware.js';
import { validateRequest } from '../../common/middleware/validate.middleware.js';
import { UserRole } from '../../common/types/roles.enum.js';
import { patientController } from './patient.controller.js';
import { updatePatientProfileSchema } from './patient.schemas.js';

const patientRoutes = Router();

// Strict RBAC: All endpoints under /patient require an authenticated PATIENT token
patientRoutes.use(authenticateToken);
patientRoutes.use(requireRole(UserRole.PATIENT));

// GET /api/v1/patient/profile - Retrieve authenticated patient profile
patientRoutes.get('/profile', (req, res, next) => {
  patientController.getProfile(req, res, next);
});

// PATCH /api/v1/patient/profile - Update allowed patient profile fields
patientRoutes.patch(
  '/profile',
  validateRequest({ body: updatePatientProfileSchema }),
  (req, res, next) => {
    patientController.updateProfile(req, res, next);
  }
);

// PUT /api/v1/patient/profile - REST alias for profile update
patientRoutes.put(
  '/profile',
  validateRequest({ body: updatePatientProfileSchema }),
  (req, res, next) => {
    patientController.updateProfile(req, res, next);
  }
);

// GET /api/v1/patient/profile/completion - Get deterministic profile completion breakdown
patientRoutes.get('/profile/completion', (req, res, next) => {
  patientController.getCompletion(req, res, next);
});

export { patientRoutes };
