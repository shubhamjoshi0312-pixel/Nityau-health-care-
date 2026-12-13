import { Router, type Response, type NextFunction } from 'express';
import { authenticateToken, requireRole } from '../../common/middleware/auth.middleware.js';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { prisma } from '../../database/prisma.js';
import { AuthenticatedRequest } from '../../common/types/common.types.js';
import { UserRole } from '../../common/types/roles.enum.js';
import { sendSuccess } from '../../common/utils/response.util.js';
import { marketplaceService } from './marketplace.service.js';
import { PARTNER_USER_ROLES } from './marketplace.types.js';

const ALL_PARTNER_ROLES = Array.from(PARTNER_USER_ROLES);
const ALL_ADMIN_ROLES = [
  UserRole.SUPER_ADMIN,
  UserRole.OPERATIONS_ADMIN,
  UserRole.FINANCE_ADMIN,
  UserRole.CLINICAL_ADMIN,
  UserRole.SUPPORT_ADMIN,
];

function getActor(req: AuthenticatedRequest): { userId: string; role: UserRole } {
  return {
    userId: req.user!.id,
    role: req.user!.role,
  };
}

/**
 * Owner approval is enforced at the API boundary, not only by hiding UI actions.
 * Profile registration/read/update remain available to pending partners; every
 * operational route (including workspace/patient-data access) requires approval.
 */
async function requireApprovedPartner(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const profile = await prisma.partnerProfile.findUnique({
      where: { userId: req.user!.id },
    });
    if (!profile || profile.verificationStatus !== 'VERIFIED_APPROVED') {
      return next(new AppError(
        'Partner account is pending AYUVDWAR Owner approval. Marketplace actions are disabled until approval.',
        403,
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      ));
    }
    return next();
  } catch (err) {
    return next(err);
  }
}

// ============================================================================
// 1. PARTNER MARKETPLACE ROUTER (/api/v1/partner/marketplace)
// ============================================================================
export const partnerMarketplaceRouter = Router();

partnerMarketplaceRouter.post(
  '/profile',
  authenticateToken,
  requireRole(...ALL_PARTNER_ROLES),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const profile = await marketplaceService.registerPartnerProfile(getActor(req), req.body);
      sendSuccess(res, profile, 201);
    } catch (err) {
      next(err);
    }
  }
);

partnerMarketplaceRouter.get(
  '/profile',
  authenticateToken,
  requireRole(...ALL_PARTNER_ROLES),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const profile = await marketplaceService.getOwnPartnerProfile(getActor(req));
      sendSuccess(res, profile, 200);
    } catch (err) {
      next(err);
    }
  }
);

partnerMarketplaceRouter.patch(
  '/profile',
  authenticateToken,
  requireRole(...ALL_PARTNER_ROLES),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const profile = await marketplaceService.updateOwnPartnerProfile(getActor(req), req.body);
      sendSuccess(res, profile, 200);
    } catch (err) {
      next(err);
    }
  }
);


partnerMarketplaceRouter.get(
  '/lab-master-library',
  authenticateToken,
  requireRole(UserRole.LAB),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const library = await marketplaceService.getPartnerLabMasterLibrary(getActor(req), req.query);
      sendSuccess(res, library, 200);
    } catch (err) {
      next(err);
    }
  }
);

partnerMarketplaceRouter.post(
  '/lab-master-library',
  authenticateToken,
  requireRole(UserRole.LAB, UserRole.HOSPITAL),
  requireApprovedPartner,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const service = await marketplaceService.selectLabMasterTestForPartner(getActor(req), req.body);
      sendSuccess(res, service, 201);
    } catch (err) {
      next(err);
    }
  }
);

partnerMarketplaceRouter.patch(
  '/lab-master-library/:testCode',
  authenticateToken,
  requireRole(UserRole.LAB, UserRole.HOSPITAL),
  requireApprovedPartner,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const service = await marketplaceService.updateLabMasterTestForPartner(
        getActor(req),
        req.params.testCode as string,
        req.body
      );
      sendSuccess(res, service, 200);
    } catch (err) {
      next(err);
    }
  }
);

