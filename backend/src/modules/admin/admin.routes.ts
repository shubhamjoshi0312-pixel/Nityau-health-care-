import { Router, type Response, type NextFunction } from 'express';
import { authenticateToken, requireRole } from '../../common/middleware/auth.middleware.js';
import { authRateLimiter } from '../../common/middleware/rate-limit.middleware.js';
import { AuthenticatedRequest } from '../../common/types/common.types.js';
import { UserRole } from '../../common/types/roles.enum.js';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { sendSuccess } from '../../common/utils/response.util.js';
import { adminService } from './admin.service.js';

export const adminRouter = Router();

/**
 * POST /api/v1/admin/bootstrap
 * Fail-closed, one-time initial SUPER_ADMIN bootstrap protected by X-Admin-Bootstrap-Token
 * and locked permanently once any SUPER_ADMIN exists.
 */
adminRouter.post(
  '/bootstrap',
  authRateLimiter.middleware,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const bootstrapToken = req.header('X-Admin-Bootstrap-Token');
      const created = await adminService.bootstrapInitialSuperAdmin(req.body, bootstrapToken, {
        ip: req.ip || req.socket?.remoteAddress,
        userAgent: req.get('user-agent'),
      });
      sendSuccess(res, created, 201);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/v1/admin/users
 * Authenticated SUPER_ADMIN endpoint to provision administrative or clinical staff accounts.
 */
adminRouter.post(
  '/users',
  authenticateToken,
  requireRole(UserRole.SUPER_ADMIN),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const created = await adminService.createManagedUser(req.user!, req.body, {
        ip: req.ip || req.socket?.remoteAddress,
        userAgent: req.get('user-agent'),
      });
      sendSuccess(res, created, 201);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/v1/admin/users
 * Paginated user directory for SUPER_ADMIN and OPERATIONS_ADMIN.
 */
adminRouter.get(
  '/users',
  authenticateToken,
  requireRole(UserRole.SUPER_ADMIN, UserRole.OPERATIONS_ADMIN),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await adminService.listUsers(req.query as Record<string, unknown>);
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * PATCH /api/v1/admin/users/:userId/status
 * Protected user activation/deactivation endpoint with self-lockout and privilege-escalation guards.
 */
adminRouter.patch(
  '/users/:userId/status',
  authenticateToken,
  requireRole(UserRole.SUPER_ADMIN, UserRole.OPERATIONS_ADMIN),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const updated = await adminService.updateUserStatus(
        req.user!,
        req.params.userId as string,
        req.body,
        {
          ip: req.ip || req.socket?.remoteAddress,
          userAgent: req.get('user-agent'),
        }
      );
      sendSuccess(res, updated, 200);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/v1/admin/users/:userId/reset-password
 * Authenticated active SUPER_ADMIN endpoint to reset a user's password with mandatory audit reason.
 */
adminRouter.post(
  '/users/:userId/reset-password',
  authRateLimiter.middleware,
  authenticateToken,
  requireRole(UserRole.SUPER_ADMIN),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await adminService.adminResetUserPassword(
        req.user!,
        req.params.userId as string,
        req.body,
        {
          ip: req.ip || req.socket?.remoteAddress,
          userAgent: req.get('user-agent'),
        }
      );
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/v1/admin/recover-super-admin
 * Fail-closed emergency SUPER_ADMIN password recovery gated by constant-time X-Admin-Bootstrap-Token verification.
 */
adminRouter.post(
  '/recover-super-admin',
  authRateLimiter.middleware,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const bootstrapToken = req.header('X-Admin-Bootstrap-Token');
      const result = await adminService.recoverSuperAdminPassword(req.body, bootstrapToken, {
        ip: req.ip || req.socket?.remoteAddress,
        userAgent: req.get('user-agent'),
      });
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/v1/admin/home-care/bookings
 * Paginated global home-care booking queue with status, serviceType, shiftType, serviceDate, and pincode filters.
 */
adminRouter.get(
  '/home-care/bookings',
  authenticateToken,
  requireRole(
    UserRole.SUPER_ADMIN,
    UserRole.OPERATIONS_ADMIN,
    UserRole.CLINICAL_ADMIN,
    UserRole.SUPPORT_ADMIN
  ),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await adminService.listHomeCareBookingQueue(
        req.query as Record<string, unknown>
      );
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/v1/admin/home-care/bookings/:bookingId
 * Detailed booking & assignment view for administrative dispatch.
 */
adminRouter.get(
  '/home-care/bookings/:bookingId',
  authenticateToken,
  requireRole(
    UserRole.SUPER_ADMIN,
    UserRole.OPERATIONS_ADMIN,
    UserRole.CLINICAL_ADMIN,
    UserRole.SUPPORT_ADMIN
  ),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await adminService.getHomeCareBookingForAdmin(
        req.params.bookingId as string
      );
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/v1/admin/audit-logs
 * Paginated, sanitized audit-log query endpoint for administrative compliance and security review.
 */
adminRouter.get(
  '/audit-logs',
  authenticateToken,
  requireRole(UserRole.SUPER_ADMIN, UserRole.OPERATIONS_ADMIN, UserRole.CLINICAL_ADMIN),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await adminService.listAuditLogs(req.query as Record<string, unknown>);
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/v1/admin/notifications
 * Role-filtered real pending notifications with persistent read/unread state and unread count.
 */
adminRouter.get(
  '/notifications',
  authenticateToken,
  requireRole(
    UserRole.SUPER_ADMIN,
    UserRole.OPERATIONS_ADMIN,
    UserRole.FINANCE_ADMIN,
    UserRole.CLINICAL_ADMIN,
    UserRole.SUPPORT_ADMIN
  ),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await adminService.listAdminLoginNotifications(
        req.user!,
        req.query as Record<string, unknown>
      );
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/v1/admin/notifications/read-all
 * Marks all current unread notifications as read for the authenticated admin user.
 */
adminRouter.post(
  '/notifications/read-all',
  authenticateToken,
  requireRole(
    UserRole.SUPER_ADMIN,
    UserRole.OPERATIONS_ADMIN,
    UserRole.FINANCE_ADMIN,
    UserRole.CLINICAL_ADMIN,
    UserRole.SUPPORT_ADMIN
  ),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await adminService.markAllAdminNotificationsRead(req.user!, {
        ip: req.ip || req.socket?.remoteAddress,
        userAgent: req.get('user-agent'),
      });
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/v1/admin/notifications/:notificationId/read
 * Marks a specific notification as read idempotently and records an audit receipt.
 */
adminRouter.post(
  '/notifications/:notificationId/read',
  authenticateToken,
  requireRole(
    UserRole.SUPER_ADMIN,
    UserRole.OPERATIONS_ADMIN,
    UserRole.FINANCE_ADMIN,
    UserRole.CLINICAL_ADMIN,
    UserRole.SUPPORT_ADMIN
  ),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await adminService.markAdminNotificationRead(
        req.user!,
        req.params.notificationId as string,
        {
          ip: req.ip || req.socket?.remoteAddress,
          userAgent: req.get('user-agent'),
        }
      );
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);


/**
 * GET /api/v1/admin/nursing-profiles
 * Clinical review queue; sensitive document references and full identifiers are not exposed.
 */
adminRouter.get(
  '/nursing-profiles',
  authenticateToken,
  requireRole(UserRole.SUPER_ADMIN, UserRole.CLINICAL_ADMIN),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await adminService.listNursingStaffProfiles(req.query as Record<string, unknown>);
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * PATCH /api/v1/admin/nursing-profiles/:userId/review
 * Records clinical document review. VERIFIED is rejected unless all required checks pass.
 */
adminRouter.patch(
  '/nursing-profiles/:userId/review',
  authenticateToken,
  requireRole(UserRole.SUPER_ADMIN, UserRole.CLINICAL_ADMIN),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await adminService.reviewNursingStaffProfile(
        req.user!,
        req.params.userId as string,
        req.body,
        {
          ip: req.ip || req.socket?.remoteAddress,
          userAgent: req.get('user-agent'),
        }
      );
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);


/**
 * GET /api/v1/admin/nursing-profile
 * Returns only the authenticated nurse's own masked verification status.
 */
adminRouter.get(
  '/nursing-profile',
  authenticateToken,
  requireRole(UserRole.STAFF_NURSE, UserRole.CRITICAL_CARE_NURSE, UserRole.ICU_NURSE),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await adminService.getOwnNursingStaffProfile(req.user!.id);
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/v1/admin/nursing-profile
 * Staff self-service nursing profile and private credential submission.
 */
adminRouter.post(
  '/nursing-profile',
  authenticateToken,
  requireRole(UserRole.STAFF_NURSE, UserRole.CRITICAL_CARE_NURSE, UserRole.ICU_NURSE),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await adminService.submitNursingStaffProfile(req.user!, req.body, {
        ip: req.ip || req.socket?.remoteAddress,
        userAgent: req.get('user-agent'),
      });
      sendSuccess(res, result, 201);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/v1/admin/nursing-profiles/:userId/documents/:documentType
 * Private document streaming; drive IDs are never exposed to clients.
 */
adminRouter.get(
  '/nursing-profiles/:userId/documents/:documentType',
  authenticateToken,
  requireRole(UserRole.SUPER_ADMIN, UserRole.CLINICAL_ADMIN),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const documentType = String(req.params.documentType).toUpperCase();
      if (documentType !== 'GOVERNMENT_ID' && documentType !== 'POLICE_VERIFICATION') {
        throw AppError.validation('Invalid nursing verification document type', ErrorCodes.VALIDATION_ERROR);
      }
      const file = await adminService.downloadNursingVerificationDocument(
        req.user!, req.params.userId as string, documentType as 'GOVERNMENT_ID' | 'POLICE_VERIFICATION',
        { ip: req.ip || req.socket?.remoteAddress, userAgent: req.get('user-agent') }
      );
      res.setHeader('Content-Type', file.mimeType || 'application/octet-stream');
      res.setHeader('Cache-Control', 'no-store, private');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Disposition', 'attachment; filename="nursing-verification-document"');
      res.status(200).send(file.fileBuffer);
    } catch (err) {
      next(err);
    }
  }
);
