import { Router, Request, Response } from 'express';
import { sendSuccess } from '../common/utils/response.util.js';
import { authRoutes } from '../modules/auth/auth.routes.js';
import { patientRoutes } from '../modules/patient/patient.routes.js';
import { homeCareRoutes } from '../modules/home-care/home-care.routes.js';
import { staffAvailabilityRoutes } from '../modules/staff-availability/staff-availability.routes.js';
import {
  homeCareAssignmentRoutes,
  homeCareMatchingRoutes,
} from '../modules/home-care-assignment/home-care-assignment.routes.js';
import {
  patientShiftOtpRoutes,
  staffShiftAttendanceRoutes,
} from '../modules/home-care-attendance/home-care-attendance.routes.js';
import {
  patientCareTaskRoutes,
  staffCareTaskRoutes,
} from '../modules/home-care-care-task/home-care-care-task.routes.js';
import {
  patientHomeCareSummaryRoutes,
  staffHomeCareSummaryRoutes,
} from '../modules/home-care-summary/home-care-summary.routes.js';

const apiV1Router = Router();

// GET /api/v1 - API root metadata
apiV1Router.get('/', (_req: Request, res: Response) => {
  sendSuccess(res, {
    name: 'NityaAyu Healthcare REST API',
    brand: 'NityaAyu (नित्यायु)',
    version: '1.0.0-mvp.1',
    apiVersion: 'v1',
    status: 'online',
    timestamp: new Date().toISOString(),
    documentation: '/api/v1/docs (Planned in Phase 2)',
    modules: {
      auth: 'IMPLEMENTED (OTP & JWT Foundation)',
      patients: 'IMPLEMENTED (Identity & Profile Foundation)',
      homeCareBookings: 'IMPLEMENTED (Step 3.2 Foundation)',
      staffAvailability: 'IMPLEMENTED (Step 3.3 Foundation)',
      staffMatchingAndAssignment: 'IMPLEMENTED (Step 3.4 Foundation)',
      homeCareShiftAttendance: 'IMPLEMENTED (Step 3.5 Foundation)',
      homeCareCareTasks: 'IMPLEMENTED (Step 3.6 Foundation)',
      homeCareShiftSummary: 'IMPLEMENTED (Step 3.7 Foundation)',
      professionals: 'PLANNED',
      vitals: 'PLANNED',
      criticalCare: 'PLANNED',
      doctorOrders: 'PLANNED',
      medications: 'PLANNED',
      healthLocker: 'PLANNED',
      laboratory: 'PLANNED',
      pharmacy: 'PLANNED',
      bloodConnect: 'PLANNED',
      emergencySos: 'PLANNED',
      payments: 'PLANNED',
      financeLedger: 'PLANNED',
    },
  });
});

// Mount /api/v1/auth
apiV1Router.use('/auth', authRoutes);

// Mount /api/v1/patient
apiV1Router.use('/patient', patientRoutes);

// Mount /api/v1/patient/home-care
apiV1Router.use('/patient/home-care', homeCareRoutes);

// Mount /api/v1/patient/home-care/bookings (shift OTP, care tasks & summary)
apiV1Router.use('/patient/home-care/bookings', patientShiftOtpRoutes);
apiV1Router.use('/patient/home-care/bookings', patientCareTaskRoutes);
apiV1Router.use('/patient/home-care/bookings', patientHomeCareSummaryRoutes);

// Mount /api/v1/staff/home-care/availability
apiV1Router.use('/staff/home-care/availability', staffAvailabilityRoutes);

// Mount /api/v1/staff/home-care/matching
apiV1Router.use('/staff/home-care/matching', homeCareMatchingRoutes);

// Mount /api/v1/staff/home-care/assignments
apiV1Router.use('/staff/home-care/assignments', homeCareAssignmentRoutes);
apiV1Router.use('/staff/home-care/assignments', staffShiftAttendanceRoutes);
apiV1Router.use('/staff/home-care/assignments', staffCareTaskRoutes);
apiV1Router.use('/staff/home-care/assignments', staffHomeCareSummaryRoutes);

export { apiV1Router };