partnerMarketplaceRouter.get(
  '/lab-test-master',
  authenticateToken,
  requireRole(UserRole.LAB),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const catalog = await marketplaceService.getLabTestMasterCatalog(getActor(req));
      sendSuccess(res, catalog, 200);
    } catch (err) {
      next(err);
    }
  }
);

partnerMarketplaceRouter.get(
  '/lab-test-selections',
  authenticateToken,
  requireRole(UserRole.LAB),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const selections = await marketplaceService.listOwnLabTestSelections(getActor(req));
      sendSuccess(res, selections, 200);
    } catch (err) {
      next(err);
    }
  }
);

partnerMarketplaceRouter.post(
  '/lab-test-selections',
  authenticateToken,
  requireRole(UserRole.LAB),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const selection = await marketplaceService.saveOwnLabTestSelection(getActor(req), req.body);
      sendSuccess(res, selection, 201);
    } catch (err) {
      next(err);
    }
  }
);

partnerMarketplaceRouter.patch(
  '/lab-test-selections/:selectionId',
  authenticateToken,
  requireRole(UserRole.LAB),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const selection = await marketplaceService.updateOwnLabTestSelection(
        getActor(req),
        req.params.selectionId as string,
        req.body
      );
      sendSuccess(res, selection, 200);
    } catch (err) {
      next(err);
    }
  }
);

partnerMarketplaceRouter.post(
  '/lab-test-selections/:selectionId/submit',
  authenticateToken,
  requireRole(UserRole.LAB),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const selection = await marketplaceService.submitOwnLabTestSelectionForReview(
        getActor(req),
        req.params.selectionId as string
      );
      sendSuccess(res, selection, 200);
    } catch (err) {
      next(err);
    }
  }
);

partnerMarketplaceRouter.post(
  '/payout-accounts',
  authenticateToken,
  requireRole(...ALL_PARTNER_ROLES),
  requireApprovedPartner,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const account = await marketplaceService.createPartnerPayoutAccount(getActor(req), req.body);
      sendSuccess(res, account, 201);
    } catch (err) {
      next(err);
    }
  }
);

partnerMarketplaceRouter.post(
  '/services',
  authenticateToken,
  requireRole(...ALL_PARTNER_ROLES),
  requireApprovedPartner,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const service = await marketplaceService.createPartnerServiceCatalog(getActor(req), req.body);
      sendSuccess(res, service, 201);
    } catch (err) {
      next(err);
    }
  }
);

partnerMarketplaceRouter.patch(
  '/services/:serviceId',
  authenticateToken,
  requireRole(...ALL_PARTNER_ROLES),
  requireApprovedPartner,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const service = await marketplaceService.updatePartnerServiceCatalog(
        getActor(req),
        req.params.serviceId as string,
        req.body
      );
      sendSuccess(res, service, 200);
    } catch (err) {
      next(err);
    }
  }
);

partnerMarketplaceRouter.post(
  '/availability-slots',
  authenticateToken,
  requireRole(...ALL_PARTNER_ROLES),
  requireApprovedPartner,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const slot = await marketplaceService.createPartnerAvailabilitySlot(getActor(req), req.body);
      sendSuccess(res, slot, 201);
    } catch (err) {
      next(err);
    }
  }
);

partnerMarketplaceRouter.patch(
  '/availability-slots/:slotId',
  authenticateToken,
  requireRole(...ALL_PARTNER_ROLES),
  requireApprovedPartner,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const slot = await marketplaceService.updatePartnerAvailabilitySlot(
        getActor(req),
        req.params.slotId as string,
        req.body
      );
      sendSuccess(res, slot, 200);
    } catch (err) {
      next(err);
    }
  }
);

