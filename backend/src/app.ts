import express, { type Express, type Response, type NextFunction } from 'express';
import { requestIdMiddleware } from './common/middleware/request-id.middleware.js';
import { authenticateToken, requireRole } from './common/middleware/auth.middleware.js';
import { errorHandler } from './common/middleware/error-handler.middleware.js';
import { AppError } from './common/errors/app-error.js';
import { ErrorCodes } from './common/errors/error-codes.js';
import { AuthenticatedRequest } from './common/types/common.types.js';
import { UserRole } from './common/types/roles.enum.js';
import { sendSuccess } from './common/utils/response.util.js';
import { env } from './config/env.js';
import { checkDatabaseReadiness } from './database/prisma.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { aiRouter } from './modules/ai/ai.routes.js';
import { medicalRecordsRouter } from './modules/medical-records/medical-records.routes.js';
import { partnerCredentialsRouter } from './modules/partner-credentials/partner-credentials.routes.js';
import { adminRouter } from './modules/admin/admin.routes.js';
import { patientRouter } from './modules/patient/patient.routes.js';
import { adminWebRouter } from './web/admin/admin-web.routes.js';
import { homeCareService } from './modules/home-care/home-care.service.js';
import { staffAvailabilityService } from './modules/staff-availability/staff-availability.service.js';
import { homeCareAssignmentController } from './modules/home-care-assignment/home-care-assignment.controller.js';
import { homeCareAttendanceService } from './modules/home-care-attendance/home-care-attendance.service.js';
import { homeCareShiftApprovalService } from './modules/home-care-attendance/home-care-shift-approval.service.js';
import { homeCareCareTaskService } from './modules/home-care-care-task/home-care-care-task.service.js';
import {
  adminMarketplaceRouter,
  partnerMarketplaceRouter,
  patientMarketplaceRouter,
  webhookMarketplaceRouter,
} from './modules/marketplace/marketplace.routes.js';
import {
  adminPrivacyRouter,
  patientPrivacyRouter,
  publicPrivacyRouter,
} from './modules/privacy/privacy.routes.js';

const CLINICAL_STAFF_ROLES = [
  UserRole.STAFF_NURSE,
  UserRole.GDA,
  UserRole.CRITICAL_CARE_NURSE,
  UserRole.ICU_NURSE,
  UserRole.DOCTOR,
  UserRole.PHYSIOTHERAPIST,
  UserRole.OPERATIONS_ADMIN,
  UserRole.SUPER_ADMIN,
];

