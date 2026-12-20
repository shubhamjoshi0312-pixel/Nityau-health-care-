import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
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
import { adminRouter } from './modules/admin/admin.routes.js';
import { patientRouter } from './modules/patient/patient.routes.js';
import { adminWebRouter } from './web/admin/admin-web.routes.js';
import { homeCareService } from './modules/home-care/home-care.service.js';
import { staffAvailabilityService } from './modules/staff-availability/staff-availability.service.js';
import { homeCareAssignmentController } from './modules/home-care-assignment/home-care-assignment.controller.js';
import { homeCareAttendanceService } from './modules/home-care-attendance/home-care-attendance.service.js';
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
import { medicalRecordsRouter } from './modules/medical-records/medical-records.routes.js';
import { doctorConsultationsRouter } from './modules/doctor-consultations/doctor-consultations.routes.js';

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

  // Exact-origin CORS for the patient website (separate origin or same-origin unified host).
  // No wildcard origins and no credentialed cookies: browser sessions use short-lived in-memory Bearer tokens.
  app.use((req, res, next) => {
    const configuredOrigins = (env.WEB_APP_ORIGIN || '')
      .split(',')
      .map((item) => item.trim().replace(/\/+$/, ''))
      .filter(Boolean);
    const requestOrigin = req.header('Origin')?.trim().replace(/\/+$/, '');
    const hostHeader = req.get('host');
    const sameOriginUrl = hostHeader ? `${req.protocol}://${hostHeader}` : '';
    const isLocalDevUnconfigured =
      configuredOrigins.length === 0 &&
      env.NODE_ENV !== 'production' &&
      env.NODE_ENV !== 'staging' &&
      Boolean(
        requestOrigin &&
          [
            'http://localhost:5173',
            'http://127.0.0.1:5173',
            'http://localhost:4000',
            'http://127.0.0.1:4000',
          ].includes(requestOrigin)
      );
    const isAllowedOrigin = Boolean(
      requestOrigin &&
        (configuredOrigins.includes(requestOrigin) ||
          (sameOriginUrl && requestOrigin === sameOriginUrl) ||
          isLocalDevUnconfigured)
    );

    if (isAllowedOrigin && requestOrigin) {
      res.setHeader('Access-Control-Allow-Origin', requestOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-CSRF-Token, X-Request-Id, X-HTTP-Method-Override'
      );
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

  // Allow up to 16MB JSON payloads strictly for base64 medical document & lab report uploads (up to 10MB binary)
  app.use(
    ['/api/v1/patient/medical-records', '/api/v1/partner/medical-records/lab-reports'],
    express.json({ limit: '16mb' })
  );

  // LiveKit signs the exact raw webhook bytes; parse this endpoint before JSON middleware.
  app.use(
    '/api/v1/doctors/webhooks/livekit',
    express.raw({ type: 'application/webhook+json', limit: '1mb' })
  );

  app.use(
    express.json({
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

  // Baseline HTTP Security Headers, Strict Private/No-Store Cache Policy for Clinical APIs,
  // and Built-in HTTP Gzip Compression for JSON/HTML/JS/CSS payloads (>= 1024 bytes).
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');

    // Never allow public/shared caches to store API or Admin responses (Medical Records, Lab Reports, Bookings, Admin Data)
    if (req.path.startsWith('/api/') || req.path.startsWith('/admin')) {
      res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
    }

    const acceptEncoding = req.header('Accept-Encoding') || '';
    if (/\bgzip\b/i.test(acceptEncoding) && req.method !== 'HEAD') {
      const origSend = res.send.bind(res);
      res.send = ((body?: any): Response => {
        try {
          if (res.headersSent || res.getHeader('Content-Encoding')) {
            return origSend(body);
          }
          const contentType = String(res.getHeader('Content-Type') || '');
          const isCompressible =
            /json|text\/|javascript|xml|svg/i.test(contentType) ||
            typeof body === 'string';
          if (!isCompressible || body === undefined || body === null) {
            return origSend(body);
          }
          const rawBuf = Buffer.isBuffer(body)
            ? body
            : Buffer.from(typeof body === 'string' ? body : String(body), 'utf8');
          if (rawBuf.byteLength < 1024) {
            return origSend(body);
          }
          const compressed = zlib.gzipSync(rawBuf, { level: zlib.constants.Z_BEST_SPEED });
          res.setHeader('Content-Encoding', 'gzip');
          const existingVary = String(res.getHeader('Vary') || '');
          if (!/Accept-Encoding/i.test(existingVary)) {
            res.setHeader(
              'Vary',
              existingVary ? `${existingVary}, Accept-Encoding` : 'Accept-Encoding'
            );
          }
          res.setHeader('Content-Length', String(compressed.byteLength));
          return origSend(compressed);
        } catch {
          return origSend(body);
        }
      }) as typeof res.send;
    }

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

  // 0. Authentication & Session Routes (/register, /login, /me, /logout)
  app.use('/api/v1/auth', authRouter);

  // 0A. Privacy, DPDP, Patient Data Rights & Account Lifecycle Routes
  app.use('/api/v1/privacy', publicPrivacyRouter);
  app.use('/api/v1/patient/privacy', patientPrivacyRouter);
  app.use('/api/v1/admin/privacy', adminPrivacyRouter);

  // 0B. Administrative Operations Routes (/bootstrap, /users, /home-care/bookings, /audit-logs)
  app.use('/api/v1/admin', adminRouter);

  // 1. Patient Identity, Profile & Consent Routes
  app.use('/api/v1/patient', patientRouter);

  // Doctor discovery and verified doctor live-availability settings.
  app.use('/api/v1/doctors', doctorConsultationsRouter);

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

  // 5. Shift Attendance Start/End OTP Routes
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

  // =========================================================================
  // 10. SECURE MEDICAL RECORDS, LAB REPORTS & GOOGLE DRIVE PRIVATE STORAGE
  // =========================================================================
  app.use('/api/v1', medicalRecordsRouter);

  // =========================================================================
  // 11. UNIFIED PATIENT & PARTNER WEBSITE STATIC HOSTING (website/dist)
  // =========================================================================
  const candidateWebsiteDirs = [
    path.resolve(process.cwd(), 'website', 'dist'),
    path.resolve(process.cwd(), '..', 'website', 'dist'),
  ];
  const websiteDistDir = candidateWebsiteDirs.find((dir) =>
    fs.existsSync(path.join(dir, 'index.html'))
  );
  if (websiteDistDir) {
    app.use(
      express.static(websiteDistDir, {
        index: 'index.html',
        setHeaders: (res, filePath) => {
          const normalized = filePath.replace(/\\/g, '/');
          if (normalized.endsWith('.html')) {
            // HTML shells must always revalidate so new hashed bundle references take effect immediately
            res.setHeader('Cache-Control', 'no-cache, must-revalidate');
          } else if (normalized.includes('/assets/')) {
            // Vite fingerprinted JS/CSS chunks are content-addressed and safe to cache immutably for 1 year
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (/\.(svg|png|jpg|jpeg|webp|ico|woff2?|ttf)$/i.test(normalized)) {
            // Static brand icons, logos, and fonts: cache 24h with 7-day stale-while-revalidate
            res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
          } else {
            res.setHeader('Cache-Control', 'public, max-age=3600');
          }
        },
      })
    );
    app.get(/^(?!\/api(?:\/|$)|\/admin(?:\/|$)).*/, (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/admin')) {
        next();
        return;
      }
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      res.sendFile(path.join(websiteDistDir, 'index.html'));
    });
  }

  app.use(errorHandler);
  return app;
}