partnerMarketplaceRouter.post(
  '/bookings/:bookingId/respond',
  authenticateToken,
  requireRole(...ALL_PARTNER_ROLES),
  requireApprovedPartner,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const booking = await marketplaceService.partnerRespondToBooking(
        getActor(req),
        req.params.bookingId as string,
        req.body
      );
      sendSuccess(res, booking, 200);
    } catch (err) {
      next(err);
    }
  }
);

partnerMarketplaceRouter.post(
  '/bookings/:bookingId/cancel',
  authenticateToken,
  requireRole(...ALL_PARTNER_ROLES),
  requireApprovedPartner,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const booking = await marketplaceService.cancelMarketplaceBooking(
        getActor(req),
        req.params.bookingId as string,
        req.body
      );
      sendSuccess(res, booking, 200);
    } catch (err) {
      next(err);
    }
  }
);

partnerMarketplaceRouter.post(
  '/bookings/:bookingId/disputes',
  authenticateToken,
  requireRole(...ALL_PARTNER_ROLES),
  requireApprovedPartner,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await marketplaceService.createServiceDisputeTicket(
        getActor(req),
        req.params.bookingId as string,
        req.body
      );
      sendSuccess(res, result, 201);
    } catch (err) {
      next(err);
    }
  }
);

partnerMarketplaceRouter.post(
  '/bookings/:bookingId/start',
  authenticateToken,
  requireRole(...ALL_PARTNER_ROLES),
  requireApprovedPartner,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const booking = await marketplaceService.partnerStartService(
        getActor(req),
        req.params.bookingId as string
      );
      sendSuccess(res, booking, 200);
    } catch (err) {
      next(err);
    }
  }
);

partnerMarketplaceRouter.post(
  '/bookings/:bookingId/complete',
  authenticateToken,
  requireRole(...ALL_PARTNER_ROLES),
  requireApprovedPartner,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const booking = await marketplaceService.partnerMarkServiceCompleted(
        getActor(req),
        req.params.bookingId as string
      );
      sendSuccess(res, booking, 200);
    } catch (err) {
      next(err);
    }
  }
);

partnerMarketplaceRouter.post(
  '/bookings/:bookingId/confirm-otp',
  authenticateToken,
  requireRole(...ALL_PARTNER_ROLES),
  requireApprovedPartner,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const booking = await marketplaceService.confirmServiceCompletion(
        getActor(req),
        req.params.bookingId as string,
        req.body
      );
      sendSuccess(res, booking, 200);
    } catch (err) {
      next(err);
    }
  }
);

partnerMarketplaceRouter.post(
  '/payout-requests',
  authenticateToken,
  requireRole(...ALL_PARTNER_ROLES),
  requireApprovedPartner,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await marketplaceService.createPartnerPayoutRequest(getActor(req), req.body);
      sendSuccess(res, result, 201);
    } catch (err) {
      next(err);
    }
  }
);

partnerMarketplaceRouter.post(
  '/recoveries/:recoveryId/dispute',
  authenticateToken,
  requireRole(...ALL_PARTNER_ROLES),
  requireApprovedPartner,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await marketplaceService.partnerDisputeRecoveryLedger(
        getActor(req),
        req.params.recoveryId as string,
        req.body
      );
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);

partnerMarketplaceRouter.get(
  '/workspace',
  authenticateToken,
  requireRole(...ALL_PARTNER_ROLES),
  requireApprovedPartner,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const overview = await marketplaceService.getPartnerWorkspaceOverview(getActor(req));
      sendSuccess(res, overview, 200);
    } catch (err) {
      next(err);
    }
  }
);

// ============================================================================
// 2. PATIENT MARKETPLACE ROUTER (/api/v1/patient/marketplace)
// ============================================================================
export const patientMarketplaceRouter = Router();

patientMarketplaceRouter.get(
  '/lab-master-tests',
  authenticateToken,
  requireRole(UserRole.PATIENT),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const library = await marketplaceService.listPatientSafeLabMasterTestLibrary(req.query);
      sendSuccess(res, library, 200);
    } catch (err) {
      next(err);
    }
  }
);

