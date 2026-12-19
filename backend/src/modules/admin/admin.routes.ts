import { Router, type Response, type NextFunction } from 'express';
import { authenticateToken, requireRole } from '../../common/middleware/auth.middleware.js';
import { authRateLimiter } from '../../common/middleware/rate-limit.middleware.js';
import { AuthenticatedRequest } from '../../common/types/common.types.js';
import { UserRole } from '../../common/types/roles.enum.js';
import { sendSuccess } from '../../common/utils/response.util.js';
import { prisma } from '../../database/prisma.js';
import { adminService } from './admin.service.js';

export const adminRouter = Router();

/**
 * Admin in-app inbox. Notifications are scoped to the signed-in admin user.
 * Finance/Super Admin receive new manual UPI payment-reference alerts.
 */
adminRouter.get(
  '/notifications',
  authenticateToken,
  requireRole(UserRole.SUPER_ADMIN, UserRole.FINANCE_ADMIN, UserRole.OPERATIONS_ADMIN),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsedLimit = Number(req.query.limit ?? 30);
      const limit = Number.isFinite(parsedLimit) ? Math.min(50, Math.max(1, Math.trunc(parsedLimit))) : 30;
      const [items, unreadCount] = await Promise.all([
        prisma.patientNotification.findMany({
          where: { userId: req.user!.id },
          orderBy: { createdAt: 'desc' },
          take: limit,
          select: {
            id: true, type: true, titleHi: true, titleEn: true,
            bodyHi: true, bodyEn: true, targetType: true, targetId: true,
            readAt: true, createdAt: true,
          },
        }),
        prisma.patientNotification.count({ where: { userId: req.user!.id, readAt: null } }),
      ]);
      sendSuccess(res, { items, unreadCount }, 200);
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.patch(
  '/notifications/:notificationId/read',
  authenticateToken,
  requireRole(UserRole.SUPER_ADMIN, UserRole.FINANCE_ADMIN, UserRole.OPERATIONS_ADMIN),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await prisma.patientNotification.updateMany({
        where: { id: req.params.notificationId as string, userId: req.user!.id, readAt: null },
        data: { readAt: new Date() },
      });
      sendSuccess(res, { updated: result.count === 1 }, 200);
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.patch(
  '/notifications/read-all',
  authenticateToken,
  requireRole(UserRole.SUPER_ADMIN, UserRole.FINANCE_ADMIN, UserRole.OPERATIONS_ADMIN),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await prisma.patientNotification.updateMany({
        where: { userId: req.user!.id, readAt: null },
        data: { readAt: new Date() },
      });
      sendSuccess(res, { updatedCount: result.count }, 200);
    } catch (err) {
      next(err);
    }
  }
);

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
