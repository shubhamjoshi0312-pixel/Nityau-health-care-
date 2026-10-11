import { Router } from 'express';
import { authenticateToken, requireRole } from '../../common/middleware/auth.middleware.js';
import { validateRequest } from '../../common/middleware/validate.middleware.js';
import { UserRole } from '../../common/types/roles.enum.js';
import { homeCareController } from './home-care.controller.js';
import {
  cancelHomeCareBookingSchema,
  createHomeCareBookingSchema,
} from './home-care.schemas.js';

const homeCareRoutes = Router();

// Strict RBAC: All endpoints under /home-care require an authenticated PATIENT token
homeCareRoutes.use(authenticateToken);
homeCareRoutes.use(requireRole(UserRole.PATIENT));

// POST /api/v1/patient/home-care/bookings - Create new home care booking
homeCareRoutes.post(
  '/bookings',
  validateRequest({ body: createHomeCareBookingSchema }),
  (req, res, next) => {
    homeCareController.createBooking(req, res, next);
  }
);

// GET /api/v1/patient/home-care/bookings - List patient's bookings
homeCareRoutes.get('/bookings', (req, res, next) => {
  homeCareController.listBookings(req, res, next);
});

// GET /api/v1/patient/home-care/bookings/:id - Get single booking details
homeCareRoutes.get('/bookings/:id', (req, res, next) => {
  homeCareController.getBooking(req, res, next);
});

// POST /api/v1/patient/home-care/bookings/:id/cancel - Cancel booking with reason
homeCareRoutes.post(
  '/bookings/:id/cancel',
  validateRequest({ body: cancelHomeCareBookingSchema }),
  (req, res, next) => {
    homeCareController.cancelBooking(req, res, next);
  }
);

export { homeCareRoutes };