patientMarketplaceRouter.get(
  '/catalog',
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const catalog = await marketplaceService.listPublicMarketplaceCatalog(req.query);
      sendSuccess(res, catalog, 200);
    } catch (err) {
      next(err);
    }
  }
);

patientMarketplaceRouter.post(
  '/consent',
  authenticateToken,
  requireRole(UserRole.PATIENT),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const consent = await marketplaceService.upsertPatientMarketplaceConsent(
        getActor(req),
        req.body
      );
      sendSuccess(res, consent, 200);
    } catch (err) {
      next(err);
    }
  }
);

patientMarketplaceRouter.get(
  '/bookings',
  authenticateToken,
  requireRole(UserRole.PATIENT),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const bookings = await marketplaceService.listPatientMarketplaceBookings(getActor(req));
      sendSuccess(res, bookings, 200);
    } catch (err) {
      next(err);
    }
  }
);

patientMarketplaceRouter.post(
  '/bookings',
  authenticateToken,
  requireRole(UserRole.PATIENT),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const booking = await marketplaceService.createMarketplaceBooking(getActor(req), req.body);
      sendSuccess(res, booking, 201);
    } catch (err) {
      next(err);
    }
  }
);

patientMarketplaceRouter.get(
  '/bookings/:bookingId',
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const booking = await marketplaceService.getMarketplaceBookingById(
        getActor(req),
        req.params.bookingId as string
      );
      sendSuccess(res, booking, 200);
    } catch (err) {
      next(err);
    }
  }
);

patientMarketplaceRouter.post(
  '/bookings/:bookingId/reschedule',
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await marketplaceService.rescheduleMarketplaceBooking(
        getActor(req),
        req.params.bookingId as string,
        req.body
      );
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);

patientMarketplaceRouter.post(
  '/bookings/:bookingId/cancel',
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const booking = await marketplaceService.cancelMarketplaceBooking(
        getActor(req),
        req.params.bookingId as string,
        req.body
      );
      sendSuccess(res, booking, 200);
    } catch (err) {
      next(err);
    }
  }
);

patientMarketplaceRouter.post(
  '/bookings/:bookingId/payments',
  authenticateToken,
  requireRole(UserRole.PATIENT, UserRole.FINANCE_ADMIN, UserRole.SUPER_ADMIN),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const entry = await marketplaceService.submitBookingPayment(
        getActor(req),
        req.params.bookingId as string,
        req.body
      );
      sendSuccess(res, entry, 201);
    } catch (err) {
      next(err);
    }
  }
);

patientMarketplaceRouter.post(
  '/bookings/:bookingId/confirm-completion',
  authenticateToken,
  requireRole(UserRole.PATIENT),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const booking = await marketplaceService.confirmServiceCompletion(
        getActor(req),
        req.params.bookingId as string,
        req.body
      );
      sendSuccess(res, booking, 200);
    } catch (err) {
      next(err);
    }
  }
);

patientMarketplaceRouter.post(
  '/bookings/:bookingId/refunds',
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const refund = await marketplaceService.createRefundRequest(
        getActor(req),
        req.params.bookingId as string,
        req.body
      );
      sendSuccess(res, refund, 201);
    } catch (err) {
      next(err);
    }
  }
);

patientMarketplaceRouter.post(
  '/bookings/:bookingId/disputes',
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await marketplaceService.createServiceDisputeTicket(
        getActor(req),
        req.params.bookingId as string,
        req.body
      );
      sendSuccess(res, result, 201);
    } catch (err) {
      next(err);
    }
  }
);

// ============================================================================
// 3. ADMIN MARKETPLACE ROUTER (/api/v1/admin/marketplace)
// ============================================================================
export const adminMarketplaceRouter = Router();