export function createApp(): Express {
  const app = express();

  // Reverse-proxy safety: never blindly trust arbitrary forwarded headers (`true`).
  // Only trust the explicitly configured number of proxy hops (0 = disabled by default).
  const proxyHops = env.TRUST_PROXY_HOPS;
  app.set('trust proxy', proxyHops > 0 ? proxyHops : false);

  // Exact-origin CORS for the separately hosted patient website. No wildcard origins
  // or cross-origin credentialed CORS; same-origin browser sessions use memory-only access
  // Bearer tokens plus a narrowly scoped HttpOnly refresh cookie.
  app.use((req, res, next) => {
    const allowedOrigins = env.WEB_APP_ORIGIN
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean);
    const requestOrigin = req.header('Origin');
    const isAllowedOrigin = Boolean(requestOrigin && allowedOrigins.includes(requestOrigin));
    if (requestOrigin && isAllowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', requestOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-CSRF-Token');
      res.setHeader('Access-Control-Max-Age', '600');
    }
    if (req.method === 'OPTIONS') {
      if (!isAllowedOrigin) {
        res.sendStatus(403);
        return;
      }
      res.sendStatus(204);
      return;
    }
    next();
  });

  // Allow bounded base64 payloads for medical documents and lab reports only.
  app.use(
    ['/api/v1/patient/medical-records', '/api/v1/partner/medical-records/lab-reports', '/api/v1/partner/credentials'],
    express.json({ limit: '16mb' })
  );

  app.use(
    express.json({
      // Keep an explicit request-size ceiling before any route/schema validation runs.
      limit: '100kb',
      verify: (req: any, _res, buf) => {
        req.rawBodyBuffer = Buffer.from(buf);
      },
    })
  );
  app.use((req, _res, next) => {
    const override = req.header('X-HTTP-Method-Override');
    if (req.method === 'POST' && override && override.toUpperCase() === 'PATCH') {
      req.method = 'PATCH';
    }
    next();
  });
  app.use(requestIdMiddleware);

  // Baseline HTTP Security Headers across all API and Web responses
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    next();
  });

  // Same-Origin Admin Web Dashboard (/admin, /admin/styles.css, /admin/app.js)
  app.use('/admin', adminWebRouter);

  // Lightweight liveness healthcheck
  app.get('/api/v1/health', (_req, res) => {
    sendSuccess(res, { status: 'ok', service: 'nityaayu-clinical-backend' });
  });

  // Database connectivity readiness healthcheck (returns 503 when database is unavailable)
  app.get('/api/v1/health/ready', async (_req, res, next) => {
    try {
      const isReady = await checkDatabaseReadiness();
      if (!isReady) {
        throw AppError.serviceUnavailable(
          'Service is not ready: database connectivity check failed',
          ErrorCodes.SERVICE_UNAVAILABLE
        );
      }
      sendSuccess(res, {
        status: 'ready',
        service: 'nityaayu-clinical-backend',
        database: 'connected',
      });
    } catch (err) {
      next(err);
    }
  });

  // AI assistant: authenticated, role-aware and consent-gated; never auto-loads patient records.
  app.use('/api/v1/ai', aiRouter);

  // 0. Authentication & Session Routes (/register, /login, /me, /logout)
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1', medicalRecordsRouter);
  app.use('/api/v1', partnerCredentialsRouter);

  // 0A. Privacy, DPDP, Patient Data Rights & Account Lifecycle Routes
  app.use('/api/v1/privacy', publicPrivacyRouter);
  app.use('/api/v1/patient/privacy', patientPrivacyRouter);
  app.use('/api/v1/admin/privacy', adminPrivacyRouter);

  // 0B. Administrative Operations Routes (/bootstrap, /users, /home-care/bookings, /audit-logs)
  app.use('/api/v1/admin', adminRouter);

  // 1. Patient Identity, Profile & Consent Routes
  app.use('/api/v1/patient', patientRouter);

  // 2. Patient Home-Care Booking Routes (Patient-Scoped)
  app.post(
    '/api/v1/patient/home-care/bookings',
    authenticateToken,
    requireRole(UserRole.PATIENT),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const userId = req.user!.id;
        const booking = await homeCareService.createBooking(userId, req.body);
        sendSuccess(res, booking, 201);
      } catch (err) {
        next(err);
      }
    }
  );

  app.get(
    '/api/v1/patient/home-care/bookings',
    authenticateToken,
    requireRole(UserRole.PATIENT),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const userId = req.user!.id;
        const result = await homeCareService.listPatientBookings(
          userId,
          req.query as Record<string, unknown>
        );
        sendSuccess(res, result, 200);
      } catch (err) {
        next(err);
      }
    }
  );

  app.get(
    '/api/v1/patient/home-care/bookings/:bookingId',
    authenticateToken,
    requireRole(UserRole.PATIENT),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const userId = req.user!.id;
        const booking = await homeCareService.getPatientBookingById(
          userId,
          req.params.bookingId as string,
          {
            ip: req.ip || req.socket?.remoteAddress,
            userAgent: req.get('user-agent'),
          }
        );
        sendSuccess(res, booking, 200);
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/v1/patient/home-care/bookings/:bookingId/cancel',
    authenticateToken,
    requireRole(UserRole.PATIENT),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const userId = req.user!.id;
        const booking = await homeCareService.cancelPatientBooking(
          userId,
          req.params.bookingId as string,
          req.body,
          {
            ip: req.ip || req.socket?.remoteAddress,
            userAgent: req.get('user-agent'),
          }
        );
        sendSuccess(res, booking, 200);
      } catch (err) {
        next(err);
      }
    }
  );

  // 3. Staff Availability Routes
  app.post(
    '/api/v1/staff/home-care/availability',
    authenticateToken,
    requireRole(...CLINICAL_STAFF_ROLES),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const staffUserId = req.user!.id;
        const availability = await staffAvailabilityService.createAvailability(
          staffUserId,
          req.body
        );
        sendSuccess(res, availability, 201);
      } catch (err) {
        next(err);
      }
    }
  );

  app.get(
    '/api/v1/staff/home-care/availability',
    authenticateToken,
    requireRole(...CLINICAL_STAFF_ROLES),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const staffUserId = req.user!.id;
        const availabilities = await staffAvailabilityService.listStaffAvailabilities(
          staffUserId,
          req.query as Record<string, unknown>
        );
        sendSuccess(res, availabilities, 200);
      } catch (err) {
        next(err);
      }
    }
  );

  // 4. Staff Assignment & Matching Routes
  app.get(
    '/api/v1/staff/home-care/matching/:bookingId',
    authenticateToken,
    requireRole(UserRole.OPERATIONS_ADMIN, UserRole.SUPER_ADMIN),
    (req: AuthenticatedRequest, res: Response, next: NextFunction) =>
      homeCareAssignmentController.findEligibleCandidates(req, res, next)
  );

  app.post(
    '/api/v1/staff/home-care/assignments',
    authenticateToken,
    requireRole(UserRole.OPERATIONS_ADMIN, UserRole.SUPER_ADMIN),
    (req: AuthenticatedRequest, res: Response, next: NextFunction) =>
      homeCareAssignmentController.createAssignment(req, res, next)
  );

  app.get(
    '/api/v1/staff/home-care/assignments',
    authenticateToken,
    requireRole(...CLINICAL_STAFF_ROLES),
    (req: AuthenticatedRequest, res: Response, next: NextFunction) =>
      homeCareAssignmentController.listAssignments(req, res, next)
  );

  app.get(
    '/api/v1/staff/home-care/assignments/:id',
    authenticateToken,
    requireRole(...CLINICAL_STAFF_ROLES),
    (req: AuthenticatedRequest, res: Response, next: NextFunction) =>
      homeCareAssignmentController.getAssignment(req, res, next)
  );

  app.post(
    '/api/v1/staff/home-care/assignments/:id/accept',
    authenticateToken,
    requireRole(...CLINICAL_STAFF_ROLES),
    (req: AuthenticatedRequest, res: Response, next: NextFunction) =>
      homeCareAssignmentController.acceptAssignment(req, res, next)
  );

  app.post(
    '/api/v1/staff/home-care/assignments/:id/reject',
    authenticateToken,
    requireRole(...CLINICAL_STAFF_ROLES),
    (req: AuthenticatedRequest, res: Response, next: NextFunction) =>
      homeCareAssignmentController.rejectAssignment(req, res, next)
  );


  // Patient-controlled in-app shift approval requests (SMS OTP is not used).
  app.post(
    '/api/v1/staff/home-care/assignments/:assignmentId/approval-request',
    authenticateToken,
    requireRole(...CLINICAL_STAFF_ROLES),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const action = req.body?.action;
        if (action !== 'START' && action !== 'END') {
          throw AppError.validation('action must be START or END');
        }
        const result = await homeCareShiftApprovalService.requestByStaff(
          req.user!.id,
          req.params.assignmentId as string,
          action
        );
        sendSuccess(res, result, 201);
      } catch (err) {
        next(err);
      }
    }
  );

  // 5. Legacy Shift Attendance OTP Routes (kept until all clients migrate)
  app.post(
    '/api/v1/staff/home-care/assignments/:assignmentId/start-otp/request',
    authenticateToken,
    requireRole(...CLINICAL_STAFF_ROLES),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const result = await homeCareAttendanceService.requestStartOtp(
          req.user!.id,
          req.params.assignmentId as string
        );
        sendSuccess(res, result, 200);
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/v1/staff/home-care/assignments/:assignmentId/start-otp/verify',
    authenticateToken,
    requireRole(...CLINICAL_STAFF_ROLES),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const result = await homeCareAttendanceService.verifyStartOtp(
          req.user!.id,
          req.params.assignmentId as string,
          req.body?.otp
        );
        sendSuccess(res, result, 200);
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/v1/staff/home-care/assignments/:assignmentId/end-otp/request',
    authenticateToken,
    requireRole(...CLINICAL_STAFF_ROLES),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const result = await homeCareAttendanceService.requestEndOtp(
          req.user!.id,
          req.params.assignmentId as string
        );
        sendSuccess(res, result, 200);
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/v1/staff/home-care/assignments/:assignmentId/end-otp/verify',
    authenticateToken,
    requireRole(...CLINICAL_STAFF_ROLES),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const result = await homeCareAttendanceService.verifyEndOtp(
          req.user!.id,
          req.params.assignmentId as string,
          req.body?.otp
        );
        sendSuccess(res, result, 200);
      } catch (err) {
        next(err);
      }
    }
  );

  // 6. Attendance-Coupled Care Task Routes
  app.get(
    '/api/v1/staff/home-care/assignments/:assignmentId/tasks',
    authenticateToken,
    requireRole(...CLINICAL_STAFF_ROLES),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const tasks = await homeCareCareTaskService.listTasks(
          req.user!.id,
          req.params.assignmentId as string,
          req.query as Record<string, unknown>
        );
        sendSuccess(res, tasks, 200);
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/v1/staff/home-care/assignments/:assignmentId/tasks/initialize',
    authenticateToken,
    requireRole(...CLINICAL_STAFF_ROLES),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const tasks = await homeCareCareTaskService.initializeDefaultTasks(
          req.user!.id,
          req.params.assignmentId as string
        );
        sendSuccess(res, tasks, 201);
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/v1/staff/home-care/assignments/:assignmentId/tasks',
    authenticateToken,
    requireRole(...CLINICAL_STAFF_ROLES),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const task = await homeCareCareTaskService.createTask(
          req.user!.id,
          req.params.assignmentId as string,
          req.body
        );
        sendSuccess(res, task, 201);
      } catch (err) {
        next(err);
      }
    }
  );

  app.patch(
    '/api/v1/staff/home-care/assignments/:assignmentId/tasks/:taskId/status',
    authenticateToken,
    requireRole(...CLINICAL_STAFF_ROLES),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const task = await homeCareCareTaskService.updateTaskStatus(
          req.user!.id,
          req.params.assignmentId as string,
          req.params.taskId as string,
          req.body
        );
        sendSuccess(res, task, 200);
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/v1/staff/home-care/assignments/:assignmentId/tasks/:taskId/skip',
    authenticateToken,
    requireRole(...CLINICAL_STAFF_ROLES),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const task = await homeCareCareTaskService.skipTask(
          req.user!.id,
          req.params.assignmentId as string,
          req.params.taskId as string,
          req.body?.skippedReason
        );
        sendSuccess(res, task, 200);
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/v1/staff/home-care/assignments/:assignmentId/tasks/:taskId/complete',
    authenticateToken,
    requireRole(...CLINICAL_STAFF_ROLES),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const task = await homeCareCareTaskService.completeTask(
          req.user!.id,
          req.params.assignmentId as string,
          req.params.taskId as string,
          req.body?.completionNotes
        );
        sendSuccess(res, task, 200);
      } catch (err) {
        next(err);
      }
    }
  );

  // =========================================================================
  // 8. STAFF HOME-CARE SHIFT HANDOVER (/api/v1/staff/home-care/assignments/:assignmentId/handover)
  // =========================================================================
  app.get(
    '/api/v1/staff/home-care/assignments/:assignmentId/handover',
    authenticateToken,
    requireRole(...CLINICAL_STAFF_ROLES),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const handovers = await homeCareCareTaskService.listShiftHandovers(
          req.user!.id,
          req.params.assignmentId as string
        );
        sendSuccess(res, handovers, 200);
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/v1/staff/home-care/assignments/:assignmentId/handover',
    authenticateToken,
    requireRole(...CLINICAL_STAFF_ROLES),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const handover = await homeCareCareTaskService.recordShiftHandover(
          req.user!.id,
          req.params.assignmentId as string,
          req.body
        );
        sendSuccess(res, handover, 201);
      } catch (err) {
        next(err);
      }
    }
  );

  // =========================================================================
  // 9. PARTNER SERVICE MARKETPLACE (/api/v1/partner|patient|admin|webhooks/marketplace)
  // =========================================================================
  app.use('/api/v1/partner/marketplace', partnerMarketplaceRouter);
  app.use('/api/v1/patient/marketplace', patientMarketplaceRouter);
  app.use('/api/v1/admin/marketplace', adminMarketplaceRouter);
  app.use('/api/v1/webhooks/marketplace', webhookMarketplaceRouter);

  app.use(errorHandler);
  return app;
}