adminMarketplaceRouter.get(
  '/lab-master-tests/clinical-review',
  authenticateToken,
  requireRole(UserRole.SUPER_ADMIN, UserRole.CLINICAL_ADMIN),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await marketplaceService.listLabClinicalReviewQueue(getActor(req));
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);

adminMarketplaceRouter.patch(
  '/lab-master-tests/:testCode/clinical-review',
  authenticateToken,
  requireRole(UserRole.SUPER_ADMIN, UserRole.CLINICAL_ADMIN),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await marketplaceService.saveLabClinicalReview(
        getActor(req),
        req.params.testCode as string,
        req.body
      );
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);

adminMarketplaceRouter.get(
  '/lab-test-selections',
  authenticateToken,
  requireRole(UserRole.SUPER_ADMIN, UserRole.CLINICAL_ADMIN, UserRole.OPERATIONS_ADMIN),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await marketplaceService.listAdminLabTestSelections(getActor(req));
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);

adminMarketplaceRouter.patch(
  '/lab-test-selections/:selectionId/review',
  authenticateToken,
  requireRole(UserRole.SUPER_ADMIN, UserRole.CLINICAL_ADMIN, UserRole.OPERATIONS_ADMIN),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await marketplaceService.adminReviewLabTestSelection(
        getActor(req),
        req.params.selectionId as string,
        req.body
      );
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);

adminMarketplaceRouter.patch(
  '/partners/:partnerId/verify',
  authenticateToken,
  requireRole(UserRole.SUPER_ADMIN),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await marketplaceService.adminVerifyPartnerProfile(
        getActor(req),
        req.params.partnerId as string,
        req.body
      );
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);

adminMarketplaceRouter.patch(
  '/payout-accounts/:accountId/verify',
  authenticateToken,
  requireRole(UserRole.SUPER_ADMIN, UserRole.FINANCE_ADMIN),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await marketplaceService.adminVerifyPayoutAccount(
        getActor(req),
        req.params.accountId as string,
        req.body
      );
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);

adminMarketplaceRouter.patch(
  '/services/:serviceId/approve',
  authenticateToken,
  requireRole(UserRole.SUPER_ADMIN, UserRole.CLINICAL_ADMIN, UserRole.OPERATIONS_ADMIN),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await marketplaceService.adminApproveServiceCatalog(
        getActor(req),
        req.params.serviceId as string,
        req.body
      );
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);

adminMarketplaceRouter.post(
  '/commission-configs',
  authenticateToken,
  requireRole(UserRole.SUPER_ADMIN, UserRole.FINANCE_ADMIN),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const config = await marketplaceService.adminUpsertCommissionConfig(getActor(req), req.body);
      sendSuccess(res, config, 201);
    } catch (err) {
      next(err);
    }
  }
);

adminMarketplaceRouter.get(
  '/bookings/:bookingId',
  authenticateToken,
  requireRole(...ALL_ADMIN_ROLES),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const booking = await marketplaceService.getMarketplaceBookingById(
        getActor(req),
        req.params.bookingId as string
      );
      sendSuccess(res, booking, 200);
    } catch (err) {
      next(err);
    }
  }
);

adminMarketplaceRouter.post(
  '/bookings/:bookingId/escalate-unresponsive',
  authenticateToken,
  requireRole(...ALL_ADMIN_ROLES),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const booking = await marketplaceService.escalateUnresponsiveBooking(
        getActor(req),
        req.params.bookingId as string
      );
      sendSuccess(res, booking, 200);
    } catch (err) {
      next(err);
    }
  }
);

adminMarketplaceRouter.post(
  '/bookings/:bookingId/resolve-unresponsive',
  authenticateToken,
  requireRole(UserRole.SUPER_ADMIN, UserRole.OPERATIONS_ADMIN, UserRole.CLINICAL_ADMIN),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const booking = await marketplaceService.adminResolveUnresponsiveEscalation(
        getActor(req),
        req.params.bookingId as string,
        req.body
      );
      sendSuccess(res, booking, 200);
    } catch (err) {
      next(err);
    }
  }
);

adminMarketplaceRouter.post(
  '/payments/:paymentId/verify',
  authenticateToken,
  requireRole(UserRole.SUPER_ADMIN, UserRole.FINANCE_ADMIN),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await marketplaceService.adminVerifyPayment(
        getActor(req),
        req.params.paymentId as string,
        req.body
      );
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);

adminMarketplaceRouter.post(
  '/refund-reserve/top-up',
  authenticateToken,
  requireRole(UserRole.SUPER_ADMIN, UserRole.FINANCE_ADMIN),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await marketplaceService.adminTopUpRefundReserve(getActor(req), req.body);
      sendSuccess(res, result, 201);
    } catch (err) {
      next(err);
    }
  }
);

adminMarketplaceRouter.post(
  '/refunds/:refundId/process',
  authenticateToken,
  requireRole(UserRole.SUPER_ADMIN, UserRole.FINANCE_ADMIN),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await marketplaceService.adminProcessRefundRequest(
        getActor(req),
        req.params.refundId as string,
        req.body
      );
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);

adminMarketplaceRouter.post(
  '/settlements/release-mature',
  authenticateToken,
  requireRole(UserRole.SUPER_ADMIN, UserRole.FINANCE_ADMIN),
  async (_req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await marketplaceService.releaseMatureSettlements();
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);

adminMarketplaceRouter.post(
  '/payout-requests/:payoutId/settle',
  authenticateToken,
  requireRole(UserRole.SUPER_ADMIN, UserRole.FINANCE_ADMIN),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await marketplaceService.adminSettlePayoutRequest(
        getActor(req),
        req.params.payoutId as string,
        req.body
      );
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);

adminMarketplaceRouter.post(
  '/recoveries/:recoveryId/resolve',
  authenticateToken,
  requireRole(UserRole.SUPER_ADMIN, UserRole.FINANCE_ADMIN),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await marketplaceService.adminResolveRecoveryLedger(
        getActor(req),
        req.params.recoveryId as string,
        req.body
      );
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);

adminMarketplaceRouter.post(
  '/disputes/:ticketId/resolve',
  authenticateToken,
  requireRole(UserRole.SUPER_ADMIN, UserRole.OPERATIONS_ADMIN, UserRole.CLINICAL_ADMIN, UserRole.SUPPORT_ADMIN),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await marketplaceService.adminResolveDisputeTicket(
        getActor(req),
        req.params.ticketId as string,
        req.body
      );
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);

adminMarketplaceRouter.get(
  '/overview',
  authenticateToken,
  requireRole(...ALL_ADMIN_ROLES),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const overview = await marketplaceService.getAdminMarketplaceOverview(getActor(req));
      sendSuccess(res, overview, 200);
    } catch (err) {
      next(err);
    }
  }
);

// ============================================================================
// 4. WEBHOOK MARKETPLACE ROUTER (/api/v1/webhooks/marketplace)
// ============================================================================
export const webhookMarketplaceRouter = Router();

webhookMarketplaceRouter.post(
  '/payments',
  async (req: AuthenticatedRequest & { rawBodyBuffer?: Buffer }, res: Response, next: NextFunction) => {
    try {
      const rawBodyBuffer =
        req.rawBodyBuffer ?? Buffer.from(JSON.stringify(req.body ?? {}), 'utf8');
      const signatureHeader =
        req.header('X-Webhook-Signature') ??
        req.header('X-Razorpay-Signature') ??
        '';
      const timestampHeader =
        req.header('X-Webhook-Timestamp') ?? '';
      const providerCodeHeader =
        req.header('X-Webhook-Provider') ?? undefined;

      const result = await marketplaceService.processPaymentWebhook({
        rawBodyBuffer,
        signatureHeader,
        timestampHeader,
        providerCodeHeader,
        parsedPayload: req.body,
      });
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);
