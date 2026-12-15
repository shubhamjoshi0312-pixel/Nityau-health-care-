import {
  AuditAction,
  CommissionScopeType,
  ConsentPurpose,
  DisputeTicketStatus,
  MarketplaceBookingStatus,
  MarketplacePaymentStatus,
  MarketplaceRefundStatus,
  MarketplaceSettlementStatus,
  PartnerCategory,
  PartnerRecoveryStatus,
  PartnerVerificationStatus,
  PaymentChannelType,
  PaymentLedgerEntryType,
  PaymentVerificationStatus,
  PayoutAccountVerificationStatus,
  PayoutMethodType,
  PayoutRequestStatus,
  RecoveryDeductionMethod,
  RefundAllocationMode,
  ReserveLedgerEntryType,
  ServiceApprovalStatus,
  ServiceDeliveryMode,
} from '@prisma/client';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { assertActivePatientConsent } from '../../common/middleware/consent.middleware.js';
import { auditService } from '../../common/services/audit.service.js';
import { UserRole } from '../../common/types/roles.enum.js';
import { LAB_TEST_MASTER_CATALOG, findLabMasterTest } from './lab-test-master-catalog.js';
import { LAB_MASTER_CATEGORIES, LAB_MASTER_TEST_LIBRARY, getLabMasterTestByCode, searchLabMasterTestLibrary, toPatientSafeLabMasterTest } from './lab-master-library.js';

const LabTestSelectionStatus = {
  DRAFT: 'DRAFT',
  READY_FOR_REVIEW: 'READY_FOR_REVIEW',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
} as const;
import {
  decryptFieldAes256Gcm,
  encryptFieldAes256Gcm,
  generateSixDigitOtp,
  hashCompletionOtpHmac,
  hashDeterministicSha256,
  maskAccountDestination,
  maskLicenseNumber,
  verifyCompletionOtpHmac,
  verifyWebhookHmacSignature,
} from '../../common/utils/crypto.util.js';
import {
  isPrismaForeignKeyConstraintError,
  isPrismaUniqueConstraintError,
  prisma,
  runSerializableTransaction,
  type DatabaseClient,
} from '../../database/prisma.js';
import {
  adminApproveServiceCatalogSchema,
  adminReviewLabTestSelectionSchema,
  labMasterTestSearchQuerySchema,
  saveLabClinicalReviewSchema,
  selectLabMasterTestSchema,
  updateLabMasterTestSchema,
  adminProcessRefundSchema,
  adminResolveDisputeTicketSchema,
  adminResolveRecoverySchema,
  adminResolveUnresponsiveCompletionSchema,
  adminSettlePayoutRequestSchema,
  adminVerifyPartnerProfileSchema,
  adminVerifyPaymentSchema,
  adminVerifyPayoutAccountSchema,
  cancelMarketplaceBookingSchema,
  createAvailabilitySlotSchema,
  createDisputeTicketSchema,
  createMarketplaceBookingSchema,
  createPartnerServiceCatalogSchema,
  createLabTestSelectionSchema,
  updateLabTestSelectionSchema,
  createPayoutAccountSchema,
  createPayoutRequestSchema,
  createRefundRequestSchema,
  partnerDisputeRecoverySchema,
  partnerRespondBookingSchema,
  patientConfirmCompletionSchema,
  paymentWebhookPayloadSchema,
  publicCatalogSearchQuerySchema,
  registerPartnerProfileSchema,
  rescheduleMarketplaceBookingSchema,
  submitBookingPaymentSchema,
  topUpRefundReserveSchema,
  updateAvailabilitySlotSchema,
  updatePartnerProfileSchema,
  updatePartnerServiceCatalogSchema,
  upsertCommissionConfigSchema,
} from './marketplace.schemas.js';
import {
  ACTIVE_CAPACITY_BOOKING_STATUSES,
  FACILITY_PARTNER_CATEGORIES,
  INDIVIDUAL_PRACTITIONER_CATEGORIES,
  LockLevel,
  LockOrderTracker,
  PARTNER_USER_ROLES,
  SLOT_RELEASE_TERMINAL_STATUSES,
  USER_ROLE_TO_PARTNER_CATEGORY,
  type CommissionBreakdown,
  type LockAcquisitionStep,
  type RefundSplitComputation,
} from './marketplace.types.js';

const DUAL_CONTROL_HIGH_VALUE_THRESHOLD_PAISE = 500_000; // ₹5,000
const DUAL_CONTROL_RESERVE_TOPUP_THRESHOLD_PAISE = 10_000_000; // ₹1,00,000
const UNRESPONSIVE_PATIENT_ESCALATION_MS = 48 * 60 * 60 * 1000; // 48 hours
const DISPUTE_HOLD_WINDOW_MS = 24 * 60 * 60 * 1000; // 24 hours
const BOOKING_PAYMENT_EXPIRY_MS = 15 * 60 * 1000; // 15 minutes
const COMPLETION_OTP_EXPIRY_MS = 30 * 60 * 1000; // 30 minutes
const COMPLETION_OTP_LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes
const MAX_OTP_FAILED_ATTEMPTS = 5;

function parseZodOrThrow<T>(schema: { safeParse: (data: unknown) => any }, payload: unknown): T {
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    throw new AppError(parsed.error.issues.map((i: any) => i.message).join('; '), 400, ErrorCodes.VALIDATION_ERROR);
  }
  return parsed.data as T;
}

export class MarketplaceService {
  private lastLockTrace: LockAcquisitionStep[] = [];

  getLastLockOrderTrace(): LockAcquisitionStep[] {
    return [...this.lastLockTrace];
  }

  private recordLockTrace(tracker: LockOrderTracker): void {
    this.lastLockTrace = tracker.getTrace();
  }

  // ==========================================================================
  // 1. PURE INTEGER-PAISE COMMISSION & REFUND MATHEMATICS (FLOOR BIGINT)
  // ==========================================================================

  /**
   * Resolves the 4-tier commission configuration precedence:
   * 1. SERVICE_OVERRIDE -> 2. PARTNER_OVERRIDE -> 3. CATEGORY_OVERRIDE -> 4. GLOBAL_DEFAULT (500 bps = 5%)
   */
  async resolveEffectiveCommissionConfig(
    tx: DatabaseClient,
    params: {
      serviceCatalogId: string;
      partnerProfileId: string;
      partnerCategory: PartnerCategory;
      adminFallbackUserId: string;
    }
  ): Promise<Record<string, any>> {
    const serviceOverride = await tx.platformCommissionConfig.findFirst({
      where: {
        scopeType: CommissionScopeType.SERVICE_OVERRIDE,
        serviceCatalogId: params.serviceCatalogId,
        isActive: true,
      },
    });
    if (serviceOverride) return serviceOverride;

    const partnerOverride = await tx.platformCommissionConfig.findFirst({
      where: {
        scopeType: CommissionScopeType.PARTNER_OVERRIDE,
        partnerProfileId: params.partnerProfileId,
        isActive: true,
      },
    });
    if (partnerOverride) return partnerOverride;

    const categoryOverride = await tx.platformCommissionConfig.findFirst({
      where: {
        scopeType: CommissionScopeType.CATEGORY_OVERRIDE,
        partnerCategory: params.partnerCategory,
        isActive: true,
      },
    });
    if (categoryOverride) return categoryOverride;

    let globalDefault = await tx.platformCommissionConfig.findFirst({
      where: {
        scopeType: CommissionScopeType.GLOBAL_DEFAULT,
        isActive: true,
      },
    });
    if (!globalDefault) {
      globalDefault = await tx.platformCommissionConfig.create({
        data: {
          scopeType: CommissionScopeType.GLOBAL_DEFAULT,
          commissionBasisPoints: 500,
          homeVisitFeeCommissionBps: 500,
          isActive: true,
          configuredByAdminUserId: params.adminFallbackUserId,
          reason: 'Bootstrap approved 5% platform default commission (500 bps)',
        },
      });
    }
    return globalDefault;
  }

  computeBookingCommissionBreakdown(params: {
    commissionConfig: Record<string, any>;
    quotedBasePricePaise: number;
    quotedHomeVisitFeePaise: number;
  }): CommissionBreakdown {
    const baseBig = BigInt(params.quotedBasePricePaise);
    const homeBig = BigInt(params.quotedHomeVisitFeePaise);
    const serviceBpsBig = BigInt(params.commissionConfig.commissionBasisPoints);
    const homeBpsBig = BigInt(params.commissionConfig.homeVisitFeeCommissionBps);

    const platformServiceCommissionPaise = Number((baseBig * serviceBpsBig) / 10000n);
    const platformHomeVisitCommissionPaise = Number((homeBig * homeBpsBig) / 10000n);
    const platformCommissionPaise =
      platformServiceCommissionPaise + platformHomeVisitCommissionPaise;

    const partnerServiceSharePaise =
      params.quotedBasePricePaise - platformServiceCommissionPaise;
    const partnerHomeVisitSharePaise =
      params.quotedHomeVisitFeePaise - platformHomeVisitCommissionPaise;
    const partnerNetPayablePaise = partnerServiceSharePaise + partnerHomeVisitSharePaise;
    const grossTotalAmountPaise =
      params.quotedBasePricePaise + params.quotedHomeVisitFeePaise;

    return {
      appliedCommissionConfigId: params.commissionConfig.id,
      scopeType: params.commissionConfig.scopeType,
      appliedCommissionBps: params.commissionConfig.commissionBasisPoints,
      appliedHomeVisitCommissionBps: params.commissionConfig.homeVisitFeeCommissionBps,
      quotedBasePricePaise: params.quotedBasePricePaise,
      quotedHomeVisitFeePaise: params.quotedHomeVisitFeePaise,
      grossTotalAmountPaise,
      platformServiceCommissionPaise,
      platformHomeVisitCommissionPaise,
      platformCommissionPaise,
      partnerServiceSharePaise,
      partnerHomeVisitSharePaise,
      partnerNetPayablePaise,
    };
  }

  /**
   * Computes exact integer-paise refund split for both PROPORTIONAL and Component-Specific
   * (SERVICE_ONLY, HOME_VISIT_ONLY, EXPLICIT_SPLIT) modes with final-refund remainder absorption.
   */
  computeRefundSplit(params: {
    booking: Record<string, any>;
    approvedAmountPaise: number;
    allocationMode: RefundAllocationMode;
    explicitServiceGrossRefundPaise?: number;
    explicitHomeVisitGrossRefundPaise?: number;
  }): RefundSplitComputation {
    const b = params.booking;
    const remainingGross = b.grossTotalAmountPaise - b.refundedGrossAmountPaise;
    const remainingServiceGross = b.quotedBasePricePaise - b.refundedServiceGrossPaise;
    const remainingHomeVisitGross = b.quotedHomeVisitFeePaise - b.refundedHomeVisitGrossPaise;
    const remainingCommission = b.platformCommissionPaise - b.refundedCommissionPaise;
    const remainingPartner = b.partnerNetPayablePaise - b.refundedPartnerAmountPaise;

    if (params.approvedAmountPaise <= 0 || params.approvedAmountPaise > remainingGross) {
      throw new AppError(`Refund amount (${params.approvedAmountPaise} paise) exceeds remaining refundable booking balance (${remainingGross} paise)`, 400, ErrorCodes.VALIDATION_ERROR);
    }

    const isFullRefund = params.approvedAmountPaise === remainingGross;
    let serviceGrossRefundedPaise = 0;
    let homeVisitGrossRefundedPaise = 0;
    let commissionReversedPaise = 0;
    let partnerPayableReducedPaise = 0;

    if (params.allocationMode === RefundAllocationMode.PROPORTIONAL) {
      if (isFullRefund) {
        serviceGrossRefundedPaise = remainingServiceGross;
        homeVisitGrossRefundedPaise = remainingHomeVisitGross;
        commissionReversedPaise = remainingCommission;
        partnerPayableReducedPaise = remainingPartner;
      } else {
        serviceGrossRefundedPaise = Number(
          (BigInt(params.approvedAmountPaise) * BigInt(remainingServiceGross)) /
            BigInt(remainingGross)
        );
        if (serviceGrossRefundedPaise > remainingServiceGross) {
          serviceGrossRefundedPaise = remainingServiceGross;
        }
        homeVisitGrossRefundedPaise = params.approvedAmountPaise - serviceGrossRefundedPaise;
        if (homeVisitGrossRefundedPaise > remainingHomeVisitGross) {
          homeVisitGrossRefundedPaise = remainingHomeVisitGross;
          serviceGrossRefundedPaise = params.approvedAmountPaise - homeVisitGrossRefundedPaise;
        }

        // Exact proportional FLOOR formula against original booking commission or remaining pool
        commissionReversedPaise = Number(
          (BigInt(params.approvedAmountPaise) * BigInt(b.platformCommissionPaise)) /
            BigInt(b.grossTotalAmountPaise)
        );
        if (commissionReversedPaise > remainingCommission) {
          commissionReversedPaise = remainingCommission;
        }
        partnerPayableReducedPaise = params.approvedAmountPaise - commissionReversedPaise;
        if (partnerPayableReducedPaise > remainingPartner) {
          partnerPayableReducedPaise = remainingPartner;
          commissionReversedPaise = params.approvedAmountPaise - partnerPayableReducedPaise;
        }
      }
    } else {
      if (params.allocationMode === RefundAllocationMode.SERVICE_ONLY) {
        serviceGrossRefundedPaise = params.approvedAmountPaise;
        homeVisitGrossRefundedPaise = 0;
      } else if (params.allocationMode === RefundAllocationMode.HOME_VISIT_ONLY) {
        serviceGrossRefundedPaise = 0;
        homeVisitGrossRefundedPaise = params.approvedAmountPaise;
      } else if (params.allocationMode === RefundAllocationMode.EXPLICIT_SPLIT) {
        serviceGrossRefundedPaise = params.explicitServiceGrossRefundPaise ?? 0;
        homeVisitGrossRefundedPaise = params.explicitHomeVisitGrossRefundPaise ?? 0;
        if (
          serviceGrossRefundedPaise + homeVisitGrossRefundedPaise !==
          params.approvedAmountPaise
        ) {
          throw new AppError('EXPLICIT_SPLIT requires explicitServiceGrossRefundPaise + explicitHomeVisitGrossRefundPaise === approvedAmountPaise', 400, ErrorCodes.VALIDATION_ERROR);
        }
      }

      if (serviceGrossRefundedPaise > remainingServiceGross) {
        throw new AppError(`Service component refund (${serviceGrossRefundedPaise}) exceeds remaining service balance (${remainingServiceGross})`, 400, ErrorCodes.VALIDATION_ERROR);
      }
      if (homeVisitGrossRefundedPaise > remainingHomeVisitGross) {
        throw new AppError(`Home-visit component refund (${homeVisitGrossRefundedPaise}) exceeds remaining home-visit balance (${remainingHomeVisitGross})`, 400, ErrorCodes.VALIDATION_ERROR);
      }

      if (isFullRefund) {
        commissionReversedPaise = remainingCommission;
        partnerPayableReducedPaise = remainingPartner;
      } else {
        const serviceCommRev =
          b.quotedBasePricePaise > 0
            ? Number(
                (BigInt(serviceGrossRefundedPaise) *
                  BigInt(b.platformServiceCommissionPaise)) /
                  BigInt(b.quotedBasePricePaise)
              )
            : 0;
        const homeCommRev =
          b.quotedHomeVisitFeePaise > 0
            ? Number(
                (BigInt(homeVisitGrossRefundedPaise) *
                  BigInt(b.platformHomeVisitCommissionPaise)) /
                  BigInt(b.quotedHomeVisitFeePaise)
              )
            : 0;
        commissionReversedPaise = Math.min(remainingCommission, serviceCommRev + homeCommRev);
        partnerPayableReducedPaise = params.approvedAmountPaise - commissionReversedPaise;
        if (partnerPayableReducedPaise > remainingPartner) {
          partnerPayableReducedPaise = remainingPartner;
          commissionReversedPaise = params.approvedAmountPaise - partnerPayableReducedPaise;
        }
      }
    }

    return {
      allocationMode: params.allocationMode,
      approvedAmountPaise: params.approvedAmountPaise,
      serviceGrossRefundedPaise,
      homeVisitGrossRefundedPaise,
      commissionReversedPaise,
      partnerPayableReducedPaise,
      newTotalRefundedGrossPaise: b.refundedGrossAmountPaise + params.approvedAmountPaise,
      newTotalRefundedServiceGrossPaise:
        b.refundedServiceGrossPaise + serviceGrossRefundedPaise,
      newTotalRefundedHomeVisitGrossPaise:
        b.refundedHomeVisitGrossPaise + homeVisitGrossRefundedPaise,
      newTotalRefundedCommissionPaise: b.refundedCommissionPaise + commissionReversedPaise,
      newTotalRefundedPartnerPaise: b.refundedPartnerAmountPaise + partnerPayableReducedPaise,
      isFullRefund,
    };
  }

  // ==========================================================================
  // 2. SWEEP-LINE PEAK CONCURRENCY CHECK
  // ==========================================================================

  /**
   * Computes peak simultaneous bookings across any point t in [windowStart, windowEnd).
   * Start events (+1) are processed after end events (-1) at identical timestamps for half-open [start, end).
   */
  computePeakPointInTimeConcurrency(
    intervals: Array<{ startDateTime: Date; endDateTime: Date }>,
    candidate: { startDateTime: Date; endDateTime: Date }
  ): number {
    const cStart = candidate.startDateTime.getTime();
    const cEnd = candidate.endDateTime.getTime();

    const overlapping = intervals.filter((iv) => {
      const s = new Date(iv.startDateTime).getTime();
      const e = new Date(iv.endDateTime).getTime();
      return s < cEnd && cStart < e;
    });

    const events: Array<{ time: number; delta: number }> = [
      { time: cStart, delta: +1 },
      { time: cEnd, delta: -1 },
    ];
    for (const iv of overlapping) {
      events.push({ time: new Date(iv.startDateTime).getTime(), delta: +1 });
      events.push({ time: new Date(iv.endDateTime).getTime(), delta: -1 });
    }

    events.sort((a, b) => {
      if (a.time !== b.time) return a.time - b.time;
      return a.delta - b.delta; // -1 before +1 for half-open [start, end)
    });

    let active = 0;
    let peak = 0;
    for (const ev of events) {
      active += ev.delta;
      if (active > peak) {
        peak = active;
      }
    }
    return peak;
  }

  // ==========================================================================
  // 3. SANITIZATION & CLINICAL FIREWALL HELPERS
  // ==========================================================================

  private sanitizePartnerProfile(profile: Record<string, any>, viewerRole?: UserRole) {
    const out: Record<string, any> = {
      id: profile.id,
      userId: profile.userId,
      partnerCategory: profile.partnerCategory,
      displayName: profile.displayName,
      legalBusinessName: profile.legalBusinessName,
      licenseNumberMasked: profile.licenseNumberMasked,
      licenseAuthority: profile.licenseAuthority,
      licenseExpiryDate:
        profile.licenseExpiryDate instanceof Date
          ? profile.licenseExpiryDate.toISOString()
          : profile.licenseExpiryDate,
      qualificationSummary: profile.qualificationSummary,
      yearsOfExperience: profile.yearsOfExperience,
      serviceCity: profile.serviceCity,
      servicePincode: profile.servicePincode,
      serviceRadiusKm: profile.serviceRadiusKm,
      verificationStatus: profile.verificationStatus,
      verifiedByAdminUserId: profile.verifiedByAdminUserId,
      verifiedAt:
        profile.verifiedAt instanceof Date ? profile.verifiedAt.toISOString() : profile.verifiedAt,
      rejectionReason: profile.rejectionReason,
      isPubliclyListed: profile.isPubliclyListed,
      isAcceptingBookings: profile.isAcceptingBookings,
      createdAt:
        profile.createdAt instanceof Date ? profile.createdAt.toISOString() : profile.createdAt,
      updatedAt:
        profile.updatedAt instanceof Date ? profile.updatedAt.toISOString() : profile.updatedAt,
    };

    if (
      viewerRole &&
      viewerRole !== UserRole.FINANCE_ADMIN &&
      profile.clinicAddressEncrypted
    ) {
      try {
        out.clinicAddress = decryptFieldAes256Gcm(profile.clinicAddressEncrypted);
      } catch {
        out.clinicAddress = null;
      }
    }
    return out;
  }

  private sanitizePayoutAccount(account: Record<string, any>) {
    return {
      id: account.id,
      partnerProfileId: account.partnerProfileId,
      payoutMethod: account.payoutMethod,
      beneficiaryName: account.beneficiaryName,
      maskedDestination: account.maskedDestination,
      verificationStatus: account.verificationStatus,
      verifiedByAdminUserId: account.verifiedByAdminUserId,
      verifiedAt:
        account.verifiedAt instanceof Date ? account.verifiedAt.toISOString() : account.verifiedAt,
      isActive: account.isActive,
      createdAt:
        account.createdAt instanceof Date ? account.createdAt.toISOString() : account.createdAt,
      updatedAt:
        account.updatedAt instanceof Date ? account.updatedAt.toISOString() : account.updatedAt,
    };
  }

  private sanitizeBooking(
    booking: Record<string, any>,
    options: { viewerRole: UserRole; isPatientOwner?: boolean }
  ) {
    const isFinanceAdmin = options.viewerRole === UserRole.FINANCE_ADMIN;
    const out: Record<string, any> = {
      id: booking.id,
      idempotencyKey: booking.idempotencyKey,
      patientId: booking.patientId,
      bookedByUserId: booking.bookedByUserId,
      consentId: booking.consentId,
      partnerProfileId: booking.partnerProfileId,
      partnerCategorySnapshot: booking.partnerCategorySnapshot,
      serviceCatalogId: booking.serviceCatalogId,
      availabilitySlotId: booking.availabilitySlotId,
      deliveryMode: booking.deliveryMode,
      startDateTime:
        booking.startDateTime instanceof Date
          ? booking.startDateTime.toISOString()
          : booking.startDateTime,
      endDateTime:
        booking.endDateTime instanceof Date
          ? booking.endDateTime.toISOString()
          : booking.endDateTime,
      quotedBasePricePaise: booking.quotedBasePricePaise,
      quotedHomeVisitFeePaise: booking.quotedHomeVisitFeePaise,
      grossTotalAmountPaise: booking.grossTotalAmountPaise,
      appliedCommissionConfigId: booking.appliedCommissionConfigId,
      appliedCommissionBps: booking.appliedCommissionBps,
      appliedHomeVisitCommissionBps: booking.appliedHomeVisitCommissionBps,
      platformServiceCommissionPaise: booking.platformServiceCommissionPaise,
      platformHomeVisitCommissionPaise: booking.platformHomeVisitCommissionPaise,
      platformCommissionPaise: booking.platformCommissionPaise,
      partnerServiceSharePaise: booking.partnerServiceSharePaise,
      partnerHomeVisitSharePaise: booking.partnerHomeVisitSharePaise,
      partnerNetPayablePaise: booking.partnerNetPayablePaise,
      refundedGrossAmountPaise: booking.refundedGrossAmountPaise,
      refundedServiceGrossPaise: booking.refundedServiceGrossPaise,
      refundedHomeVisitGrossPaise: booking.refundedHomeVisitGrossPaise,
      refundedCommissionPaise: booking.refundedCommissionPaise,
      refundedPartnerAmountPaise: booking.refundedPartnerAmountPaise,
      bookingStatus: booking.bookingStatus,
      paymentStatus: booking.paymentStatus,
      refundStatus: booking.refundStatus,
      settlementStatus: booking.settlementStatus,
      continuityHandoverRequired: booking.continuityHandoverRequired,
      paymentExpiresAt:
        booking.paymentExpiresAt instanceof Date
          ? booking.paymentExpiresAt.toISOString()
          : booking.paymentExpiresAt,
      partnerAcceptedAt:
        booking.partnerAcceptedAt instanceof Date
          ? booking.partnerAcceptedAt.toISOString()
          : booking.partnerAcceptedAt,
      serviceStartedAt:
        booking.serviceStartedAt instanceof Date
          ? booking.serviceStartedAt.toISOString()
          : booking.serviceStartedAt,
      providerCompletedAt:
        booking.providerCompletedAt instanceof Date
          ? booking.providerCompletedAt.toISOString()
          : booking.providerCompletedAt,
      patientConfirmedCompletedAt:
        booking.patientConfirmedCompletedAt instanceof Date
          ? booking.patientConfirmedCompletedAt.toISOString()
          : booking.patientConfirmedCompletedAt,
      completionConfirmationChannel: booking.completionConfirmationChannel,
      unresponsiveEscalatedAt:
        booking.unresponsiveEscalatedAt instanceof Date
          ? booking.unresponsiveEscalatedAt.toISOString()
          : booking.unresponsiveEscalatedAt,
      adminCompletionReviewedByUserId: booking.adminCompletionReviewedByUserId,
      adminCompletionSecondApproverUserId: booking.adminCompletionSecondApproverUserId,
      adminCompletionReviewedAt:
        booking.adminCompletionReviewedAt instanceof Date
          ? booking.adminCompletionReviewedAt.toISOString()
          : booking.adminCompletionReviewedAt,
      adminCompletionReviewReason: booking.adminCompletionReviewReason,
      disputeWindowEndsAt:
        booking.disputeWindowEndsAt instanceof Date
          ? booking.disputeWindowEndsAt.toISOString()
          : booking.disputeWindowEndsAt,
      cancelledAt:
        booking.cancelledAt instanceof Date
          ? booking.cancelledAt.toISOString()
          : booking.cancelledAt,
      cancelledByUserId: booking.cancelledByUserId,
      cancellationReason: booking.cancellationReason,
      createdAt:
        booking.createdAt instanceof Date ? booking.createdAt.toISOString() : booking.createdAt,
      updatedAt:
        booking.updatedAt instanceof Date ? booking.updatedAt.toISOString() : booking.updatedAt,
    };

    // FINANCE_ADMIN clinical data firewall: never expose decrypted clinical notes or patient address
    if (!isFinanceAdmin) {
      if (booking.patientAddressEncrypted) {
        try {
          out.patientAddress = decryptFieldAes256Gcm(booking.patientAddressEncrypted);
        } catch {
          out.patientAddress = null;
        }
      } else {
        out.patientAddress = null;
      }

      if (booking.clinicalNotesEncrypted) {
        try {
          out.clinicalNotes = decryptFieldAes256Gcm(booking.clinicalNotesEncrypted);
        } catch {
          out.clinicalNotes = null;
        }
      } else {
        out.clinicalNotes = null;
      }
    }

    // Only the authenticated patient owner can see their active completion OTP
    if (options.isPatientOwner && booking.completionOtpCiphertext) {
      try {
        const decryptedOtp = decryptFieldAes256Gcm(booking.completionOtpCiphertext);
        out.patientCompletionOtp = decryptedOtp;
        out.completionOtpForPatient = decryptedOtp;
      } catch {
        out.patientCompletionOtp = null;
        out.completionOtpForPatient = null;
      }
    }

    return out;
  }

  /**
   * Partner views may include patient address/clinical notes only while the
   * patient has active MARKETPLACE_SERVICE_DELIVERY consent. Re-check on every
   * response so consent withdrawal takes effect without waiting for token expiry.
   */
  private async sanitizePartnerBooking(
    booking: Record<string, any>,
    viewerRole: UserRole
  ) {
    const sanitized = this.sanitizeBooking(booking, {
      viewerRole,
      isPatientOwner: false,
    });
    const consent = await prisma.patientConsent.findUnique({
      where: {
        patientUserId_purpose: {
          patientUserId: booking.bookedByUserId,
          purpose: ConsentPurpose.MARKETPLACE_SERVICE_DELIVERY,
        },
      },
    });
    if (!consent?.isGranted) {
      delete sanitized.patientAddress;
      delete sanitized.clinicalNotes;
    }
    return sanitized;
  }

  // ==========================================================================
  // 4. PARTNER ONBOARDING, VERIFICATION & PAYOUT ACCOUNTS
  // ==========================================================================

  async registerPartnerProfile(
    actor: { userId: string; role: UserRole },
    rawPayload: unknown
  ) {
    if (!PARTNER_USER_ROLES.has(actor.role)) {
      throw new AppError(`Role ${actor.role} is not eligible to register a Partner Service Marketplace profile`, 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
    }
    const input = parseZodOrThrow<ReturnType<typeof registerPartnerProfileSchema.parse>>(
      registerPartnerProfileSchema,
      rawPayload
    );
    const partnerCategory = USER_ROLE_TO_PARTNER_CATEGORY[actor.role];
    const expiryDate = new Date(input.licenseExpiryDate);
    if (expiryDate.getTime() <= Date.now()) {
      throw new AppError('Professional license expiry date must be in the future', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const licenseHash = hashDeterministicSha256(input.registrationNumber, 'partner-license-v1');
    const licenseMasked = maskLicenseNumber(input.registrationNumber);
    const registrationEncrypted = encryptFieldAes256Gcm(input.registrationNumber);
    const clinicEncrypted = input.clinicAddress
      ? encryptFieldAes256Gcm(input.clinicAddress)
      : null;

    const tracker = new LockOrderTracker();
    try {
      const created = await runSerializableTransaction(async (tx) => {
        tracker.acquire(LockLevel.L1_USER, 'User', actor.userId);
        const existingForUser = await tx.partnerProfile.findUnique({
          where: { userId: actor.userId },
        });
        if (existingForUser) {
          throw new AppError('Partner profile already exists for this user account', 409, ErrorCodes.CONFLICT);
        }

        const profile = await tx.partnerProfile.create({
          data: {
            userId: actor.userId,
            partnerCategory,
            displayName: input.displayName,
            legalBusinessName: input.legalBusinessName ?? null,
            registrationNumberEncrypted: registrationEncrypted,
            licenseNumberHash: licenseHash,
            licenseNumberMasked: licenseMasked,
            licenseAuthority: input.licenseAuthority,
            licenseExpiryDate: expiryDate,
            qualificationSummary: input.qualificationSummary,
            yearsOfExperience: input.yearsOfExperience,
            serviceCity: input.serviceCity,
            servicePincode: input.servicePincode,
            serviceRadiusKm: input.serviceRadiusKm,
            clinicAddressEncrypted: clinicEncrypted,
            verificationStatus: input.submitForVerification
              ? PartnerVerificationStatus.PENDING_ADMIN_REVIEW
              : PartnerVerificationStatus.DRAFT,
            isPubliclyListed: false,
            isAcceptingBookings: false,
          },
        });
        tracker.acquire(LockLevel.L4_PARTNER_PROFILE, 'PartnerProfile', profile.id);

        await auditService.record(
          {
            actorId: actor.userId,
            action: AuditAction.PARTNER_PROFILE_REGISTERED,
            resourceType: 'PartnerProfile',
            resourceId: profile.id,
            details: {
              partnerCategory,
              verificationStatus: profile.verificationStatus,
              licenseNumberMasked: licenseMasked,
              serviceCity: input.serviceCity,
              servicePincode: input.servicePincode,
            },
          },
          tx
        );

        return profile;
      });
      this.recordLockTrace(tracker);
      return this.sanitizePartnerProfile(created, actor.role);
    } catch (err) {
      if (isPrismaUniqueConstraintError(err)) {
        throw new AppError('Duplicate partner profile or professional license registration number', 409, ErrorCodes.CONFLICT);
      }
      throw err;
    }
  }

  async getOwnPartnerProfile(actor: { userId: string; role: UserRole }) {
    const profile = await prisma.partnerProfile.findUnique({
      where: { userId: actor.userId },
    });
    if (!profile) {
      throw new AppError('Partner profile not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
    }
    return this.sanitizePartnerProfile(profile, actor.role);
  }


  private async getOwnLabPartnerProfile(actor: { userId: string; role: UserRole }) {
    if (actor.role !== UserRole.LAB) {
      throw new AppError('Only laboratory partner accounts can manage lab test selections', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
    }
    const profile = await prisma.partnerProfile.findUnique({ where: { userId: actor.userId } });
    if (!profile || profile.partnerCategory !== PartnerCategory.LABORATORY) {
      throw new AppError('Laboratory partner profile not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
    }
    return profile;
  }


  async listLabClinicalReviewQueue(actor: { userId: string; role: UserRole }) {
    if (actor.role !== UserRole.SUPER_ADMIN && actor.role !== UserRole.CLINICAL_ADMIN) {
      throw new AppError('Only SUPER_ADMIN or CLINICAL_ADMIN can review diagnostic collection SOPs', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
    }
    const reviews = await prisma.labClinicalReview.findMany({
      where: { testCode: { in: LAB_MASTER_TEST_LIBRARY.map((item) => item.testCode) } },
      orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }],
    });
    const byCode = new Map(reviews.map((review: any) => [String(review.testCode).toUpperCase(), review]));
    const items = LAB_MASTER_TEST_LIBRARY.map((masterTest) => {
      const review = byCode.get(masterTest.testCode.toUpperCase()) as any;
      return {
        ...masterTest,
        clinicalReviewStatus: review?.status ?? 'PENDING_CLINICAL_REVIEW',
        specimenGuide: review
          ? {
              status: review.status,
              specimenType: review.specimenType,
              vacutainerOrContainer: review.tubeOrContainer,
              additive: review.additive,
              requiredVolume: review.requiredVolume,
              collectionMethod: review.collectionMethod,
              patientPreparation: review.patientPreparation,
              precautions: review.precautions,
              storageAndTransport: review.storageAndTransport,
              rejectionCriteria: review.rejectionCriteria,
              contraindications: review.contraindications,
              reviewedBy: review.reviewerUserId,
              reviewedAt: review.reviewedAt?.toISOString() ?? null,
              reviewVersion: review.reviewVersion,
              reviewNotes: review.reviewNotes,
              methodNotes: review.methodNotes,
            }
          : masterTest.specimenGuide,
      };
    });
    return {
      totalCount: items.length,
      pendingCount: items.filter((item) => item.clinicalReviewStatus === 'PENDING_CLINICAL_REVIEW').length,
      verifiedCount: items.filter((item) => item.clinicalReviewStatus === 'VERIFIED').length,
      rejectedCount: items.filter((item) => item.clinicalReviewStatus === 'REJECTED').length,
      categories: LAB_MASTER_CATEGORIES,
      items,
    };
  }

  async saveLabClinicalReview(
    actor: { userId: string; role: UserRole },
    testCodeParam: string,
    rawPayload: unknown
  ) {
    if (actor.role !== UserRole.SUPER_ADMIN && actor.role !== UserRole.CLINICAL_ADMIN) {
      throw new AppError('Only SUPER_ADMIN or CLINICAL_ADMIN can approve diagnostic collection SOPs', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
    }
    const testCode = testCodeParam.trim().toUpperCase();
    if (!getLabMasterTestByCode(testCode)) {
      throw new AppError('Diagnostic test code was not found in the central master library', 404, ErrorCodes.RESOURCE_NOT_FOUND);
    }
    const input = parseZodOrThrow<ReturnType<typeof saveLabClinicalReviewSchema.parse>>(
      saveLabClinicalReviewSchema,
      rawPayload
    );
    const reviewInput = input.status === 'REJECTED'
      ? {
          ...input,
          specimenType: null,
          tubeOrContainer: null,
          additive: null,
          requiredVolume: null,
          collectionMethod: null,
          patientPreparation: null,
          precautions: null,
          storageAndTransport: null,
          rejectionCriteria: null,
          contraindications: null,
          methodNotes: input.methodNotes ?? null,
        }
      : input;
    const reviewedAt = new Date();
    return runSerializableTransaction(async (tx) => {
      const review = await tx.labClinicalReview.upsert({
        where: { testCode },
        create: {
          testCode,
          ...reviewInput,
          reviewerUserId: actor.userId,
          reviewedAt,
          reviewVersion: 1,
        },
        update: {
          ...reviewInput,
          reviewerUserId: actor.userId,
          reviewedAt,
          reviewVersion: { increment: 1 },
        },
      });
      await auditService.record({
        actorId: actor.userId,
        action: AuditAction.LAB_CLINICAL_REVIEW_UPDATED,
        resourceType: 'LabClinicalReview',
        resourceId: review.id,
        details: {
          testCode,
          status: review.status,
          reviewVersion: review.reviewVersion,
          reviewerRole: actor.role,
        },
      }, tx);
      return review;
    });
  }

  async listPatientSafeLabMasterTestLibrary(rawQuery: unknown) {
    const query = parseZodOrThrow<ReturnType<typeof labMasterTestSearchQuerySchema.parse>>(
      labMasterTestSearchQuerySchema,
      rawQuery ?? {}
    );
    const result = searchLabMasterTestLibrary(query);
    const reviews = await prisma.labClinicalReview.findMany({
      where: { testCode: { in: result.items.map((item) => item.testCode) } },
    });
    const byCode = new Map(reviews.map((review: any) => [String(review.testCode).toUpperCase(), review]));
    return {
      ...result,
      items: result.items.map((item) => {
        const review = byCode.get(item.testCode.toUpperCase()) as any;
        const merged = review
          ? {
              ...item,
              clinicalReviewStatus: review.status,
              specimenGuide: {
                status: review.status,
                specimenType: review.specimenType,
                vacutainerOrContainer: review.tubeOrContainer,
                additive: review.additive,
                requiredVolume: review.requiredVolume,
                collectionMethod: review.collectionMethod,
                patientPreparation: review.patientPreparation,
                precautions: review.precautions,
                storageAndTransport: review.storageAndTransport,
                rejectionCriteria: review.rejectionCriteria,
                contraindications: review.contraindications,
                reviewedBy: review.reviewerUserId,
                reviewedAt: review.reviewedAt?.toISOString() ?? null,
              },
            }
          : item;
        return toPatientSafeLabMasterTest(merged);
      }),
    };
  }

  async getPartnerLabMasterLibrary(actor: { userId: string; role: UserRole }, rawQuery: unknown) {
    const profile = await this.getOwnLabPartnerProfile(actor);
    const query = parseZodOrThrow<ReturnType<typeof labMasterTestSearchQuerySchema.parse>>(
      labMasterTestSearchQuerySchema,
      rawQuery ?? {}
    );
    const result = searchLabMasterTestLibrary(query);
    const reviews = await prisma.labClinicalReview.findMany({
      where: { testCode: { in: result.items.map((item) => item.testCode) } },
    });
    const byCode = new Map(reviews.map((review: any) => [String(review.testCode).toUpperCase(), review]));
    const ownServices = await prisma.partnerServiceCatalog.findMany({
      where: { partnerProfileId: profile.id },
    });
    const legacySelections = await prisma.partnerLabTestSelection.findMany({
      where: { partnerProfileId: profile.id },
    });
    const legacySelectionByCode = new Map<string, Record<string, any>>(
      legacySelections.map((selection: any) => [String(selection.serviceCode).toUpperCase(), selection])
    );
    const ownServiceByCode = new Map<string, Record<string, any>>(
      ownServices.map((service: any) => [String(service.serviceCode).toUpperCase(), service])
    );
    return {
      partnerProfileId: profile.id,
      partnerVerificationStatus: profile.verificationStatus,
      categories: result.categories,
      totalMasterTestsCount: result.totalCount,
      selectedByLabCount: new Set([
        ...ownServices
          .filter((service: any) => getLabMasterTestByCode(String(service.serviceCode)))
          .map((service: any) => String(service.serviceCode).toUpperCase()),
        ...legacySelections
          .filter((selection: any) => selection.status !== LabTestSelectionStatus.REJECTED)
          .filter((selection: any) => getLabMasterTestByCode(String(selection.serviceCode)))
          .map((selection: any) => String(selection.serviceCode).toUpperCase()),
      ]).size,
      items: result.items.map((item) => {
        const review = byCode.get(item.testCode.toUpperCase()) as any;
        const configured = ownServiceByCode.get(item.testCode.toUpperCase()) ?? null;
        const legacy = legacySelectionByCode.get(item.testCode.toUpperCase()) ?? null;
        return {
          legacySelection: legacy
            ? {
                id: legacy.id,
                status: legacy.status,
                basePricePaise: legacy.basePricePaise ?? null,
                durationMinutes: legacy.durationMinutes ?? null,
                rejectionReason: legacy.rejectionReason ?? null,
              }
            : null,
          ...(review
            ? {
                ...item,
                clinicalReviewStatus: review.status,
                specimenGuide: {
                  status: review.status,
                  specimenType: review.specimenType,
                  vacutainerOrContainer: review.tubeOrContainer,
                  additive: review.additive,
                  requiredVolume: review.requiredVolume,
                  collectionMethod: review.collectionMethod,
                  patientPreparation: review.patientPreparation,
                  precautions: review.precautions,
                  storageAndTransport: review.storageAndTransport,
                  rejectionCriteria: review.rejectionCriteria,
                  contraindications: review.contraindications,
                  reviewedBy: review.reviewerUserId,
                  reviewedAt: review.reviewedAt?.toISOString() ?? null,
                  reviewVersion: review.reviewVersion,
                  reviewNotes: review.reviewNotes,
                  methodNotes: review.methodNotes,
                },
              }
            : item),
          labConfiguration: configured
            ? {
                serviceCatalogId: configured.id,
                isSelectedByLab: true,
                isEnabled: Boolean(configured.isActive),
                basePricePaise: configured.basePricePaise,
                homeVisitFeePaise: configured.homeVisitFeePaise,
                homeCollectionAvailable: Boolean(configured.homeCollectionAvailable),
                centerVisitAvailable: Boolean(configured.centerVisitAvailable),
                deliveryMode: configured.deliveryMode,
                durationMinutes: configured.durationMinutes,
                preparationInstructions: configured.preparationInstructions,
                approvalStatus: configured.approvalStatus,
                rejectionReason: configured.rejectionReason ?? null,
                updatedAt: configured.updatedAt,
              }
            : null,
        };
      }),
    };
  }

  async selectLabMasterTestForPartner(
    actor: { userId: string; role: UserRole },
    rawPayload: unknown
  ) {
    if (actor.role !== UserRole.LAB && actor.role !== UserRole.HOSPITAL) {
      throw new AppError(
        'Only LABORATORY or HOSPITAL partners can configure diagnostic tests from the Master Test Library',
        403,
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }

    const input = parseZodOrThrow<ReturnType<typeof selectLabMasterTestSchema.parse>>(
      selectLabMasterTestSchema,
      rawPayload
    );

    const masterTest = getLabMasterTestByCode(input.testCode);
    if (!masterTest) {
      throw new AppError(
        `Diagnostic test code ${input.testCode} was not found in the Central Lab Master Test Library`,
        404,
        ErrorCodes.RESOURCE_NOT_FOUND
      );
    }

    if (input.homeCollectionAvailable && !masterTest.homeCollectionSupported) {
      throw new AppError(
        `Test ${masterTest.testCode} (${masterTest.englishName}) requires clinical facility collection and cannot be configured for home sample collection`,
        400,
        ErrorCodes.VALIDATION_ERROR
      );
    }

    if (!input.homeCollectionAvailable && !input.centerVisitAvailable) {
      throw new AppError('At least one fulfillment option must be enabled', 400, ErrorCodes.VALIDATION_ERROR);
    }
    const deliveryMode = input.homeCollectionAvailable
      ? ServiceDeliveryMode.SAMPLE_PICKUP
      : ServiceDeliveryMode.CLINIC_OR_FACILITY;

    const effectiveHomeVisitFeePaise = input.homeCollectionAvailable
      ? input.homeVisitFeePaise
      : 0;
    const turnaroundHours = input.turnaroundHours ?? masterTest.defaultTurnaroundHours;
    const durationMinutes = input.durationMinutes ?? masterTest.defaultDurationMinutes;

    const descriptionText = [
      `${masterTest.standardName} (${masterTest.category})`,
      `Estimated Report Turnaround: ${turnaroundHours} hours`,
      'Patient collection instructions are provided by the performing laboratory after its validated SOP check.',
    ].join(' | ');

    const preparationText =
      input.customPreparationInstructions ??
      'No universal patient preparation instruction is published. Follow the ordering clinician and the performing laboratory validated SOP. Do not stop or change medicines unless the treating clinician instructs you.';

    const tracker = new LockOrderTracker();
    try {
      const created = await runSerializableTransaction(async (tx) => {
        tracker.acquire(LockLevel.L1_USER, 'User', actor.userId);
        const profile = await tx.partnerProfile.findUnique({
          where: { userId: actor.userId },
        });
        if (!profile) {
          throw new AppError('Partner profile not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
        }
        if (profile.verificationStatus === PartnerVerificationStatus.SUSPENDED) {
          throw new AppError(
            'Laboratory partner account is SUSPENDED and cannot configure diagnostic tests',
            403,
            ErrorCodes.INSUFFICIENT_PERMISSIONS
          );
        }
        tracker.acquire(LockLevel.L4_PARTNER_PROFILE, 'PartnerProfile', profile.id);

        const legacySelection = await tx.partnerLabTestSelection.findFirst({
          where: { partnerProfileId: profile.id, serviceCode: masterTest.testCode },
        });
        if (legacySelection && legacySelection.status !== LabTestSelectionStatus.REJECTED) {
          throw new AppError(
            'This test already has a draft, submitted, or approved legacy selection. Finish or resolve that existing selection before creating another entry.',
            409,
            ErrorCodes.CONFLICT
          );
        }

        const existingForCode = await tx.partnerServiceCatalog.findFirst({
          where: {
            partnerProfileId: profile.id,
            serviceCode: masterTest.testCode,
          },
        });
        if (existingForCode) {
          throw new AppError(
            `Test ${masterTest.testCode} has already been added to your laboratory's test list. Duplicate test entries are not permitted.`,
            409,
            ErrorCodes.CONFLICT
          );
        }

        const catalog = await tx.partnerServiceCatalog.create({
          data: {
            partnerProfileId: profile.id,
            serviceCode: masterTest.testCode,
            title: masterTest.englishName,
            titleHindi: masterTest.hindiName,
            description: descriptionText,
            deliveryMode,
            homeCollectionAvailable: input.homeCollectionAvailable,
            centerVisitAvailable: input.centerVisitAvailable,
            basePricePaise: input.basePricePaise,
            homeVisitFeePaise: effectiveHomeVisitFeePaise,
            durationMinutes,
            preparationInstructions: preparationText.slice(0, 500),
            approvalStatus: ServiceApprovalStatus.PENDING_APPROVAL,
            isActive: input.isEnabled,
          },
        });
        tracker.acquire(LockLevel.L6_PARTNER_SERVICE_CATALOG, 'PartnerServiceCatalog', catalog.id);

        await auditService.record(
          {
            actorId: actor.userId,
            action: AuditAction.PARTNER_SERVICE_CREATED,
            resourceType: 'PartnerServiceCatalog',
            resourceId: catalog.id,
            details: {
              partnerProfileId: profile.id,
              masterTestCode: masterTest.testCode,
              category: masterTest.category,
              basePricePaise: catalog.basePricePaise,
              homeVisitFeePaise: catalog.homeVisitFeePaise,
              turnaroundHours,
              isEnabled: catalog.isActive,
              approvalStatus: catalog.approvalStatus,
            },
          },
          tx
        );

        return {
          ...catalog,
          turnaroundHours,
          masterTestMetadata: masterTest,
        };
      });
      this.recordLockTrace(tracker);
      return created;
    } catch (err) {
      if (isPrismaUniqueConstraintError(err)) {
        throw new AppError(
          `Test ${masterTest.testCode} has already been added to your laboratory's test list. Duplicate test entries are not permitted.`,
          409,
          ErrorCodes.CONFLICT
        );
      }
      throw err;
    }
  }

  async updateLabMasterTestForPartner(
    actor: { userId: string; role: UserRole },
    testCodeParam: string,
    rawPayload: unknown
  ) {
    if (actor.role !== UserRole.LAB && actor.role !== UserRole.HOSPITAL) {
      throw new AppError(
        'Only LABORATORY or HOSPITAL partners can update configured diagnostic tests',
        403,
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }

    const input = parseZodOrThrow<ReturnType<typeof updateLabMasterTestSchema.parse>>(
      updateLabMasterTestSchema,
      rawPayload
    );

    const normalizedCode = testCodeParam.trim().toUpperCase();
    const masterTest = getLabMasterTestByCode(normalizedCode);
    if (!masterTest) {
      throw new AppError(
        `Diagnostic test code ${normalizedCode} was not found in the Central Lab Master Test Library`,
        404,
        ErrorCodes.RESOURCE_NOT_FOUND
      );
    }

    if (input.homeCollectionAvailable === true && !masterTest.homeCollectionSupported) {
      throw new AppError(
        `Test ${masterTest.testCode} requires clinical facility collection and cannot be configured for home sample collection`,
        400,
        ErrorCodes.VALIDATION_ERROR
      );
    }

    const tracker = new LockOrderTracker();
    const updated = await runSerializableTransaction(async (tx) => {
      tracker.acquire(LockLevel.L1_USER, 'User', actor.userId);
      const profile = await tx.partnerProfile.findUnique({
        where: { userId: actor.userId },
      });
      if (!profile) {
        throw new AppError('Partner profile not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
      }
      if (profile.verificationStatus === PartnerVerificationStatus.SUSPENDED) {
        throw new AppError(
          'Laboratory partner account is SUSPENDED and cannot update diagnostic tests',
          403,
          ErrorCodes.INSUFFICIENT_PERMISSIONS
        );
      }
      tracker.acquire(LockLevel.L4_PARTNER_PROFILE, 'PartnerProfile', profile.id);

      const existing = await tx.partnerServiceCatalog.findFirst({
        where: {
          partnerProfileId: profile.id,
          serviceCode: masterTest.testCode,
        },
      });
      if (!existing) {
        throw new AppError(
          `Test ${masterTest.testCode} has not been added to your laboratory's test list`,
          404,
          ErrorCodes.RESOURCE_NOT_FOUND
        );
      }
      tracker.acquire(
        LockLevel.L6_PARTNER_SERVICE_CATALOG,
        'PartnerServiceCatalog',
        existing.id
      );

      const nextHomeCollectionAvailable = input.homeCollectionAvailable ?? Boolean(existing.homeCollectionAvailable);
      const nextCenterVisitAvailable = input.centerVisitAvailable ?? Boolean(existing.centerVisitAvailable);
      if (!nextHomeCollectionAvailable && !nextCenterVisitAvailable) {
        throw new AppError('At least one fulfillment option must remain enabled', 400, ErrorCodes.VALIDATION_ERROR);
      }
      const nextDeliveryMode = nextHomeCollectionAvailable
        ? ServiceDeliveryMode.SAMPLE_PICKUP
        : ServiceDeliveryMode.CLINIC_OR_FACILITY;

      const nextBasePrice = input.basePricePaise ?? existing.basePricePaise;
      const nextHomeVisitFee =
        nextHomeCollectionAvailable
          ? (input.homeVisitFeePaise ?? existing.homeVisitFeePaise)
          : 0;
      const priceChanged =
        nextBasePrice !== existing.basePricePaise ||
        nextHomeVisitFee !== existing.homeVisitFeePaise;

      const turnaroundHours = input.turnaroundHours ?? masterTest.defaultTurnaroundHours;
      const nextDescription =
        input.turnaroundHours !== undefined
          ? [
              `${masterTest.standardName} (${masterTest.category})`,
              `Estimated Report Turnaround: ${turnaroundHours} hours`,
              'Patient collection instructions are provided by the performing laboratory after its validated SOP check.',
            ].join(' | ')
          : existing.description;

      const nextApprovalStatus =
        input.submitForApproval === true || priceChanged
          ? ServiceApprovalStatus.PENDING_APPROVAL
          : existing.approvalStatus;

      const record = await tx.partnerServiceCatalog.update({
        where: { id: existing.id },
        data: {
          deliveryMode: nextDeliveryMode,
          homeCollectionAvailable: nextHomeCollectionAvailable,
          centerVisitAvailable: nextCenterVisitAvailable,
          basePricePaise: nextBasePrice,
          homeVisitFeePaise: nextHomeVisitFee,
          description: nextDescription,
          ...(input.durationMinutes !== undefined
            ? { durationMinutes: input.durationMinutes }
            : {}),
          ...(input.customPreparationInstructions !== undefined
            ? {
                preparationInstructions:
                  input.customPreparationInstructions ??
                  'No universal patient preparation instruction is published. Follow the ordering clinician and the performing laboratory validated SOP. Do not stop or change medicines unless the treating clinician instructs you.',
              }
            : {}),
          ...(input.isEnabled !== undefined ? { isActive: input.isEnabled } : {}),
          approvalStatus: nextApprovalStatus,
        },
      });

      if (priceChanged) {
        const priceHistory = await tx.partnerServicePriceHistory.create({
          data: {
            serviceCatalogId: existing.id,
            previousBasePricePaise: existing.basePricePaise,
            newBasePricePaise: nextBasePrice,
            previousHomeVisitFeePaise: existing.homeVisitFeePaise,
            newHomeVisitFeePaise: nextHomeVisitFee,
            changedByUserId: actor.userId,
            changeReason: input.priceChangeReason ?? 'Laboratory updated diagnostic test pricing',
          },
        });
        tracker.acquire(
          LockLevel.L7_PARTNER_SERVICE_PRICE_HISTORY,
          'PartnerServicePriceHistory',
          priceHistory.id
        );
      }

      await auditService.record(
        {
          actorId: actor.userId,
          action: priceChanged
            ? AuditAction.PARTNER_SERVICE_PRICE_CHANGED
            : AuditAction.PARTNER_SERVICE_UPDATED,
          resourceType: 'PartnerServiceCatalog',
          resourceId: existing.id,
          details: {
            masterTestCode: masterTest.testCode,
            basePricePaise: record.basePricePaise,
            homeVisitFeePaise: record.homeVisitFeePaise,
            isEnabled: record.isActive,
            approvalStatus: record.approvalStatus,
          },
        },
        tx
      );

      return {
        ...record,
        turnaroundHours,
        masterTestMetadata: masterTest,
      };
    });
    this.recordLockTrace(tracker);
    return updated;
  }

  async getLabTestMasterCatalog(actor: { userId: string; role: UserRole }) {
    await this.getOwnLabPartnerProfile(actor);
    return {
      version: '2026-12',
      tests: LAB_TEST_MASTER_CATALOG,
    };
  }

  async listOwnLabTestSelections(actor: { userId: string; role: UserRole }) {
    const profile = await this.getOwnLabPartnerProfile(actor);
    return prisma.partnerLabTestSelection.findMany({
      where: { partnerProfileId: profile.id },
      orderBy: [{ category: 'asc' }, { title: 'asc' }],
    });
  }

  async saveOwnLabTestSelection(actor: { userId: string; role: UserRole }, rawPayload: unknown) {
    const profile = await this.getOwnLabPartnerProfile(actor);
    const input = parseZodOrThrow<ReturnType<typeof createLabTestSelectionSchema.parse>>(
      createLabTestSelectionSchema,
      rawPayload
    );
    const masterTest = findLabMasterTest(input.serviceCode);
    if (!masterTest) {
      throw new AppError('Selected test code is not present in the approved master reference catalog', 400, ErrorCodes.VALIDATION_ERROR);
    }
    const existing = await prisma.partnerLabTestSelection.findUnique({
      where: { partnerProfileId_serviceCode: { partnerProfileId: profile.id, serviceCode: input.serviceCode } },
    });
    if (existing && ![LabTestSelectionStatus.DRAFT, LabTestSelectionStatus.REJECTED].includes(existing.status)) {
      throw new AppError('A submitted or approved lab test selection cannot be replaced by a draft', 409, ErrorCodes.CONFLICT);
    }
    const trustedMasterFields = {
      serviceCode: masterTest.serviceCode,
      category: masterTest.category,
      title: masterTest.title,
      titleHindi: masterTest.titleHindi,
      specimen: masterTest.specimen,
      fastingRequired: masterTest.fastingRequired,
    };
    if (existing) {
      return prisma.partnerLabTestSelection.update({
        where: { id: existing.id },
        data: {
          ...trustedMasterFields,
          status: LabTestSelectionStatus.DRAFT,
          rejectionReason: null,
          submittedAt: null,
        },
      });
    }
    return prisma.partnerLabTestSelection.create({
      data: { ...trustedMasterFields, partnerProfileId: profile.id, status: LabTestSelectionStatus.DRAFT },
    });
  }

  async updateOwnLabTestSelection(
    actor: { userId: string; role: UserRole },
    selectionId: string,
    rawPayload: unknown
  ) {
    const profile = await this.getOwnLabPartnerProfile(actor);
    const input = parseZodOrThrow<ReturnType<typeof updateLabTestSelectionSchema.parse>>(
      updateLabTestSelectionSchema,
      rawPayload
    );
    const existing = await prisma.partnerLabTestSelection.findFirst({
      where: { id: selectionId, partnerProfileId: profile.id },
    });
    if (!existing) throw new AppError('Lab test selection not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
    if (![LabTestSelectionStatus.DRAFT, LabTestSelectionStatus.REJECTED].includes(existing.status)) {
      throw new AppError('Only draft or rejected lab test selections can be edited', 409, ErrorCodes.CONFLICT);
    }
    return prisma.partnerLabTestSelection.update({
      where: { id: existing.id },
      data: { ...input, status: LabTestSelectionStatus.DRAFT, rejectionReason: null },
    });
  }

  async submitOwnLabTestSelectionForReview(
    actor: { userId: string; role: UserRole },
    selectionId: string
  ) {
    const profile = await this.getOwnLabPartnerProfile(actor);
    const existing = await prisma.partnerLabTestSelection.findFirst({
      where: { id: selectionId, partnerProfileId: profile.id },
    });
    if (!existing) throw new AppError('Lab test selection not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
    if (![LabTestSelectionStatus.DRAFT, LabTestSelectionStatus.REJECTED].includes(existing.status)) {
      throw new AppError('This lab test selection is not eligible for submission', 409, ErrorCodes.CONFLICT);
    }
    if (
      typeof existing.basePricePaise !== 'number' ||
      existing.basePricePaise < 100 ||
      typeof existing.durationMinutes !== 'number' ||
      existing.durationMinutes < 10
    ) {
      throw new AppError('Enter a valid price and service duration before submitting this test for review', 400, ErrorCodes.VALIDATION_ERROR);
    }
    return prisma.partnerLabTestSelection.update({
      where: { id: existing.id },
      data: {
        status: LabTestSelectionStatus.READY_FOR_REVIEW,
        submittedAt: new Date(),
        rejectionReason: null,
      },
    });
  }

  async listAdminLabTestSelections(actor: { userId: string; role: UserRole }) {
    const allowedRoles = new Set<UserRole>([
      UserRole.SUPER_ADMIN,
      UserRole.CLINICAL_ADMIN,
      UserRole.OPERATIONS_ADMIN,
    ]);
    if (!allowedRoles.has(actor.role)) {
      throw new AppError('Only SUPER_ADMIN, CLINICAL_ADMIN, or OPERATIONS_ADMIN can review lab test selections', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
    }
    const selections = await prisma.partnerLabTestSelection.findMany({
      where: { status: LabTestSelectionStatus.READY_FOR_REVIEW },
      orderBy: [{ submittedAt: 'asc' }, { createdAt: 'asc' }],
    });
    return Promise.all(selections.map(async (selection) => {
      const profile = await prisma.partnerProfile.findUnique({
        where: { id: selection.partnerProfileId },
      });
      return {
        ...selection,
        partnerProfile: profile ? {
          id: profile.id,
          displayName: profile.displayName,
          partnerCategory: profile.partnerCategory,
          verificationStatus: profile.verificationStatus,
          serviceCity: profile.serviceCity,
          servicePincode: profile.servicePincode,
        } : null,
      };
    }));
  }

  async adminReviewLabTestSelection(
    actor: { userId: string; role: UserRole },
    selectionId: string,
    rawPayload: unknown
  ) {
    const allowedRoles = new Set<UserRole>([
      UserRole.SUPER_ADMIN,
      UserRole.CLINICAL_ADMIN,
      UserRole.OPERATIONS_ADMIN,
    ]);
    if (!allowedRoles.has(actor.role)) {
      throw new AppError('Only SUPER_ADMIN, CLINICAL_ADMIN, or OPERATIONS_ADMIN can review lab test selections', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
    }
    const input = parseZodOrThrow<ReturnType<typeof adminReviewLabTestSelectionSchema.parse>>(
      adminReviewLabTestSelectionSchema,
      rawPayload
    );

    return runSerializableTransaction(async (tx) => {
      const selection = await tx.partnerLabTestSelection.findUnique({
        where: { id: selectionId },
      });
      if (!selection) {
        throw new AppError('Lab test selection not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
      }
      if (selection.status !== LabTestSelectionStatus.READY_FOR_REVIEW) {
        throw new AppError('Only submitted lab test selections can be reviewed', 409, ErrorCodes.CONFLICT);
      }

      const partner = await tx.partnerProfile.findUnique({
        where: { id: selection.partnerProfileId },
      });
      if (!partner || partner.partnerCategory !== PartnerCategory.LABORATORY) {
        throw new AppError('Laboratory partner profile not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
      }

      if (input.decision === 'REJECT') {
        const rejected = await tx.partnerLabTestSelection.update({
          where: { id: selection.id },
          data: {
            status: LabTestSelectionStatus.REJECTED,
            rejectionReason: input.rejectionReason!,
            reviewedAt: new Date(),
            reviewedByUserId: actor.userId,
          },
        });
        await auditService.record({
          actorId: actor.userId,
          action: AuditAction.PARTNER_SERVICE_APPROVAL_UPDATED,
          resourceType: 'PartnerLabTestSelection',
          resourceId: selection.id,
          details: { serviceCode: selection.serviceCode, decision: 'REJECT', rejectionReason: input.rejectionReason },
        }, tx);
        return { selection: rejected, serviceCatalog: null };
      }

      if (
        typeof selection.basePricePaise !== 'number' ||
        selection.basePricePaise < 100 ||
        typeof selection.durationMinutes !== 'number' ||
        selection.durationMinutes < 10
      ) {
        throw new AppError('Lab test must have a valid price and duration before approval', 400, ErrorCodes.VALIDATION_ERROR);
      }
      const existingService = await tx.partnerServiceCatalog.findUnique({
        where: {
          partnerProfileId_serviceCode: {
            partnerProfileId: partner.id,
            serviceCode: selection.serviceCode,
          },
        },
      });
      if (existingService) {
        throw new AppError('A service with this test code already exists for this laboratory', 409, ErrorCodes.CONFLICT);
      }

      const now = new Date();
      const serviceCatalog = await tx.partnerServiceCatalog.create({
        data: {
          partnerProfileId: partner.id,
          serviceCode: selection.serviceCode,
          title: selection.title,
          titleHindi: selection.titleHindi,
          description: `${selection.category} laboratory test. Specimen: ${selection.specimen}. ${selection.fastingRequired ? 'Fasting required.' : 'Fasting not required.'}`,
          deliveryMode: ServiceDeliveryMode.SAMPLE_PICKUP,
          basePricePaise: selection.basePricePaise,
          homeVisitFeePaise: 0,
          durationMinutes: selection.durationMinutes,
          preparationInstructions: selection.preparationNotes ??
            (selection.fastingRequired ? 'Fasting is required. Follow the laboratory instructions.' : 'Follow the laboratory instructions.'),
          approvalStatus: ServiceApprovalStatus.APPROVED,
          approvedByAdminUserId: actor.userId,
          approvedAt: now,
          isActive: true,
        },
      });

      const approved = await tx.partnerLabTestSelection.update({
        where: { id: selection.id },
        data: {
          status: LabTestSelectionStatus.APPROVED,
          rejectionReason: null,
          reviewedAt: now,
          reviewedByUserId: actor.userId,
        },
      });
      await auditService.record({
        actorId: actor.userId,
        action: AuditAction.PARTNER_SERVICE_APPROVAL_UPDATED,
        resourceType: 'PartnerLabTestSelection',
        resourceId: selection.id,
        details: {
          serviceCode: selection.serviceCode,
          decision: 'APPROVE',
          serviceCatalogId: serviceCatalog.id,
          partnerProfileId: partner.id,
        },
      }, tx);
      return { selection: approved, serviceCatalog };
    });
  }

  async updateOwnPartnerProfile(
    actor: { userId: string; role: UserRole },
    rawPayload: unknown
  ) {
    const input = parseZodOrThrow<ReturnType<typeof updatePartnerProfileSchema.parse>>(
      updatePartnerProfileSchema,
      rawPayload
    );

    const tracker = new LockOrderTracker();
    const updated = await runSerializableTransaction(async (tx) => {
      tracker.acquire(LockLevel.L1_USER, 'User', actor.userId);
      const existing = await tx.partnerProfile.findUnique({
        where: { userId: actor.userId },
      });
      if (!existing) {
        throw new AppError('Partner profile not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
      }
      tracker.acquire(LockLevel.L4_PARTNER_PROFILE, 'PartnerProfile', existing.id);

      const canEnableBookings =
        existing.verificationStatus === PartnerVerificationStatus.VERIFIED_APPROVED;
      if (input.isAcceptingBookings === true && !canEnableBookings) {
        throw new AppError('Partner cannot accept bookings or list publicly before admin verification approval', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
      }

      let nextVerificationStatus = existing.verificationStatus;
      if (
        input.submitForVerification === true &&
        (existing.verificationStatus === PartnerVerificationStatus.DRAFT ||
          existing.verificationStatus === PartnerVerificationStatus.CHANGES_REQUESTED)
      ) {
        nextVerificationStatus = PartnerVerificationStatus.PENDING_ADMIN_REVIEW;
      }

      const nextIsAccepting =
        input.isAcceptingBookings !== undefined
          ? input.isAcceptingBookings
          : existing.isAcceptingBookings;

      // A verified laboratory must have at least one admin-approved, priced test
      // before it can appear open for patient bookings. Turning bookings OFF is
      // always allowed so an existing profile can recover from an invalid ON state.
      if (
        existing.partnerCategory === PartnerCategory.LABORATORY &&
        canEnableBookings &&
        nextIsAccepting
      ) {
        const approvedPricedTestCount = await tx.partnerServiceCatalog.count({
          where: {
            partnerProfileId: existing.id,
            // Include previously approved legacy lab tests as well as entries
            // from the current master library. Existing partner catalogs must remain bookable
            // after the master-library upgrade; approval and positive pricing remain mandatory.
            approvalStatus: ServiceApprovalStatus.APPROVED,
            isActive: true,
            basePricePaise: { gt: 0 },
          },
        });
        if (approvedPricedTestCount === 0) {
          throw new AppError(
            'Select at least one lab test, set its price, and get admin approval before accepting patient bookings.',
            409,
            ErrorCodes.CONFLICT
          );
        }

        const futureSlots = await tx.partnerAvailabilitySlot.findMany({
          where: {
            partnerProfileId: existing.id,
            slotStartTime: { gt: new Date() },
            isBlocked: false,
          },
        });
        const availableFutureSlotCount = futureSlots.filter(
          (slot) => slot.bookedCount < slot.maxConcurrentCapacity
        ).length;
        if (availableFutureSlotCount === 0) {
          throw new AppError(
            'Add at least one future available time slot before accepting patient bookings.',
            409,
            ErrorCodes.CONFLICT
          );
        }
      }

      const record = await tx.partnerProfile.update({
        where: { id: existing.id },
        data: {
          ...(input.displayName !== undefined ? { displayName: input.displayName } : {}),
          ...(input.legalBusinessName !== undefined
            ? { legalBusinessName: input.legalBusinessName }
            : {}),
          ...(input.qualificationSummary !== undefined
            ? { qualificationSummary: input.qualificationSummary }
            : {}),
          ...(input.yearsOfExperience !== undefined
            ? { yearsOfExperience: input.yearsOfExperience }
            : {}),
          ...(input.serviceCity !== undefined ? { serviceCity: input.serviceCity } : {}),
          ...(input.servicePincode !== undefined
            ? { servicePincode: input.servicePincode }
            : {}),
          ...(input.serviceRadiusKm !== undefined
            ? { serviceRadiusKm: input.serviceRadiusKm }
            : {}),
          ...(input.clinicAddress !== undefined
            ? {
                clinicAddressEncrypted: input.clinicAddress
                  ? encryptFieldAes256Gcm(input.clinicAddress)
                  : null,
              }
            : {}),
          verificationStatus: nextVerificationStatus,
          isAcceptingBookings: canEnableBookings ? nextIsAccepting : false,
          isPubliclyListed: canEnableBookings && nextIsAccepting,
        },
      });

      await auditService.record(
        {
          actorId: actor.userId,
          action: AuditAction.PARTNER_PROFILE_UPDATED,
          resourceType: 'PartnerProfile',
          resourceId: record.id,
          details: {
            verificationStatus: record.verificationStatus,
            isAcceptingBookings: record.isAcceptingBookings,
            isPubliclyListed: record.isPubliclyListed,
          },
        },
        tx
      );

      return record;
    });
    this.recordLockTrace(tracker);
    return this.sanitizePartnerProfile(updated, actor.role);
  }

  /**
   * Admin verification and suspension workflow.
   * When suspending a partner:
   * - Pre-service bookings (PENDING_PAYMENT, PAYMENT_SUBMITTED_AWAITING_VERIFICATION, CONFIRMED, PARTNER_ACCEPTED)
   *   are automatically cancelled (`CANCELLED_BY_ADMIN`) and their slots released.
   * - Active `IN_PROGRESS` clinical bookings are NEVER abruptly killed; instead they are flagged
   *   with `continuityHandoverRequired = true` for Clinical Admin handover.
   */
  async adminVerifyPartnerProfile(
    adminActor: { userId: string; role: UserRole },
    partnerProfileId: string,
    rawPayload: unknown
  ) {
    // Partner activation is reserved to the account Owner (SUPER_ADMIN).
    // Operations and Clinical admins may review documents, but cannot activate,
    // reject, or suspend a partner account.
    if (adminActor.role !== UserRole.SUPER_ADMIN) {
      throw new AppError(
        'Only the AYUVDWAR Owner (SUPER_ADMIN) can approve, reject, or suspend partner accounts',
        403,
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }

    const input = parseZodOrThrow<ReturnType<typeof adminVerifyPartnerProfileSchema.parse>>(
      adminVerifyPartnerProfileSchema,
      rawPayload
    );

    const tracker = new LockOrderTracker();
    const result = await runSerializableTransaction(async (tx) => {
      tracker.acquire(LockLevel.L1_USER, 'User', adminActor.userId);
      tracker.acquire(LockLevel.L4_PARTNER_PROFILE, 'PartnerProfile', partnerProfileId);
      const profile = await tx.partnerProfile.findUnique({
        where: { id: partnerProfileId },
      });
      if (!profile) {
        throw new AppError('Partner profile not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
      }

      if (input.verificationStatus === PartnerVerificationStatus.VERIFIED_APPROVED) {
        if (new Date(profile.licenseExpiryDate).getTime() <= Date.now()) {
          throw new AppError('Cannot approve partner profile with an expired professional license', 400, ErrorCodes.VALIDATION_ERROR);
        }
      }

      const isApproved =
        input.verificationStatus === PartnerVerificationStatus.VERIFIED_APPROVED;
      let isPublic = isApproved ? (input.isPubliclyListed ?? true) : false;

      // Admin approval must not publish a laboratory as bookable until its
      // partner-selected test has a positive price and explicit admin approval.
      if (profile.partnerCategory === PartnerCategory.LABORATORY && isPublic) {
        const approvedPricedTestCount = await tx.partnerLabTestSelection.count({
          where: {
            partnerProfileId: profile.id,
            status: LabTestSelectionStatus.APPROVED,
            basePricePaise: { gt: 0 },
          },
        });
        if (approvedPricedTestCount === 0) {
          isPublic = false;
        }
      }

      const updatedProfile = await tx.partnerProfile.update({
        where: { id: partnerProfileId },
        data: {
          verificationStatus: input.verificationStatus,
          verifiedByAdminUserId: adminActor.userId,
          verifiedAt: new Date(),
          rejectionReason: isApproved ? null : (input.rejectionReason ?? null),
          isPubliclyListed: isPublic,
          isAcceptingBookings: isPublic,
        },
      });

      let cancelledPreServiceCount = 0;
      let continuityHandoverFlaggedCount = 0;

      if (input.verificationStatus === PartnerVerificationStatus.SUSPENDED) {
        const partnerBookings = await tx.marketplaceBooking.findMany({
          where: { partnerProfileId },
        });

        const preServiceStatuses = new Set<MarketplaceBookingStatus>([
          MarketplaceBookingStatus.PENDING_PAYMENT,
          MarketplaceBookingStatus.PAYMENT_SUBMITTED_AWAITING_VERIFICATION,
          MarketplaceBookingStatus.CONFIRMED,
          MarketplaceBookingStatus.PARTNER_ACCEPTED,
        ]);

        const affectedSlots = new Map<string, number>();
        const sortedBookings = [...partnerBookings].sort((a, b) => a.id.localeCompare(b.id));

        // Lock slots first (L9) before bookings (L10) to honor L1 -> L18 hierarchy
        const slotIdsToLock = Array.from(
          new Set(
            sortedBookings
              .filter((b) => preServiceStatuses.has(b.bookingStatus))
              .map((b) => b.availabilitySlotId)
          )
        ).sort();

        for (const slotId of slotIdsToLock) {
          tracker.acquire(LockLevel.L9_PARTNER_AVAILABILITY_SLOT, 'PartnerAvailabilitySlot', slotId);
          affectedSlots.set(slotId, 0);
        }

        for (const booking of sortedBookings) {
          if (preServiceStatuses.has(booking.bookingStatus)) {
            tracker.acquire(LockLevel.L10_MARKETPLACE_BOOKING, 'MarketplaceBooking', booking.id);
            await tx.marketplaceBooking.update({
              where: { id: booking.id },
              data: {
                bookingStatus: MarketplaceBookingStatus.CANCELLED_BY_ADMIN,
                cancelledAt: new Date(),
                cancelledByUserId: adminActor.userId,
                cancellationReason:
                  input.rejectionReason ?? 'Partner profile suspended by administration',
              },
            });
            affectedSlots.set(
              booking.availabilitySlotId,
              (affectedSlots.get(booking.availabilitySlotId) ?? 0) + 1
            );
            cancelledPreServiceCount += 1;
          } else if (booking.bookingStatus === MarketplaceBookingStatus.IN_PROGRESS) {
            tracker.acquire(LockLevel.L10_MARKETPLACE_BOOKING, 'MarketplaceBooking', booking.id);
            await tx.marketplaceBooking.update({
              where: { id: booking.id },
              data: {
                continuityHandoverRequired: true,
              },
            });
            continuityHandoverFlaggedCount += 1;
          }
        }

        for (const [slotId, releaseCount] of affectedSlots.entries()) {
          if (releaseCount > 0) {
            const slot = await tx.partnerAvailabilitySlot.findUnique({ where: { id: slotId } });
            if (slot) {
              await tx.partnerAvailabilitySlot.update({
                where: { id: slotId },
                data: {
                  bookedCount: Math.max(0, slot.bookedCount - releaseCount),
                },
              });
            }
          }
        }
      }

      await auditService.record(
        {
          actorId: adminActor.userId,
          action: AuditAction.PARTNER_VERIFICATION_STATUS_UPDATED,
          resourceType: 'PartnerProfile',
          resourceId: partnerProfileId,
          details: {
            verificationStatus: updatedProfile.verificationStatus,
            isPubliclyListed: updatedProfile.isPubliclyListed,
            cancelledPreServiceCount,
            continuityHandoverFlaggedCount,
          },
        },
        tx
      );

      return {
        profile: updatedProfile,
        cancelledPreServiceCount,
        continuityHandoverFlaggedCount,
      };
    });
    this.recordLockTrace(tracker);
    const sanitizedProfile = this.sanitizePartnerProfile(result.profile, adminActor.role);
    return {
      ...sanitizedProfile,
      profile: sanitizedProfile,
      cancelledPreServiceCount: result.cancelledPreServiceCount,
      continuityHandoverFlaggedCount: result.continuityHandoverFlaggedCount,
      flaggedActiveBookingsForHandover: result.continuityHandoverFlaggedCount,
    };
  }

  async createPartnerPayoutAccount(
    actor: { userId: string; role: UserRole },
    rawPayload: unknown
  ) {
    const input = parseZodOrThrow<ReturnType<typeof createPayoutAccountSchema.parse>>(
      createPayoutAccountSchema,
      rawPayload
    );

    const rawDest = input.upiId;
    const destHash = hashDeterministicSha256(rawDest, 'partner-payout-dest-v1');
    const maskedDest = maskAccountDestination(input.upiId);
    const encryptedDetails = encryptFieldAes256Gcm(
      JSON.stringify({
        payoutMethod: PayoutMethodType.UPI_VPA,
        beneficiaryName: input.beneficiaryName,
        accountNumber: null,
        ifscCode: null,
        upiId: input.upiId,
      })
    );

    const tracker = new LockOrderTracker();
    try {
      const account = await runSerializableTransaction(async (tx) => {
        tracker.acquire(LockLevel.L1_USER, 'User', actor.userId);
        const profile = await tx.partnerProfile.findUnique({
          where: { userId: actor.userId },
        });
        if (!profile) {
          throw new AppError('Partner profile not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
        }
        tracker.acquire(LockLevel.L4_PARTNER_PROFILE, 'PartnerProfile', profile.id);

        const created = await tx.partnerPayoutAccount.create({
          data: {
            partnerProfileId: profile.id,
            payoutMethod: input.payoutMethod,
            beneficiaryName: input.beneficiaryName,
            accountDetailsEncrypted: encryptedDetails,
            accountDestinationHash: destHash,
            maskedDestination: maskedDest,
            verificationStatus: PayoutAccountVerificationStatus.PENDING_VERIFICATION,
            isActive: true,
          },
        });
        tracker.acquire(LockLevel.L5_PARTNER_PAYOUT_ACCOUNT, 'PartnerPayoutAccount', created.id);

        await auditService.record(
          {
            actorId: actor.userId,
            action: AuditAction.PARTNER_PAYOUT_ACCOUNT_CREATED,
            resourceType: 'PartnerPayoutAccount',
            resourceId: created.id,
            details: {
              partnerProfileId: profile.id,
              payoutMethod: created.payoutMethod,
              maskedDestination: created.maskedDestination,
            },
          },
          tx
        );
        return created;
      });
      this.recordLockTrace(tracker);
      return this.sanitizePayoutAccount(account);
    } catch (err) {
      if (isPrismaUniqueConstraintError(err)) {
        throw new AppError('Payout account with identical destination already exists for this partner', 409, ErrorCodes.CONFLICT);
      }
      throw err;
    }
  }

  async adminVerifyPayoutAccount(
    adminActor: { userId: string; role: UserRole },
    payoutAccountId: string,
    rawPayload: unknown
  ) {
    if (
      adminActor.role !== UserRole.SUPER_ADMIN &&
      adminActor.role !== UserRole.FINANCE_ADMIN
    ) {
      throw new AppError('Only SUPER_ADMIN or FINANCE_ADMIN can verify partner payout accounts', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
    }
    const input = parseZodOrThrow<ReturnType<typeof adminVerifyPayoutAccountSchema.parse>>(
      adminVerifyPayoutAccountSchema,
      rawPayload
    );

    const tracker = new LockOrderTracker();
    const updated = await runSerializableTransaction(async (tx) => {
      tracker.acquire(LockLevel.L1_USER, 'User', adminActor.userId);
      const existing = await tx.partnerPayoutAccount.findUnique({
        where: { id: payoutAccountId },
      });
      if (!existing) {
        throw new AppError('Partner payout account not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
      }
      tracker.acquire(LockLevel.L4_PARTNER_PROFILE, 'PartnerProfile', existing.partnerProfileId);
      tracker.acquire(LockLevel.L5_PARTNER_PAYOUT_ACCOUNT, 'PartnerPayoutAccount', payoutAccountId);

      const record = await tx.partnerPayoutAccount.update({
        where: { id: payoutAccountId },
        data: {
          verificationStatus: input.verificationStatus,
          verifiedByAdminUserId: adminActor.userId,
          verifiedAt: new Date(),
        },
      });

      await auditService.record(
        {
          actorId: adminActor.userId,
          action: AuditAction.PARTNER_PAYOUT_ACCOUNT_VERIFIED,
          resourceType: 'PartnerPayoutAccount',
          resourceId: record.id,
          details: {
            partnerProfileId: record.partnerProfileId,
            verificationStatus: record.verificationStatus,
            maskedDestination: record.maskedDestination,
          },
        },
        tx
      );
      return record;
    });
    this.recordLockTrace(tracker);
    return this.sanitizePayoutAccount(updated);
  }

  // ==========================================================================
  // 5. PARTNER SERVICE CATALOG, PRICING & AVAILABILITY SLOTS
  // ==========================================================================

  async createPartnerServiceCatalog(
    actor: { userId: string; role: UserRole },
    rawPayload: unknown
  ) {
    if (actor.role === UserRole.LAB) {
      throw new AppError(
        'Laboratory partners must use the lab test master selection and review workflow',
        403,
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }
    const input = parseZodOrThrow<ReturnType<typeof createPartnerServiceCatalogSchema.parse>>(
      createPartnerServiceCatalogSchema,
      rawPayload
    );

    const tracker = new LockOrderTracker();
    try {
      const created = await runSerializableTransaction(async (tx) => {
        tracker.acquire(LockLevel.L1_USER, 'User', actor.userId);
        const profile = await tx.partnerProfile.findUnique({
          where: { userId: actor.userId },
        });
        if (!profile) {
          throw new AppError('Partner profile not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
        }
        tracker.acquire(LockLevel.L4_PARTNER_PROFILE, 'PartnerProfile', profile.id);

        const catalog = await tx.partnerServiceCatalog.create({
          data: {
            partnerProfileId: profile.id,
            serviceCode: input.serviceCode,
            title: input.title,
            titleHindi: input.titleHindi ?? null,
            description: input.description,
            deliveryMode: input.deliveryMode,
            basePricePaise: input.basePricePaise,
            homeVisitFeePaise: input.homeVisitFeePaise,
            durationMinutes: input.durationMinutes,
            preparationInstructions: input.preparationInstructions ?? null,
            approvalStatus: ServiceApprovalStatus.PENDING_APPROVAL,
            isActive: input.basePricePaise >= 100,
          },
        });
        tracker.acquire(LockLevel.L6_PARTNER_SERVICE_CATALOG, 'PartnerServiceCatalog', catalog.id);

        await auditService.record(
          {
            actorId: actor.userId,
            action: AuditAction.PARTNER_SERVICE_CREATED,
            resourceType: 'PartnerServiceCatalog',
            resourceId: catalog.id,
            details: {
              partnerProfileId: profile.id,
              serviceCode: catalog.serviceCode,
              basePricePaise: catalog.basePricePaise,
              homeVisitFeePaise: catalog.homeVisitFeePaise,
              durationMinutes: catalog.durationMinutes,
            },
          },
          tx
        );
        return catalog;
      });
      this.recordLockTrace(tracker);
      return created;
    } catch (err) {
      if (isPrismaUniqueConstraintError(err)) {
        throw new AppError(`Service code ${input.serviceCode} already exists for this partner`, 409, ErrorCodes.CONFLICT);
      }
      throw err;
    }
  }

  async updatePartnerServiceCatalog(
    actor: { userId: string; role: UserRole },
    serviceCatalogId: string,
    rawPayload: unknown
  ) {
    if (actor.role === UserRole.LAB) {
      throw new AppError(
        'Laboratory partners must use the lab test master selection and review workflow',
        403,
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }
    const input = parseZodOrThrow<ReturnType<typeof updatePartnerServiceCatalogSchema.parse>>(
      updatePartnerServiceCatalogSchema,
      rawPayload
    );

    const tracker = new LockOrderTracker();
    const updated = await runSerializableTransaction(async (tx) => {
      tracker.acquire(LockLevel.L1_USER, 'User', actor.userId);
      const profile = await tx.partnerProfile.findUnique({
        where: { userId: actor.userId },
      });
      if (!profile) {
        throw new AppError('Partner profile not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
      }
      tracker.acquire(LockLevel.L4_PARTNER_PROFILE, 'PartnerProfile', profile.id);
      tracker.acquire(
        LockLevel.L6_PARTNER_SERVICE_CATALOG,
        'PartnerServiceCatalog',
        serviceCatalogId
      );

      const existing = await tx.partnerServiceCatalog.findUnique({
        where: { id: serviceCatalogId },
      });
      if (!existing) {
        throw new AppError('Partner service catalog item not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
      }
      if (existing.partnerProfileId !== profile.id) {
        throw new AppError('Cannot modify another partner’s service catalog item', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
      }

      const nextBasePrice = input.basePricePaise ?? existing.basePricePaise;
      const nextHomeVisitFee = input.homeVisitFeePaise ?? existing.homeVisitFeePaise;
      const priceChanged =
        nextBasePrice !== existing.basePricePaise ||
        nextHomeVisitFee !== existing.homeVisitFeePaise;

      const record = await tx.partnerServiceCatalog.update({
        where: { id: serviceCatalogId },
        data: {
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.titleHindi !== undefined ? { titleHindi: input.titleHindi } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          basePricePaise: nextBasePrice,
          homeVisitFeePaise: nextHomeVisitFee,
          ...(input.durationMinutes !== undefined
            ? { durationMinutes: input.durationMinutes }
            : {}),
          ...(input.preparationInstructions !== undefined
            ? { preparationInstructions: input.preparationInstructions }
            : {}),
          ...(input.isActive !== undefined
            ? { isActive: input.isActive }
            : (existing.basePricePaise < 100 && nextBasePrice >= 100 ? { isActive: true } : {})),
        },
      });

      if (priceChanged) {
        const priceHistory = await tx.partnerServicePriceHistory.create({
          data: {
            serviceCatalogId: existing.id,
            previousBasePricePaise: existing.basePricePaise,
            newBasePricePaise: nextBasePrice,
            previousHomeVisitFeePaise: existing.homeVisitFeePaise,
            newHomeVisitFeePaise: nextHomeVisitFee,
            changedByUserId: actor.userId,
            changeReason: input.priceChangeReason ?? 'Partner updated service pricing',
          },
        });
        tracker.acquire(
          LockLevel.L7_PARTNER_SERVICE_PRICE_HISTORY,
          'PartnerServicePriceHistory',
          priceHistory.id
        );

        await auditService.record(
          {
            actorId: actor.userId,
            action: AuditAction.PARTNER_SERVICE_PRICE_CHANGED,
            resourceType: 'PartnerServiceCatalog',
            resourceId: existing.id,
            details: {
              previousBasePricePaise: existing.basePricePaise,
              newBasePricePaise: nextBasePrice,
              previousHomeVisitFeePaise: existing.homeVisitFeePaise,
              newHomeVisitFeePaise: nextHomeVisitFee,
            },
          },
          tx
        );
      } else {
        await auditService.record(
          {
            actorId: actor.userId,
            action: AuditAction.PARTNER_SERVICE_UPDATED,
            resourceType: 'PartnerServiceCatalog',
            resourceId: existing.id,
            details: {
              isActive: record.isActive,
            },
          },
          tx
        );
      }

      return record;
    });
    this.recordLockTrace(tracker);
    return updated;
  }

  async adminApproveServiceCatalog(
    adminActor: { userId: string; role: UserRole },
    serviceCatalogId: string,
    rawPayload: unknown
  ) {
    const allowedRoles = new Set<UserRole>([
      UserRole.SUPER_ADMIN,
      UserRole.CLINICAL_ADMIN,
      UserRole.OPERATIONS_ADMIN,
    ]);
    if (!allowedRoles.has(adminActor.role)) {
      throw new AppError('Only SUPER_ADMIN, CLINICAL_ADMIN, or OPERATIONS_ADMIN can approve partner service catalogs', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
    }

    const input = parseZodOrThrow<ReturnType<typeof adminApproveServiceCatalogSchema.parse>>(
      adminApproveServiceCatalogSchema,
      rawPayload
    );

    const tracker = new LockOrderTracker();
    const updated = await runSerializableTransaction(async (tx) => {
      tracker.acquire(LockLevel.L1_USER, 'User', adminActor.userId);
      const existing = await tx.partnerServiceCatalog.findUnique({
        where: { id: serviceCatalogId },
      });
      if (!existing) {
        throw new AppError('Service catalog item not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
      }
      tracker.acquire(LockLevel.L4_PARTNER_PROFILE, 'PartnerProfile', existing.partnerProfileId);
      tracker.acquire(
        LockLevel.L6_PARTNER_SERVICE_CATALOG,
        'PartnerServiceCatalog',
        serviceCatalogId
      );

      if (input.approvalStatus === ServiceApprovalStatus.APPROVED && existing.basePricePaise < 100) {
        throw new AppError('A service must have a valid price of at least ₹1 before it can be approved', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const record = await tx.partnerServiceCatalog.update({
        where: { id: serviceCatalogId },
        data: {
          approvalStatus: input.approvalStatus,
          approvedByAdminUserId: adminActor.userId,
          approvedAt: new Date(),
          rejectionReason:
            input.approvalStatus === ServiceApprovalStatus.APPROVED
              ? null
              : (input.rejectionReason ?? null),
        },
      });

      await auditService.record(
        {
          actorId: adminActor.userId,
          action: AuditAction.PARTNER_SERVICE_APPROVAL_UPDATED,
          resourceType: 'PartnerServiceCatalog',
          resourceId: record.id,
          details: {
            partnerProfileId: record.partnerProfileId,
            approvalStatus: record.approvalStatus,
          },
        },
        tx
      );
      return record;
    });
    this.recordLockTrace(tracker);
    return updated;
  }

  async createPartnerAvailabilitySlot(
    actor: { userId: string; role: UserRole },
    rawPayload: unknown
  ) {
    const input = parseZodOrThrow<ReturnType<typeof createAvailabilitySlotSchema.parse>>(
      createAvailabilitySlotSchema,
      rawPayload
    );

    const slotStart = new Date(input.slotStartTime);
    const slotEnd = new Date(input.slotEndTime);
    if (slotEnd.getTime() <= slotStart.getTime()) {
      throw new AppError('slotEndTime must be strictly after slotStartTime', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const tracker = new LockOrderTracker();
    try {
      const created = await runSerializableTransaction(async (tx) => {
        tracker.acquire(LockLevel.L1_USER, 'User', actor.userId);
        const profile = await tx.partnerProfile.findUnique({
          where: { userId: actor.userId },
        });
        if (!profile) {
          throw new AppError('Partner profile not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
        }
        tracker.acquire(LockLevel.L4_PARTNER_PROFILE, 'PartnerProfile', profile.id);

        if (
          INDIVIDUAL_PRACTITIONER_CATEGORIES.has(profile.partnerCategory) &&
          input.maxConcurrentCapacity > 1
        ) {
          throw new AppError(`Individual practitioner category ${profile.partnerCategory} must have maxConcurrentCapacity = 1`, 400, ErrorCodes.VALIDATION_ERROR);
        }

        if (input.serviceCatalogId) {
          tracker.acquire(
            LockLevel.L6_PARTNER_SERVICE_CATALOG,
            'PartnerServiceCatalog',
            input.serviceCatalogId
          );
          const svc = await tx.partnerServiceCatalog.findUnique({
            where: { id: input.serviceCatalogId },
          });
          if (!svc || svc.partnerProfileId !== profile.id) {
            throw new AppError('Service catalog item does not belong to this partner', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
          }
          if (svc.basePricePaise < 100 || !svc.isActive || svc.approvalStatus !== ServiceApprovalStatus.APPROVED) {
            throw new AppError('Availability can only be created for an active, approved service with a valid price', 400, ErrorCodes.VALIDATION_ERROR);
          }
        }

        // For individual practitioners, reject overlapping availability slots at creation time
        if (INDIVIDUAL_PRACTITIONER_CATEGORIES.has(profile.partnerCategory)) {
          const existingSlots = await tx.partnerAvailabilitySlot.findMany({
            where: { partnerProfileId: profile.id, isBlocked: false },
          });
          for (const s of existingSlots) {
            const sStart = new Date(s.slotStartTime).getTime();
            const sEnd = new Date(s.slotEndTime).getTime();
            if (slotStart.getTime() < sEnd && sStart < slotEnd.getTime()) {
              throw new AppError('Overlapping availability slot detected for individual practitioner', 409, ErrorCodes.CONFLICT);
            }
          }
        }

        const slot = await tx.partnerAvailabilitySlot.create({
          data: {
            partnerProfileId: profile.id,
            serviceCatalogId: input.serviceCatalogId ?? null,
            slotStartTime: slotStart,
            slotEndTime: slotEnd,
            maxConcurrentCapacity: input.maxConcurrentCapacity,
            bookedCount: 0,
            isBlocked: false,
          },
        });
        tracker.acquire(
          LockLevel.L9_PARTNER_AVAILABILITY_SLOT,
          'PartnerAvailabilitySlot',
          slot.id
        );

        await auditService.record(
          {
            actorId: actor.userId,
            action: AuditAction.PARTNER_AVAILABILITY_SLOT_CREATED,
            resourceType: 'PartnerAvailabilitySlot',
            resourceId: slot.id,
            details: {
              partnerProfileId: profile.id,
              slotStartTime: slotStart.toISOString(),
              slotEndTime: slotEnd.toISOString(),
              maxConcurrentCapacity: slot.maxConcurrentCapacity,
            },
          },
          tx
        );
        return slot;
      });
      this.recordLockTrace(tracker);
      return created;
    } catch (err) {
      if (isPrismaUniqueConstraintError(err)) {
        throw new AppError('Duplicate availability slot for the exact start and end time', 409, ErrorCodes.CONFLICT);
      }
      throw err;
    }
  }

  async updatePartnerAvailabilitySlot(
    actor: { userId: string; role: UserRole },
    slotId: string,
    rawPayload: unknown
  ) {
    const input = parseZodOrThrow<ReturnType<typeof updateAvailabilitySlotSchema.parse>>(
      updateAvailabilitySlotSchema,
      rawPayload
    );

    const tracker = new LockOrderTracker();
    const updated = await runSerializableTransaction(async (tx) => {
      tracker.acquire(LockLevel.L1_USER, 'User', actor.userId);
      const profile = await tx.partnerProfile.findUnique({
        where: { userId: actor.userId },
      });
      if (!profile) {
        throw new AppError('Partner profile not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
      }
      tracker.acquire(LockLevel.L4_PARTNER_PROFILE, 'PartnerProfile', profile.id);
      tracker.acquire(LockLevel.L9_PARTNER_AVAILABILITY_SLOT, 'PartnerAvailabilitySlot', slotId);

      const slot = await tx.partnerAvailabilitySlot.findUnique({ where: { id: slotId } });
      if (!slot || slot.partnerProfileId !== profile.id) {
        throw new AppError('Availability slot not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
      }

      if (input.maxConcurrentCapacity !== undefined) {
        if (
          INDIVIDUAL_PRACTITIONER_CATEGORIES.has(profile.partnerCategory) &&
          input.maxConcurrentCapacity > 1
        ) {
          throw new AppError('Individual practitioner cannot exceed maxConcurrentCapacity = 1', 400, ErrorCodes.VALIDATION_ERROR);
        }
        if (input.maxConcurrentCapacity < slot.bookedCount) {
          throw new AppError(`Cannot reduce maxConcurrentCapacity (${input.maxConcurrentCapacity}) below existing bookedCount (${slot.bookedCount})`, 409, ErrorCodes.CONFLICT);
        }
      }

      const record = await tx.partnerAvailabilitySlot.update({
        where: { id: slotId },
        data: {
          ...(input.maxConcurrentCapacity !== undefined
            ? { maxConcurrentCapacity: input.maxConcurrentCapacity }
            : {}),
          ...(input.isBlocked !== undefined ? { isBlocked: input.isBlocked } : {}),
        },
      });

      await auditService.record(
        {
          actorId: actor.userId,
          action: AuditAction.PARTNER_AVAILABILITY_SLOT_UPDATED,
          resourceType: 'PartnerAvailabilitySlot',
          resourceId: record.id,
          details: {
            maxConcurrentCapacity: record.maxConcurrentCapacity,
            bookedCount: record.bookedCount,
            isBlocked: record.isBlocked,
          },
        },
        tx
      );
      return record;
    });
    this.recordLockTrace(tracker);
    return updated;
  }

  // ==========================================================================
  // 6. CONFIGURABLE PLATFORM COMMISSION (5% DEFAULT + 4-TIER OVERRIDES)
  // ==========================================================================

  async adminUpsertCommissionConfig(
    adminActor: { userId: string; role: UserRole },
    rawPayload: unknown
  ) {
    if (
      adminActor.role !== UserRole.SUPER_ADMIN &&
      adminActor.role !== UserRole.FINANCE_ADMIN
    ) {
      throw new AppError('Only SUPER_ADMIN or FINANCE_ADMIN can configure platform commission rates', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
    }

    const input = parseZodOrThrow<ReturnType<typeof upsertCommissionConfigSchema.parse>>(
      upsertCommissionConfigSchema,
      rawPayload
    );

    const tracker = new LockOrderTracker();
    const created = await runSerializableTransaction(async (tx) => {
      tracker.acquire(LockLevel.L1_USER, 'User', adminActor.userId);
      if (input.partnerProfileId) {
        tracker.acquire(
          LockLevel.L4_PARTNER_PROFILE,
          'PartnerProfile',
          input.partnerProfileId
        );
      }
      if (input.serviceCatalogId) {
        tracker.acquire(
          LockLevel.L6_PARTNER_SERVICE_CATALOG,
          'PartnerServiceCatalog',
          input.serviceCatalogId
        );
      }

      // Deactivate any previous active config for the exact same scope target
      const existingActive = await tx.platformCommissionConfig.findMany({
        where: {
          scopeType: input.scopeType,
          ...(input.scopeType === CommissionScopeType.CATEGORY_OVERRIDE
            ? { partnerCategory: input.partnerCategory }
            : {}),
          ...(input.scopeType === CommissionScopeType.PARTNER_OVERRIDE
            ? { partnerProfileId: input.partnerProfileId }
            : {}),
          ...(input.scopeType === CommissionScopeType.SERVICE_OVERRIDE
            ? { serviceCatalogId: input.serviceCatalogId }
            : {}),
          isActive: true,
        },
      });

      const now = new Date();
      for (const prev of existingActive.sort((a, b) => a.id.localeCompare(b.id))) {
        tracker.acquire(
          LockLevel.L8_PLATFORM_COMMISSION_CONFIG,
          'PlatformCommissionConfig',
          prev.id
        );
        await tx.platformCommissionConfig.update({
          where: { id: prev.id },
          data: {
            isActive: false,
            effectiveTo: now,
          },
        });
      }

      const config = await tx.platformCommissionConfig.create({
        data: {
          scopeType: input.scopeType,
          partnerCategory: input.partnerCategory ?? null,
          partnerProfileId: input.partnerProfileId ?? null,
          serviceCatalogId: input.serviceCatalogId ?? null,
          commissionBasisPoints: input.commissionBasisPoints,
          homeVisitFeeCommissionBps: input.homeVisitFeeCommissionBps,
          isActive: true,
          effectiveFrom: now,
          configuredByAdminUserId: adminActor.userId,
          reason: input.reason,
        },
      });

      await auditService.record(
        {
          actorId: adminActor.userId,
          action: AuditAction.PLATFORM_COMMISSION_CONFIG_UPDATED,
          resourceType: 'PlatformCommissionConfig',
          resourceId: config.id,
          details: {
            scopeType: config.scopeType,
            partnerCategory: config.partnerCategory,
            partnerProfileId: config.partnerProfileId,
            serviceCatalogId: config.serviceCatalogId,
            commissionBasisPoints: config.commissionBasisPoints,
            homeVisitFeeCommissionBps: config.homeVisitFeeCommissionBps,
          },
        },
        tx
      );
      return config;
    });
    this.recordLockTrace(tracker);
    return created;
  }

  // ==========================================================================
  // 7. PUBLIC CATALOG DISCOVERY (STRICT VERIFICATION & APPROVAL GATE)
  // ==========================================================================

  async listPublicMarketplaceCatalog(rawQuery: unknown) {
    const query = parseZodOrThrow<ReturnType<typeof publicCatalogSearchQuerySchema.parse>>(
      publicCatalogSearchQuerySchema,
      rawQuery ?? {}
    );

    const now = new Date();
    const verifiedPartners = await prisma.partnerProfile.findMany({
      where: {
        verificationStatus: PartnerVerificationStatus.VERIFIED_APPROVED,
        isPubliclyListed: true,
        isAcceptingBookings: true,
        ...(query.category ? { partnerCategory: query.category } : {}),
        ...(query.city ? { serviceCity: query.city } : {}),
        ...(query.pincode ? { servicePincode: query.pincode } : {}),
      },
    });

    const activePartners = verifiedPartners.filter(
      (p) => new Date(p.licenseExpiryDate).getTime() > now.getTime()
    );
    const partnerMap = new Map(activePartners.map((p) => [p.id, p]));
    if (partnerMap.size === 0) {
      return [];
    }

    const approvedServices = await prisma.partnerServiceCatalog.findMany({
      where: {
        approvalStatus: ServiceApprovalStatus.APPROVED,
        isActive: true,
        basePricePaise: { gte: 100 },

      },
    });

    const labTestCodes = approvedServices
      .filter((service: any) => {
        const partner = partnerMap.get(service.partnerProfileId);
        return partner?.partnerCategory === PartnerCategory.LABORATORY &&
          Boolean(getLabMasterTestByCode(String(service.serviceCode)));
      })
      .map((service: any) => String(service.serviceCode).toUpperCase());
    const clinicalReviews = labTestCodes.length > 0
      ? await prisma.labClinicalReview.findMany({ where: { testCode: { in: labTestCodes } } })
      : [];
    const clinicalReviewByCode = new Map(
      clinicalReviews.map((review: any) => [String(review.testCode).toUpperCase(), review])
    );

    const catalogItems: Array<Record<string, any>> = [];
    for (const svc of approvedServices) {
      const partner = partnerMap.get(svc.partnerProfileId);
      if (!partner) continue;

      if (query.deliveryMode) {
        const matchesMode = partner.partnerCategory === PartnerCategory.LABORATORY
          ? query.deliveryMode === ServiceDeliveryMode.SAMPLE_PICKUP
            ? Boolean(svc.homeCollectionAvailable)
            : query.deliveryMode === ServiceDeliveryMode.CLINIC_OR_FACILITY
              ? Boolean(svc.centerVisitAvailable)
              : svc.deliveryMode === query.deliveryMode
          : svc.deliveryMode === query.deliveryMode;
        if (!matchesMode) continue;
      }

      const slots = await prisma.partnerAvailabilitySlot.findMany({
        where: {
          partnerProfileId: partner.id,
          isBlocked: false,
        },
      });
      const availableSlots = slots.filter(
        (s) =>
          s.bookedCount < s.maxConcurrentCapacity &&
          new Date(s.slotStartTime).getTime() > now.getTime() &&
          (!s.serviceCatalogId || s.serviceCatalogId === svc.id)
      );

      // Do not advertise a laboratory test as bookable when the lab has no
      // future, unblocked slot with remaining capacity. Booking creation also
      // validates the slot, but hiding it here avoids a misleading patient UI.
      if (
        partner.partnerCategory === PartnerCategory.LABORATORY &&
        availableSlots.length === 0
      ) {
        continue;
      }

      const masterTest = partner.partnerCategory === PartnerCategory.LABORATORY
        ? getLabMasterTestByCode(String(svc.serviceCode))
        : null;
      const review = masterTest
        ? clinicalReviewByCode.get(masterTest.testCode.toUpperCase()) as any
        : null;
      const mergedMasterTest = masterTest
        ? {
            ...masterTest,
            clinicalReviewStatus: review?.status ?? 'PENDING_CLINICAL_REVIEW',
            specimenGuide: review
              ? {
                  status: review.status,
                  specimenType: review.specimenType,
                  vacutainerOrContainer: review.tubeOrContainer,
                  additive: review.additive,
                  requiredVolume: review.requiredVolume,
                  collectionMethod: review.collectionMethod,
                  patientPreparation: review.patientPreparation,
                  precautions: review.precautions,
                  storageAndTransport: review.storageAndTransport,
                  rejectionCriteria: review.rejectionCriteria,
                  contraindications: review.contraindications,
                  reviewedBy: review.reviewerUserId,
                  reviewedAt: review.reviewedAt?.toISOString() ?? null,
                }
              : undefined,
          }
        : null;
      const safeMasterMetadata = mergedMasterTest
        ? toPatientSafeLabMasterTest(mergedMasterTest)
        : null;
      const patientFacingLabDescription = masterTest
        ? [
            masterTest.englishName,
            safeMasterMetadata?.patientPreparation ?? safeMasterMetadata?.patientInstructionNotice,
            safeMasterMetadata?.patientPrecautions,
          ].filter(Boolean).join(' | ')
        : svc.description;

      catalogItems.push({
        service: {
          id: svc.id,
          serviceCode: svc.serviceCode,
          title: svc.title,
          titleHindi: svc.titleHindi,
          description: patientFacingLabDescription,
          deliveryMode: svc.deliveryMode,
          homeCollectionAvailable: Boolean(svc.homeCollectionAvailable),
          centerVisitAvailable: Boolean(svc.centerVisitAvailable),
          basePricePaise: svc.basePricePaise,
          homeVisitFeePaise: svc.homeVisitFeePaise,
          durationMinutes: svc.durationMinutes,
          preparationInstructions: safeMasterMetadata?.patientPreparation ??
            safeMasterMetadata?.patientInstructionNotice ??
            (masterTest ? 'Follow the performing laboratory instructions. Do not stop medicines unless the treating clinician instructs you.' : svc.preparationInstructions),
          ...(safeMasterMetadata ? { masterTestMetadata: safeMasterMetadata } : {}),
          createdAt: svc.createdAt,
          updatedAt: svc.updatedAt,
        },
        partner: {
          id: partner.id,
          partnerCategory: partner.partnerCategory,
          displayName: partner.displayName,
          legalBusinessName: partner.legalBusinessName,
          qualificationSummary: partner.qualificationSummary,
          yearsOfExperience: partner.yearsOfExperience,
          serviceCity: partner.serviceCity,
          servicePincode: partner.servicePincode,
          serviceRadiusKm: partner.serviceRadiusKm,
          verifiedAt: partner.verifiedAt,
          isAcceptingBookings: partner.isAcceptingBookings,
        },
        availableSlots: availableSlots.map((slot) => ({
          id: slot.id,
          serviceCatalogId: slot.serviceCatalogId,
          slotStartTime: slot.slotStartTime,
          slotEndTime: slot.slotEndTime,
          maxConcurrentCapacity: slot.maxConcurrentCapacity,
          bookedCount: slot.bookedCount,
        })), 
      });
    }
    return catalogItems;
  }

  // ==========================================================================
  // 8. MARKETPLACE BOOKING CREATION, RESCHEDULE & CANCELLATION
  // ==========================================================================

  async createMarketplaceBooking(
    patientActor: { userId: string; role: UserRole },
    rawPayload: unknown
  ) {
    if (patientActor.role !== UserRole.PATIENT) {
      throw new AppError('Only authenticated PATIENT accounts can create marketplace bookings', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
    }

    const input = parseZodOrThrow<ReturnType<typeof createMarketplaceBookingSchema.parse>>(
      createMarketplaceBookingSchema,
      rawPayload
    );

    // Idempotent replay check before transaction
    const existingByIdempotency = await prisma.marketplaceBooking.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (existingByIdempotency) {
      if (existingByIdempotency.bookedByUserId !== patientActor.userId) {
        throw new AppError('Idempotency key already used by another actor', 409, ErrorCodes.CONFLICT);
      }
      return this.sanitizeBooking(existingByIdempotency, {
        viewerRole: patientActor.role,
        isPatientOwner: true,
      });
    }

    const tracker = new LockOrderTracker();
    try {
      const created = await runSerializableTransaction(async (tx) => {
        // L1 -> L2 -> L3 -> L4 -> L6 -> L8 -> L9 -> L10
        tracker.acquire(LockLevel.L1_USER, 'User', patientActor.userId);
        const patient = await tx.patient.findUnique({
          where: { userId: patientActor.userId },
        });
        if (!patient) {
          throw new AppError('Complete your Patient Identity profile before booking marketplace services', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
        }
        tracker.acquire(LockLevel.L2_PATIENT, 'Patient', patient.id);

        const consent = await tx.patientConsent.findUnique({
          where: {
            patientUserId_purpose: {
              patientUserId: patientActor.userId,
              purpose: ConsentPurpose.MARKETPLACE_SERVICE_DELIVERY,
            },
          },
        });
        if (!consent || !consent.isGranted) {
          throw new AppError('Active MARKETPLACE_SERVICE_DELIVERY patient consent is required before booking', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
        }
        tracker.acquire(LockLevel.L3_PATIENT_CONSENT, 'PatientConsent', consent.id);

        tracker.acquire(
          LockLevel.L4_PARTNER_PROFILE,
          'PartnerProfile',
          input.partnerProfileId
        );
        const partner = await tx.partnerProfile.findUnique({
          where: { id: input.partnerProfileId },
        });
        if (!partner) {
          throw new AppError('Partner profile not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
        }
        if (
          partner.verificationStatus !== PartnerVerificationStatus.VERIFIED_APPROVED ||
          !partner.isPubliclyListed ||
          !partner.isAcceptingBookings
        ) {
          throw new AppError('Partner is not verified or not accepting marketplace bookings', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
        }
        if (new Date(partner.licenseExpiryDate).getTime() <= Date.now()) {
          throw new AppError('Partner professional license has expired', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
        }

        tracker.acquire(
          LockLevel.L6_PARTNER_SERVICE_CATALOG,
          'PartnerServiceCatalog',
          input.serviceCatalogId
        );
        const service = await tx.partnerServiceCatalog.findUnique({
          where: { id: input.serviceCatalogId },
        });
        if (!service || service.partnerProfileId !== partner.id) {
          throw new AppError('Service catalog item not found for this partner', 404, ErrorCodes.RESOURCE_NOT_FOUND);
        }
        if (
          service.approvalStatus !== ServiceApprovalStatus.APPROVED ||
          !service.isActive ||
          service.basePricePaise < 100
        ) {
          throw new AppError('Service catalog item is not approved or is inactive', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
        }

        const isLabDiagnosticService =
          partner.partnerCategory === PartnerCategory.LABORATORY &&
          Boolean(getLabMasterTestByCode(String(service.serviceCode)));
        const bookingDeliveryMode =
          isLabDiagnosticService
            ? input.fulfillmentMode === 'CENTER_VISIT'
              ? ServiceDeliveryMode.CLINIC_OR_FACILITY
              : input.fulfillmentMode === 'HOME_SAMPLE_COLLECTION'
                ? ServiceDeliveryMode.SAMPLE_PICKUP
                : service.deliveryMode
            : service.deliveryMode;

        if (isLabDiagnosticService) {
          const isHomeSample = bookingDeliveryMode === ServiceDeliveryMode.SAMPLE_PICKUP;
          const isCenterVisit = bookingDeliveryMode === ServiceDeliveryMode.CLINIC_OR_FACILITY;
          const homeCollectionEnabled = service.homeCollectionAvailable ?? service.deliveryMode === ServiceDeliveryMode.SAMPLE_PICKUP;
          const centerVisitEnabled = service.centerVisitAvailable ?? service.deliveryMode === ServiceDeliveryMode.CLINIC_OR_FACILITY;
          if (isHomeSample && !homeCollectionEnabled) {
            throw new AppError('This laboratory does not offer home sample collection for this test', 400, ErrorCodes.VALIDATION_ERROR);
          }
          if (isCenterVisit && !centerVisitEnabled) {
            throw new AppError('This laboratory does not offer this test at its center', 400, ErrorCodes.VALIDATION_ERROR);
          }
          if (!isHomeSample && !isCenterVisit) {
            throw new AppError('Choose either home sample collection or center visit', 400, ErrorCodes.VALIDATION_ERROR);
          }
          if (isHomeSample && (!input.patientAddress || input.patientAddress.trim().length < 5)) {
            throw new AppError('A complete address is required for home sample collection', 400, ErrorCodes.VALIDATION_ERROR);
          }
        }

        const commissionConfig = await this.resolveEffectiveCommissionConfig(tx, {
          serviceCatalogId: service.id,
          partnerProfileId: partner.id,
          partnerCategory: partner.partnerCategory,
          adminFallbackUserId: partner.verifiedByAdminUserId ?? patientActor.userId,
        });
        tracker.acquire(
          LockLevel.L8_PLATFORM_COMMISSION_CONFIG,
          'PlatformCommissionConfig',
          commissionConfig.id
        );

        tracker.acquire(
          LockLevel.L9_PARTNER_AVAILABILITY_SLOT,
          'PartnerAvailabilitySlot',
          input.availabilitySlotId
        );
        const slot = await tx.partnerAvailabilitySlot.findUnique({
          where: { id: input.availabilitySlotId },
        });
        if (!slot || slot.partnerProfileId !== partner.id) {
          throw new AppError('Availability slot not found for this partner', 404, ErrorCodes.RESOURCE_NOT_FOUND);
        }
        if (slot.isBlocked) {
          throw new AppError('Availability slot is blocked', 409, ErrorCodes.CONFLICT);
        }
        if (slot.serviceCatalogId && slot.serviceCatalogId !== service.id) {
          throw new AppError('Availability slot is restricted to a different service catalog item', 400, ErrorCodes.VALIDATION_ERROR);
        }
        if (slot.bookedCount >= slot.maxConcurrentCapacity) {
          throw new AppError('Availability slot has reached maximum concurrent capacity', 409, ErrorCodes.CONFLICT);
        }

        // Sweep-Line peak point-in-time concurrency check across all active overlapping bookings for partner
        const existingPartnerBookings = await tx.marketplaceBooking.findMany({
          where: { partnerProfileId: partner.id },
        });
        const activeIntervals = existingPartnerBookings
          .filter((b) => ACTIVE_CAPACITY_BOOKING_STATUSES.has(b.bookingStatus))
          .map((b) => ({
            startDateTime: new Date(b.startDateTime),
            endDateTime: new Date(b.endDateTime),
          }));

        const candidateWindow = {
          startDateTime: new Date(slot.slotStartTime),
          endDateTime: new Date(slot.slotEndTime),
        };
        const peakConcurrency = this.computePeakPointInTimeConcurrency(
          activeIntervals,
          candidateWindow
        );
        const effectiveCap = INDIVIDUAL_PRACTITIONER_CATEGORIES.has(partner.partnerCategory)
          ? 1
          : slot.maxConcurrentCapacity;

        if (peakConcurrency > effectiveCap) {
          throw new AppError(`Peak point-in-time concurrency (${peakConcurrency}) exceeds partner capacity (${effectiveCap})`, 409, ErrorCodes.CONFLICT);
        }

        // Server-side authoritative pricing & commission breakdown
        const quotedHomeVisitFeePaise =
          bookingDeliveryMode === ServiceDeliveryMode.HOME_VISIT ||
          bookingDeliveryMode === ServiceDeliveryMode.SAMPLE_PICKUP ||
          bookingDeliveryMode === ServiceDeliveryMode.MEDICINE_DELIVERY
            ? service.homeVisitFeePaise
            : 0;

        const breakdown = this.computeBookingCommissionBreakdown({
          commissionConfig,
          quotedBasePricePaise: service.basePricePaise,
          quotedHomeVisitFeePaise,
        });

        await tx.partnerAvailabilitySlot.update({
          where: { id: slot.id },
          data: { bookedCount: { increment: 1 } },
        });

        const booking = await tx.marketplaceBooking.create({
          data: {
            idempotencyKey: input.idempotencyKey,
            patientId: patient.id,
            bookedByUserId: patientActor.userId,
            consentId: consent.id,
            partnerProfileId: partner.id,
            partnerCategorySnapshot: partner.partnerCategory,
            serviceCatalogId: service.id,
            availabilitySlotId: slot.id,
            deliveryMode: bookingDeliveryMode,
            startDateTime: slot.slotStartTime,
            endDateTime: slot.slotEndTime,
            patientAddressEncrypted:
              isLabDiagnosticService && bookingDeliveryMode === ServiceDeliveryMode.CLINIC_OR_FACILITY
                ? null
                : input.patientAddress
                  ? encryptFieldAes256Gcm(input.patientAddress)
                  : null,
            clinicalNotesEncrypted: input.clinicalNotes
              ? encryptFieldAes256Gcm(input.clinicalNotes)
              : null,
            quotedBasePricePaise: breakdown.quotedBasePricePaise,
            quotedHomeVisitFeePaise: breakdown.quotedHomeVisitFeePaise,
            grossTotalAmountPaise: breakdown.grossTotalAmountPaise,
            appliedCommissionConfigId: breakdown.appliedCommissionConfigId,
            appliedCommissionBps: breakdown.appliedCommissionBps,
            appliedHomeVisitCommissionBps: breakdown.appliedHomeVisitCommissionBps,
            platformServiceCommissionPaise: breakdown.platformServiceCommissionPaise,
            platformHomeVisitCommissionPaise: breakdown.platformHomeVisitCommissionPaise,
            platformCommissionPaise: breakdown.platformCommissionPaise,
            partnerServiceSharePaise: breakdown.partnerServiceSharePaise,
            partnerHomeVisitSharePaise: breakdown.partnerHomeVisitSharePaise,
            partnerNetPayablePaise: breakdown.partnerNetPayablePaise,
            bookingStatus: MarketplaceBookingStatus.PENDING_PAYMENT,
            paymentStatus: MarketplacePaymentStatus.UNPAID,
            refundStatus: MarketplaceRefundStatus.NONE,
            settlementStatus: MarketplaceSettlementStatus.NOT_ELIGIBLE,
            paymentExpiresAt: new Date(Date.now() + BOOKING_PAYMENT_EXPIRY_MS),
          },
        });
        tracker.acquire(
          LockLevel.L10_MARKETPLACE_BOOKING,
          'MarketplaceBooking',
          booking.id
        );

        await auditService.record(
          {
            actorId: patientActor.userId,
            action: AuditAction.MARKETPLACE_BOOKING_CREATED,
            resourceType: 'MarketplaceBooking',
            resourceId: booking.id,
            details: {
              partnerProfileId: partner.id,
              serviceCatalogId: service.id,
              availabilitySlotId: slot.id,
              grossTotalAmountPaise: booking.grossTotalAmountPaise,
              platformCommissionPaise: booking.platformCommissionPaise,
              partnerNetPayablePaise: booking.partnerNetPayablePaise,
              appliedCommissionBps: booking.appliedCommissionBps,
            },
          },
          tx
        );

        return booking;
      });
      this.recordLockTrace(tracker);
      return this.sanitizeBooking(created, {
        viewerRole: patientActor.role,
        isPatientOwner: true,
      });
    } catch (err) {
      if (isPrismaUniqueConstraintError(err)) {
        const replay = await prisma.marketplaceBooking.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
        });
        if (replay && replay.bookedByUserId === patientActor.userId) {
          return this.sanitizeBooking(replay, {
            viewerRole: patientActor.role,
            isPatientOwner: true,
          });
        }
        throw new AppError('Conflicting booking or overlapping time window for individual practitioner', 409, ErrorCodes.CONFLICT);
      }
      throw err;
    }
  }

  /**
   * Reschedules an existing pre-service booking to a new availability slot.
   * Locks oldSlotId and newSlotId in strict lexicographical UUID order at L9 before locking
   * MarketplaceBooking at L10 and writing an immutable BookingRescheduleReceipt at L11.
   */
  async rescheduleMarketplaceBooking(
    actor: { userId: string; role: UserRole },
    bookingId: string,
    rawPayload: unknown
  ) {
    const input = parseZodOrThrow<ReturnType<typeof rescheduleMarketplaceBookingSchema.parse>>(
      rescheduleMarketplaceBookingSchema,
      rawPayload
    );

    const existingReceipt = await prisma.bookingRescheduleReceipt.findUnique({
      where: { rescheduleIdempotencyKey: input.rescheduleIdempotencyKey },
    });
    if (existingReceipt) {
      const b = await prisma.marketplaceBooking.findUnique({
        where: { id: existingReceipt.bookingId },
      });
      if (!b) {
        throw new AppError('Booking not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
      }
      const partnerForReplay = await prisma.partnerProfile.findUnique({
        where: { id: b.partnerProfileId },
      });
      const isPatientOwnerReplay = b.bookedByUserId === actor.userId;
      const isPartnerOwnerReplay = partnerForReplay?.userId === actor.userId;
      const isAdminReplay =
        actor.role === UserRole.SUPER_ADMIN || actor.role === UserRole.OPERATIONS_ADMIN;
      if (!isPatientOwnerReplay && !isPartnerOwnerReplay && !isAdminReplay) {
        throw new AppError(
          'Not authorized to reschedule this marketplace booking',
          403,
          ErrorCodes.INSUFFICIENT_PERMISSIONS
        );
      }
      await assertActivePatientConsent(
        prisma,
        b.bookedByUserId,
        ConsentPurpose.MARKETPLACE_SERVICE_DELIVERY
      );
      return {
        booking: this.sanitizeBooking(b, {
          viewerRole: actor.role,
          isPatientOwner: isPatientOwnerReplay,
        }),
        receipt: existingReceipt,
      };
    }

    const preReadBooking = await prisma.marketplaceBooking.findUnique({
      where: { id: bookingId },
    });
    if (!preReadBooking) {
      throw new AppError('Marketplace booking not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
    }

    if (actor.role === UserRole.PATIENT && preReadBooking.bookedByUserId !== actor.userId) {
      throw new AppError(
        'Not authorized to reschedule another patient\'s marketplace booking',
        403,
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }

    const tracker = new LockOrderTracker();
    const result = await runSerializableTransaction(async (tx) => {
      tracker.acquire(LockLevel.L1_USER, 'User', actor.userId);

      const activeConsent = await assertActivePatientConsent(
        tx,
        preReadBooking.bookedByUserId,
        ConsentPurpose.MARKETPLACE_SERVICE_DELIVERY
      );
      tracker.acquire(LockLevel.L3_PATIENT_CONSENT, 'PatientConsent', activeConsent.id);

      tracker.acquire(
        LockLevel.L4_PARTNER_PROFILE,
        'PartnerProfile',
        preReadBooking.partnerProfileId
      );

      const oldSlotId = preReadBooking.availabilitySlotId;
      const newSlotId = input.newAvailabilitySlotId;
      if (oldSlotId === newSlotId) {
        throw new AppError('newAvailabilitySlotId must be different from the current availabilitySlotId', 400, ErrorCodes.VALIDATION_ERROR);
      }

      // Lexicographical lock ordering at L9 (PartnerAvailabilitySlot)
      const [firstSlotId, secondSlotId] =
        oldSlotId < newSlotId ? [oldSlotId, newSlotId] : [newSlotId, oldSlotId];
      tracker.acquire(
        LockLevel.L9_PARTNER_AVAILABILITY_SLOT,
        'PartnerAvailabilitySlot',
        firstSlotId
      );
      tracker.acquire(
        LockLevel.L9_PARTNER_AVAILABILITY_SLOT,
        'PartnerAvailabilitySlot',
        secondSlotId
      );

      const oldSlot = await tx.partnerAvailabilitySlot.findUnique({
        where: { id: oldSlotId },
      });
      const newSlot = await tx.partnerAvailabilitySlot.findUnique({
        where: { id: newSlotId },
      });
      if (!oldSlot || !newSlot || newSlot.partnerProfileId !== preReadBooking.partnerProfileId) {
        throw new AppError('Target availability slot not found for this partner', 404, ErrorCodes.RESOURCE_NOT_FOUND);
      }
      if (newSlot.isBlocked || newSlot.bookedCount >= newSlot.maxConcurrentCapacity) {
        throw new AppError('Target availability slot is blocked or at full capacity', 409, ErrorCodes.CONFLICT);
      }

      tracker.acquire(LockLevel.L10_MARKETPLACE_BOOKING, 'MarketplaceBooking', bookingId);
      const booking = await tx.marketplaceBooking.findUnique({ where: { id: bookingId } });
      if (!booking) {
        throw new AppError('Marketplace booking not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
      }

      const partner = await tx.partnerProfile.findUnique({
        where: { id: booking.partnerProfileId },
      });
      const isPatientOwner = booking.bookedByUserId === actor.userId;
      const isPartnerOwner = partner?.userId === actor.userId;
      const isAdmin =
        actor.role === UserRole.SUPER_ADMIN || actor.role === UserRole.OPERATIONS_ADMIN;

      if (!isPatientOwner && !isPartnerOwner && !isAdmin) {
        throw new AppError('Not authorized to reschedule this marketplace booking', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
      }

      const allowedRescheduleStatuses = new Set<MarketplaceBookingStatus>([
        MarketplaceBookingStatus.PENDING_PAYMENT,
        MarketplaceBookingStatus.PAYMENT_SUBMITTED_AWAITING_VERIFICATION,
        MarketplaceBookingStatus.CONFIRMED,
        MarketplaceBookingStatus.PARTNER_ACCEPTED,
      ]);
      if (!allowedRescheduleStatuses.has(booking.bookingStatus)) {
        throw new AppError(`Cannot reschedule booking in status ${booking.bookingStatus}`, 409, ErrorCodes.CONFLICT);
      }

      // Sweep-Line check excluding the current booking being moved
      const otherBookings = (
        await tx.marketplaceBooking.findMany({
          where: { partnerProfileId: booking.partnerProfileId },
        })
      ).filter(
        (b) =>
          b.id !== booking.id && ACTIVE_CAPACITY_BOOKING_STATUSES.has(b.bookingStatus)
      );

      const peak = this.computePeakPointInTimeConcurrency(
        otherBookings.map((b) => ({
          startDateTime: new Date(b.startDateTime),
          endDateTime: new Date(b.endDateTime),
        })),
        {
          startDateTime: new Date(newSlot.slotStartTime),
          endDateTime: new Date(newSlot.slotEndTime),
        }
      );
      const cap = INDIVIDUAL_PRACTITIONER_CATEGORIES.has(booking.partnerCategorySnapshot)
        ? 1
        : newSlot.maxConcurrentCapacity;
      if (peak > cap) {
        throw new AppError(`Peak concurrency (${peak}) on target slot exceeds capacity (${cap})`, 409, ErrorCodes.CONFLICT);
      }

      // Decrement old slot and increment new slot in the same lexicographical order
      if (oldSlotId < newSlotId) {
        await tx.partnerAvailabilitySlot.update({
          where: { id: oldSlotId },
          data: { bookedCount: Math.max(0, oldSlot.bookedCount - 1) },
        });
        await tx.partnerAvailabilitySlot.update({
          where: { id: newSlotId },
          data: { bookedCount: { increment: 1 } },
        });
      } else {
        await tx.partnerAvailabilitySlot.update({
          where: { id: newSlotId },
          data: { bookedCount: { increment: 1 } },
        });
        await tx.partnerAvailabilitySlot.update({
          where: { id: oldSlotId },
          data: { bookedCount: Math.max(0, oldSlot.bookedCount - 1) },
        });
      }

      const updatedBooking = await tx.marketplaceBooking.update({
        where: { id: booking.id },
        data: {
          availabilitySlotId: newSlot.id,
          startDateTime: newSlot.slotStartTime,
          endDateTime: newSlot.slotEndTime,
        },
      });

      const receipt = await tx.bookingRescheduleReceipt.create({
        data: {
          bookingId: booking.id,
          rescheduleIdempotencyKey: input.rescheduleIdempotencyKey,
          oldAvailabilitySlotId: oldSlot.id,
          newAvailabilitySlotId: newSlot.id,
          oldStartDateTime: booking.startDateTime,
          oldEndDateTime: booking.endDateTime,
          newStartDateTime: newSlot.slotStartTime,
          newEndDateTime: newSlot.slotEndTime,
          rescheduledByUserId: actor.userId,
          reason: input.reason,
        },
      });
      tracker.acquire(
        LockLevel.L11_BOOKING_RESCHEDULE_RECEIPT,
        'BookingRescheduleReceipt',
        receipt.id
      );

      await auditService.record(
        {
          actorId: actor.userId,
          action: AuditAction.MARKETPLACE_BOOKING_RESCHEDULED,
          resourceType: 'MarketplaceBooking',
          resourceId: booking.id,
          details: {
            receiptId: receipt.id,
            oldAvailabilitySlotId: oldSlot.id,
            newAvailabilitySlotId: newSlot.id,
          },
        },
        tx
      );

      return { booking: updatedBooking, receipt };
    });

    this.recordLockTrace(tracker);
    return {
      booking: this.sanitizeBooking(result.booking, {
        viewerRole: actor.role,
        isPatientOwner: result.booking.bookedByUserId === actor.userId,
      }),
      receipt: result.receipt,
    };
  }

  async cancelMarketplaceBooking(
    actor: { userId: string; role: UserRole },
    bookingId: string,
    rawPayload: unknown
  ) {
    const input = parseZodOrThrow<ReturnType<typeof cancelMarketplaceBookingSchema.parse>>(
      cancelMarketplaceBookingSchema,
      rawPayload
    );

    const preBooking = await prisma.marketplaceBooking.findUnique({ where: { id: bookingId } });
    if (!preBooking) {
      throw new AppError('Marketplace booking not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
    }

    const tracker = new LockOrderTracker();
    const updated = await runSerializableTransaction(async (tx) => {
      tracker.acquire(LockLevel.L1_USER, 'User', actor.userId);
      tracker.acquire(
        LockLevel.L4_PARTNER_PROFILE,
        'PartnerProfile',
        preBooking.partnerProfileId
      );
      tracker.acquire(
        LockLevel.L9_PARTNER_AVAILABILITY_SLOT,
        'PartnerAvailabilitySlot',
        preBooking.availabilitySlotId
      );
      tracker.acquire(LockLevel.L10_MARKETPLACE_BOOKING, 'MarketplaceBooking', bookingId);

      const booking = await tx.marketplaceBooking.findUnique({ where: { id: bookingId } });
      if (!booking) {
        throw new AppError('Marketplace booking not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
      }

      // Authorize the caller before every early return. Even terminal bookings
      // contain encrypted patient address and clinical notes in the sanitized response.
      const partner = await tx.partnerProfile.findUnique({
        where: { id: booking.partnerProfileId },
      });
      const isPatientOwner = booking.bookedByUserId === actor.userId;
      const isPartnerOwner = partner?.userId === actor.userId;
      const isAdmin =
        actor.role === UserRole.SUPER_ADMIN ||
        actor.role === UserRole.OPERATIONS_ADMIN ||
        actor.role === UserRole.CLINICAL_ADMIN;
      if (!isPatientOwner && !isPartnerOwner && !isAdmin) {
        throw new AppError('Not authorized to cancel this marketplace booking', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
      }

      if (SLOT_RELEASE_TERMINAL_STATUSES.has(booking.bookingStatus)) {
        return booking;
      }

      const nonCancellableStatuses = new Set<MarketplaceBookingStatus>([
        MarketplaceBookingStatus.IN_PROGRESS,
        MarketplaceBookingStatus.SERVICE_COMPLETED_PENDING_PATIENT_CONFIRMATION,
        MarketplaceBookingStatus.UNRESPONSIVE_ESCALATED_ADMIN_REVIEW,
        MarketplaceBookingStatus.COMPLETED,
        MarketplaceBookingStatus.DISPUTED,
      ]);
      if (nonCancellableStatuses.has(booking.bookingStatus)) {
        throw new AppError(`Cannot cancel booking once service reaches ${booking.bookingStatus}`, 409, ErrorCodes.CONFLICT);
      }

      let targetStatus: MarketplaceBookingStatus;
      if (isPatientOwner) {
        targetStatus = MarketplaceBookingStatus.CANCELLED_BY_PATIENT;
      } else if (isPartnerOwner) {
        targetStatus = MarketplaceBookingStatus.CANCELLED_BY_PARTNER;
      } else {
        targetStatus = MarketplaceBookingStatus.CANCELLED_BY_ADMIN;
      }

      const slot = await tx.partnerAvailabilitySlot.findUnique({
        where: { id: booking.availabilitySlotId },
      });
      if (slot && slot.bookedCount > 0) {
        await tx.partnerAvailabilitySlot.update({
          where: { id: slot.id },
          data: { bookedCount: Math.max(0, slot.bookedCount - 1) },
        });
      }

      const record = await tx.marketplaceBooking.update({
        where: { id: bookingId },
        data: {
          bookingStatus: targetStatus,
          cancelledAt: new Date(),
          cancelledByUserId: actor.userId,
          cancellationReason: input.cancellationReason,
        },
      });

      await auditService.record(
        {
          actorId: actor.userId,
          action: AuditAction.MARKETPLACE_BOOKING_CANCELLED,
          resourceType: 'MarketplaceBooking',
          resourceId: bookingId,
          details: {
            bookingStatus: targetStatus,
            availabilitySlotId: booking.availabilitySlotId,
          },
        },
        tx
      );
      return record;
    });
    this.recordLockTrace(tracker);
    const partnerOwner = await prisma.partnerProfile.findUnique({
      where: { id: updated.partnerProfileId },
    });
    if (partnerOwner?.userId === actor.userId) {
      return this.sanitizePartnerBooking(updated, actor.role);
    }
    return this.sanitizeBooking(updated, {
      viewerRole: actor.role,
      isPatientOwner: updated.bookedByUserId === actor.userId,
    });
  }

  /**
   * Expires an unpaid booking whose `paymentExpiresAt` deadline has passed and releases slot capacity.
   */
  async expireUnpaidBooking(bookingId: string, actorUserId: string) {
    const preBooking = await prisma.marketplaceBooking.findUnique({ where: { id: bookingId } });
    if (!preBooking) {
      throw new AppError('Marketplace booking not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
    }

    const tracker = new LockOrderTracker();
    const expired = await runSerializableTransaction(async (tx) => {
      tracker.acquire(
        LockLevel.L9_PARTNER_AVAILABILITY_SLOT,
        'PartnerAvailabilitySlot',
        preBooking.availabilitySlotId
      );
      tracker.acquire(LockLevel.L10_MARKETPLACE_BOOKING, 'MarketplaceBooking', bookingId);

      const booking = await tx.marketplaceBooking.findUnique({ where: { id: bookingId } });
      if (!booking) {
        throw new AppError('Marketplace booking not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
      }
      if (booking.bookingStatus !== MarketplaceBookingStatus.PENDING_PAYMENT) {
        throw new AppError(`Only PENDING_PAYMENT bookings can expire unpaid (current: ${booking.bookingStatus})`, 409, ErrorCodes.CONFLICT);
      }

      const slot = await tx.partnerAvailabilitySlot.findUnique({
        where: { id: booking.availabilitySlotId },
      });
      if (slot && slot.bookedCount > 0) {
        await tx.partnerAvailabilitySlot.update({
          where: { id: slot.id },
          data: { bookedCount: Math.max(0, slot.bookedCount - 1) },
        });
      }

      const updated = await tx.marketplaceBooking.update({
        where: { id: bookingId },
        data: {
          bookingStatus: MarketplaceBookingStatus.EXPIRED_UNPAID,
          cancelledAt: new Date(),
          cancellationReason: 'Payment window expired without payment submission',
        },
      });

      await auditService.record(
        {
          actorId: actorUserId,
          action: AuditAction.MARKETPLACE_BOOKING_STATUS_UPDATED,
          resourceType: 'MarketplaceBooking',
          resourceId: bookingId,
          details: {
            bookingStatus: MarketplaceBookingStatus.EXPIRED_UNPAID,
          },
        },
        tx
      );
      return updated;
    });
    this.recordLockTrace(tracker);
    return expired;
  }

  // ==========================================================================
  // 9. PAYMENT SUBMISSION, ADMIN VERIFICATION & RAW-BYTE WEBHOOKS
  // ==========================================================================

  async submitBookingPayment(
    actor: { userId: string; role: UserRole },
    bookingId: string,
    rawPayload: unknown
  ) {
    const input = parseZodOrThrow<ReturnType<typeof submitBookingPaymentSchema.parse>>(
      submitBookingPaymentSchema,
      rawPayload
    );

    // Patient-facing submissions are manual UTR references only. Gateway events
    // must enter through the signed raw-byte webhook endpoint, never this route.
    if (input.channelType !== PaymentChannelType.MANUAL_UTR_VERIFIED) {
      throw new AppError(
        'Patient payment submission only accepts manual UPI / bank UTR references',
        400,
        ErrorCodes.VALIDATION_ERROR
      );
    }

    const existingByIdempotency = await prisma.paymentLedgerEntry.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (existingByIdempotency) {
      const sameSubmission =
        existingByIdempotency.bookingId === bookingId &&
        existingByIdempotency.submittedByUserId === actor.userId &&
        existingByIdempotency.amountPaise === input.amountPaise &&
        existingByIdempotency.channelType === PaymentChannelType.MANUAL_UTR_VERIFIED &&
        existingByIdempotency.externalReferenceUtr === input.externalReferenceUtr;

      if (!sameSubmission) {
        throw new AppError(
          'Idempotency key is already associated with a different payment submission',
          409,
          ErrorCodes.CONFLICT
        );
      }
      return existingByIdempotency;
    }

    const tracker = new LockOrderTracker();
    try {
      const entry = await runSerializableTransaction(async (tx) => {
        tracker.acquire(LockLevel.L1_USER, 'User', actor.userId);
        tracker.acquire(LockLevel.L10_MARKETPLACE_BOOKING, 'MarketplaceBooking', bookingId);

        const booking = await tx.marketplaceBooking.findUnique({ where: { id: bookingId } });
        if (!booking) {
          throw new AppError('Marketplace booking not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
        }
        if (
          booking.bookedByUserId !== actor.userId &&
          actor.role !== UserRole.SUPER_ADMIN &&
          actor.role !== UserRole.FINANCE_ADMIN
        ) {
          throw new AppError('Only the booking patient or FINANCE_ADMIN can submit payment', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
        }
        if (booking.bookingStatus !== MarketplaceBookingStatus.PENDING_PAYMENT) {
          throw new AppError(`Cannot submit payment for booking in status ${booking.bookingStatus}`, 409, ErrorCodes.CONFLICT);
        }
        if (input.amountPaise !== booking.grossTotalAmountPaise) {
          throw new AppError(`Payment amount (${input.amountPaise} paise) must match exact booking grossTotalAmountPaise (${booking.grossTotalAmountPaise} paise)`, 400, ErrorCodes.VALIDATION_ERROR);
        }

        const ledgerEntry = await tx.paymentLedgerEntry.create({
          data: {
            bookingId: booking.id,
            idempotencyKey: input.idempotencyKey,
            entryType: PaymentLedgerEntryType.COLLECTION_CREDIT,
            amountPaise: input.amountPaise,
            channelType: input.channelType,
            externalReferenceUtr: input.externalReferenceUtr,
            gatewaySignatureVerified: false,
            verificationStatus: PaymentVerificationStatus.PENDING,
            submittedByUserId: actor.userId,
          },
        });
        tracker.acquire(
          LockLevel.L12_PAYMENT_LEDGER_ENTRY,
          'PaymentLedgerEntry',
          ledgerEntry.id
        );

        await tx.marketplaceBooking.update({
          where: { id: booking.id },
          data: {
            bookingStatus: MarketplaceBookingStatus.PAYMENT_SUBMITTED_AWAITING_VERIFICATION,
            paymentStatus: MarketplacePaymentStatus.PAYMENT_PENDING_VERIFICATION,
          },
        });

        await auditService.record(
          {
            actorId: actor.userId,
            action: AuditAction.MARKETPLACE_PAYMENT_SUBMITTED,
            resourceType: 'PaymentLedgerEntry',
            resourceId: ledgerEntry.id,
            details: {
              bookingId: booking.id,
              amountPaise: ledgerEntry.amountPaise,
              channelType: ledgerEntry.channelType,
              externalReferenceUtr: ledgerEntry.externalReferenceUtr,
            },
          },
          tx
        );

        return ledgerEntry;
      });
      this.recordLockTrace(tracker);
      return entry;
    } catch (err) {
      if (isPrismaUniqueConstraintError(err)) {
        throw new AppError('Duplicate payment UTR reference or idempotency key', 409, ErrorCodes.CONFLICT);
      }
      throw err;
    }
  }

  /**
   * Verifies or rejects a submitted payment.
   * Handles the late-payment race condition: if the booking already transitioned to
   * `EXPIRED_UNPAID` or `CANCELLED_*`, verification marks the payment `PAID_VERIFIED`
   * AND immediately transitions the booking to `REFUND_PENDING` / `REFUND_REQUESTED`
   * without resurrecting the released slot capacity or creating a partner settlement ledger.
   */
  async adminVerifyPayment(
    adminActor: { userId: string; role: UserRole },
    paymentLedgerEntryId: string,
    rawPayload: unknown
  ) {
    if (
      adminActor.role !== UserRole.SUPER_ADMIN &&
      adminActor.role !== UserRole.FINANCE_ADMIN
    ) {
      throw new AppError('Only SUPER_ADMIN or FINANCE_ADMIN can verify payment ledger entries', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
    }

    const input = parseZodOrThrow<ReturnType<typeof adminVerifyPaymentSchema.parse>>(
      adminVerifyPaymentSchema,
      rawPayload
    );

    const preEntry = await prisma.paymentLedgerEntry.findUnique({
      where: { id: paymentLedgerEntryId },
    });
    if (!preEntry) {
      throw new AppError('Payment ledger entry not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
    }
    const preBooking = await prisma.marketplaceBooking.findUnique({
      where: { id: preEntry.bookingId },
    });
    if (!preBooking) {
      throw new AppError('Booking not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
    }

    const tracker = new LockOrderTracker();
    const result = await runSerializableTransaction(async (tx) => {
      tracker.acquire(LockLevel.L1_USER, 'User', adminActor.userId);
      tracker.acquire(
        LockLevel.L9_PARTNER_AVAILABILITY_SLOT,
        'PartnerAvailabilitySlot',
        preBooking.availabilitySlotId
      );
      tracker.acquire(
        LockLevel.L10_MARKETPLACE_BOOKING,
        'MarketplaceBooking',
        preBooking.id
      );
      tracker.acquire(
        LockLevel.L12_PAYMENT_LEDGER_ENTRY,
        'PaymentLedgerEntry',
        paymentLedgerEntryId
      );

      const entry = await tx.paymentLedgerEntry.findUnique({
        where: { id: paymentLedgerEntryId },
      });
      const booking = await tx.marketplaceBooking.findUnique({
        where: { id: preBooking.id },
      });
      if (!entry || !booking) {
        throw new AppError('Payment entry or booking not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
      }
      if (entry.verificationStatus !== PaymentVerificationStatus.PENDING) {
        throw new AppError(`Payment ledger entry already in terminal status ${entry.verificationStatus}`, 409, ErrorCodes.CONFLICT);
      }

      if (input.decision === 'REJECT') {
        const updatedEntry = await tx.paymentLedgerEntry.update({
          where: { id: entry.id },
          data: {
            verificationStatus: PaymentVerificationStatus.REJECTED,
            verifiedByAdminUserId: adminActor.userId,
            verifiedAt: new Date(),
            rejectionReason: input.rejectionReason ?? 'Payment UTR rejected by Finance Admin',
          },
        });

        const slot = await tx.partnerAvailabilitySlot.findUnique({
          where: { id: booking.availabilitySlotId },
        });
        if (
          slot &&
          slot.bookedCount > 0 &&
          !SLOT_RELEASE_TERMINAL_STATUSES.has(booking.bookingStatus)
        ) {
          await tx.partnerAvailabilitySlot.update({
            where: { id: slot.id },
            data: { bookedCount: Math.max(0, slot.bookedCount - 1) },
          });
        }

        const updatedBooking = await tx.marketplaceBooking.update({
          where: { id: booking.id },
          data: {
            bookingStatus: MarketplaceBookingStatus.CANCELLED_BY_ADMIN,
            paymentStatus: MarketplacePaymentStatus.PAYMENT_FAILED,
            cancelledAt: new Date(),
            cancelledByUserId: adminActor.userId,
            cancellationReason: input.rejectionReason ?? 'Payment verification failed',
          },
        });

        await auditService.record(
          {
            actorId: adminActor.userId,
            action: AuditAction.MARKETPLACE_PAYMENT_FAILED,
            resourceType: 'PaymentLedgerEntry',
            resourceId: entry.id,
            details: {
              bookingId: booking.id,
              rejectionReason: updatedEntry.rejectionReason,
            },
          },
          tx
        );

        return { entry: updatedEntry, booking: updatedBooking, settlement: null, autoRefundRequest: null };
      }

      // VERIFY path
      const updatedEntry = await tx.paymentLedgerEntry.update({
        where: { id: entry.id },
        data: {
          verificationStatus: PaymentVerificationStatus.VERIFIED,
          verifiedByAdminUserId: adminActor.userId,
          verifiedAt: new Date(),
        },
      });

      // Late payment on an already expired or cancelled booking -> Auto Refund Queue
      if (SLOT_RELEASE_TERMINAL_STATUSES.has(booking.bookingStatus)) {
        const updatedBooking = await tx.marketplaceBooking.update({
          where: { id: booking.id },
          data: {
            paymentStatus: MarketplacePaymentStatus.REFUND_PENDING,
            refundStatus: MarketplaceRefundStatus.REFUND_REQUESTED,
          },
        });

        const autoRefund = await tx.refundRequest.create({
          data: {
            bookingId: booking.id,
            idempotencyKey: `auto-late-payment-refund:${entry.id}`,
            requestedByUserId: booking.bookedByUserId,
            allocationMode: RefundAllocationMode.PROPORTIONAL,
            requestedAmountPaise: entry.amountPaise,
            reason: `Automatic 100% refund queued for late payment verified on ${booking.bookingStatus} booking`,
            refundStatus: MarketplaceRefundStatus.REFUND_REQUESTED,
          },
        });
        tracker.acquire(LockLevel.L16_REFUND_REQUEST, 'RefundRequest', autoRefund.id);

        await auditService.record(
          {
            actorId: adminActor.userId,
            action: AuditAction.MARKETPLACE_REFUND_REQUESTED,
            resourceType: 'RefundRequest',
            resourceId: autoRefund.id,
            details: {
              bookingId: booking.id,
              requestedAmountPaise: entry.amountPaise,
              latePaymentOnTerminalBookingStatus: booking.bookingStatus,
            },
          },
          tx
        );

        return {
          entry: updatedEntry,
          booking: updatedBooking,
          settlement: null,
          autoRefundRequest: autoRefund,
        };
      }

      const updatedBooking = await tx.marketplaceBooking.update({
        where: { id: booking.id },
        data: {
          bookingStatus: MarketplaceBookingStatus.CONFIRMED,
          paymentStatus: MarketplacePaymentStatus.PAID_VERIFIED,
          settlementStatus: MarketplaceSettlementStatus.HELD_IN_ESCROW,
        },
      });

      const settlement = await tx.partnerSettlementLedger.create({
        data: {
          bookingId: booking.id,
          partnerProfileId: booking.partnerProfileId,
          grossBookingAmountPaise: booking.grossTotalAmountPaise,
          platformCommissionPaise: booking.platformCommissionPaise,
          initialPartnerPayablePaise: booking.partnerNetPayablePaise,
          refundDeductionPaise: 0,
          finalPartnerPayablePaise: booking.partnerNetPayablePaise,
          settlementStatus: MarketplaceSettlementStatus.HELD_IN_ESCROW,
        },
      });
      tracker.acquire(
        LockLevel.L17_PARTNER_SETTLEMENT_LEDGER,
        'PartnerSettlementLedger',
        settlement.id
      );

      await auditService.record(
        {
          actorId: adminActor.userId,
          action: AuditAction.MARKETPLACE_PAYMENT_VERIFIED,
          resourceType: 'PaymentLedgerEntry',
          resourceId: entry.id,
          details: {
            bookingId: booking.id,
            amountPaise: entry.amountPaise,
            settlementId: settlement.id,
          },
        },
        tx
      );

      return {
        entry: updatedEntry,
        booking: updatedBooking,
        settlement,
        autoRefundRequest: null,
      };
    });
    this.recordLockTrace(tracker);
    return {
      entry: result.entry,
      booking: this.sanitizeBooking(result.booking, { viewerRole: adminActor.role }),
      settlement: result.settlement,
      autoRefundRequest: result.autoRefundRequest,
    };
  }

  /**
   * Processes a provider-scoped payment gateway webhook verified over the exact raw request Buffer.
   * Enforces:
   * 1. Raw-byte HMAC-SHA256 signature verification (`timestampHeader + "." + rawBodyBuffer`)
   * 2. +/- 300s (5-minute) timestamp replay window
   * 3. Persistent deduplication via `PaymentWebhookEventReceipt` (`providerCode + providerEventId` and `providerCode + payloadSha256`)
   */
  async processPaymentWebhook(params: {
    rawBodyBuffer: Buffer;
    signatureHeader: string;
    timestampHeader: string;
    providerCodeHeader?: string;
    parsedPayload: unknown;
    nowMs?: number;
  }) {
    const payload = parseZodOrThrow<ReturnType<typeof paymentWebhookPayloadSchema.parse>>(
      paymentWebhookPayloadSchema,
      params.parsedPayload
    );
    const providerCode = (params.providerCodeHeader || payload.providerCode).trim().toUpperCase();

    const sigCheck = verifyWebhookHmacSignature({
      providerCode,
      timestampHeader: params.timestampHeader,
      signatureHeader: params.signatureHeader,
      rawBodyBuffer: params.rawBodyBuffer,
      nowMs: params.nowMs,
      maxSkewSeconds: 300,
    });

    if (!sigCheck.verified) {
      throw new AppError(sigCheck.reason ?? 'Webhook HMAC signature verification failed', 401, ErrorCodes.UNAUTHORIZED);
    }

    // Check persistent idempotent receipt first
    const existingByEventId = await prisma.paymentWebhookEventReceipt.findUnique({
      where: {
        providerCode_providerEventId: {
          providerCode,
          providerEventId: payload.providerEventId,
        },
      },
    });
    if (existingByEventId) {
      return { deduplicatedReplay: true, receipt: existingByEventId };
    }

    const existingByHash = await prisma.paymentWebhookEventReceipt.findUnique({
      where: {
        providerCode_payloadSha256: {
          providerCode,
          payloadSha256: sigCheck.payloadSha256,
        },
      },
    });
    if (existingByHash) {
      return { deduplicatedReplay: true, receipt: existingByHash };
    }

    const tracker = new LockOrderTracker();
    try {
      const outcome = await runSerializableTransaction(async (tx) => {
        tracker.acquire(
          LockLevel.L10_MARKETPLACE_BOOKING,
          'MarketplaceBooking',
          payload.bookingId
        );
        const booking = await tx.marketplaceBooking.findUnique({
          where: { id: payload.bookingId },
        });
        if (!booking) {
          throw new AppError('Booking not found for webhook', 404, ErrorCodes.RESOURCE_NOT_FOUND);
        }

        if (payload.amountPaise !== booking.grossTotalAmountPaise) {
          throw new AppError('Webhook amountPaise does not match booking grossTotalAmountPaise', 400, ErrorCodes.VALIDATION_ERROR);
        }

        const ledgerEntry = await tx.paymentLedgerEntry.create({
          data: {
            bookingId: booking.id,
            idempotencyKey: `webhook:${providerCode}:${payload.providerEventId}`,
            entryType: PaymentLedgerEntryType.COLLECTION_CREDIT,
            amountPaise: payload.amountPaise,
            channelType: PaymentChannelType.GATEWAY_WEBHOOK,
            externalReferenceUtr: payload.externalReferenceUtr,
            gatewayEventId: `${providerCode}:${payload.providerEventId}`,
            gatewaySignatureVerified: true,
            verificationStatus:
              payload.eventType === 'PAYMENT_CAPTURED'
                ? PaymentVerificationStatus.VERIFIED
                : PaymentVerificationStatus.REJECTED,
            submittedByUserId: booking.bookedByUserId,
            verifiedAt: new Date(),
          },
        });
        tracker.acquire(
          LockLevel.L12_PAYMENT_LEDGER_ENTRY,
          'PaymentLedgerEntry',
          ledgerEntry.id
        );

        const receipt = await tx.paymentWebhookEventReceipt.create({
          data: {
            providerCode,
            providerEventId: payload.providerEventId,
            providerMerchantId: payload.providerMerchantId,
            eventType: payload.eventType,
            bookingId: booking.id,
            paymentLedgerEntryId: ledgerEntry.id,
            rawTimestampHeader: String(params.timestampHeader),
            eventTimestamp: sigCheck.eventTimestamp,
            payloadSha256: sigCheck.payloadSha256,
            signatureVerified: true,
          },
        });
        tracker.acquire(
          LockLevel.L13_PAYMENT_WEBHOOK_EVENT_RECEIPT,
          'PaymentWebhookEventReceipt',
          receipt.id
        );

        let updatedBooking = booking;
        let lateCaptureQueuedForRefund = false;

        if (payload.eventType === 'PAYMENT_CAPTURED') {
          if (SLOT_RELEASE_TERMINAL_STATUSES.has(booking.bookingStatus)) {
            lateCaptureQueuedForRefund = true;
            updatedBooking = await tx.marketplaceBooking.update({
              where: { id: booking.id },
              data: {
                paymentStatus: MarketplacePaymentStatus.REFUND_PENDING,
                refundStatus: MarketplaceRefundStatus.REFUND_REQUESTED,
              },
            });
            const autoRefund = await tx.refundRequest.create({
              data: {
                bookingId: booking.id,
                idempotencyKey: `webhook-late-refund:${receipt.id}`,
                requestedByUserId: booking.bookedByUserId,
                allocationMode: RefundAllocationMode.PROPORTIONAL,
                requestedAmountPaise: payload.amountPaise,
                reason: `Automatic refund queued for late webhook payment on ${booking.bookingStatus} booking`,
                refundStatus: MarketplaceRefundStatus.REFUND_REQUESTED,
              },
            });
            tracker.acquire(LockLevel.L16_REFUND_REQUEST, 'RefundRequest', autoRefund.id);
          } else {
            updatedBooking = await tx.marketplaceBooking.update({
              where: { id: booking.id },
              data: {
                bookingStatus: MarketplaceBookingStatus.CONFIRMED,
                paymentStatus: MarketplacePaymentStatus.PAID_VERIFIED,
                settlementStatus: MarketplaceSettlementStatus.HELD_IN_ESCROW,
              },
            });
            const settlement = await tx.partnerSettlementLedger.create({
              data: {
                bookingId: booking.id,
                partnerProfileId: booking.partnerProfileId,
                grossBookingAmountPaise: booking.grossTotalAmountPaise,
                platformCommissionPaise: booking.platformCommissionPaise,
                initialPartnerPayablePaise: booking.partnerNetPayablePaise,
                refundDeductionPaise: 0,
                finalPartnerPayablePaise: booking.partnerNetPayablePaise,
                settlementStatus: MarketplaceSettlementStatus.HELD_IN_ESCROW,
              },
            });
            tracker.acquire(
              LockLevel.L17_PARTNER_SETTLEMENT_LEDGER,
              'PartnerSettlementLedger',
              settlement.id
            );
          }
        }

        await auditService.record(
          {
            actorId: booking.bookedByUserId,
            action:
              payload.eventType === 'PAYMENT_CAPTURED'
                ? AuditAction.MARKETPLACE_PAYMENT_VERIFIED
                : AuditAction.MARKETPLACE_PAYMENT_FAILED,
            resourceType: 'PaymentWebhookEventReceipt',
            resourceId: receipt.id,
            details: {
              providerCode,
              providerEventId: payload.providerEventId,
              bookingId: booking.id,
              amountPaise: payload.amountPaise,
            },
          },
          tx
        );

        return {
          deduplicatedReplay: false,
          lateCaptureQueuedForRefund,
          booking: this.sanitizeBooking(updatedBooking, {
            viewerRole: UserRole.FINANCE_ADMIN,
          }),
          receipt,
          ledgerEntry,
        };
      });
      this.recordLockTrace(tracker);
      return outcome;
    } catch (err) {
      if (isPrismaUniqueConstraintError(err)) {
        const existing = await prisma.paymentWebhookEventReceipt.findFirst({
          where: {
            providerCode,
            OR: [
              { providerEventId: payload.providerEventId },
              { payloadSha256: sigCheck.payloadSha256 },
            ],
          },
        });
        if (existing) {
          return { deduplicatedReplay: true, receipt: existing };
        }
      }
      throw err;
    }
  }

  // ==========================================================================
  // 10. PARTNER ACCEPTANCE, IN-PROGRESS, COMPLETION OTP & 48H ESCALATION
  // ==========================================================================

  async partnerRespondToBooking(
    partnerActor: { userId: string; role: UserRole },
    bookingId: string,
    rawPayload: unknown
  ) {
    const input = parseZodOrThrow<ReturnType<typeof partnerRespondBookingSchema.parse>>(
      partnerRespondBookingSchema,
      rawPayload
    );

    const preBooking = await prisma.marketplaceBooking.findUnique({ where: { id: bookingId } });
    if (!preBooking) {
      throw new AppError('Marketplace booking not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
    }

    const tracker = new LockOrderTracker();
    const updated = await runSerializableTransaction(async (tx) => {
      tracker.acquire(LockLevel.L1_USER, 'User', partnerActor.userId);
      tracker.acquire(
        LockLevel.L4_PARTNER_PROFILE,
        'PartnerProfile',
        preBooking.partnerProfileId
      );
      tracker.acquire(
        LockLevel.L9_PARTNER_AVAILABILITY_SLOT,
        'PartnerAvailabilitySlot',
        preBooking.availabilitySlotId
      );
      tracker.acquire(LockLevel.L10_MARKETPLACE_BOOKING, 'MarketplaceBooking', bookingId);

      const partner = await tx.partnerProfile.findUnique({
        where: { id: preBooking.partnerProfileId },
      });
      const booking = await tx.marketplaceBooking.findUnique({ where: { id: bookingId } });
      if (!partner || !booking || partner.userId !== partnerActor.userId) {
        throw new AppError('Only the assigned partner can accept or reject this booking', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
      }

      await assertActivePatientConsent(
        tx,
        booking.bookedByUserId,
        ConsentPurpose.MARKETPLACE_SERVICE_DELIVERY
      );

      if (booking.bookingStatus !== MarketplaceBookingStatus.CONFIRMED) {
        throw new AppError(`Partner can only respond to CONFIRMED bookings (current: ${booking.bookingStatus})`, 409, ErrorCodes.CONFLICT);
      }

      if (input.decision === 'ACCEPT') {
        const record = await tx.marketplaceBooking.update({
          where: { id: bookingId },
          data: {
            bookingStatus: MarketplaceBookingStatus.PARTNER_ACCEPTED,
            partnerAcceptedAt: new Date(),
          },
        });
        await auditService.record(
          {
            actorId: partnerActor.userId,
            action: AuditAction.MARKETPLACE_BOOKING_STATUS_UPDATED,
            resourceType: 'MarketplaceBooking',
            resourceId: bookingId,
            details: { bookingStatus: MarketplaceBookingStatus.PARTNER_ACCEPTED },
          },
          tx
        );
        return record;
      }

      // REJECT -> release slot & mark PARTNER_REJECTED
      const slot = await tx.partnerAvailabilitySlot.findUnique({
        where: { id: booking.availabilitySlotId },
      });
      if (slot && slot.bookedCount > 0) {
        await tx.partnerAvailabilitySlot.update({
          where: { id: slot.id },
          data: { bookedCount: Math.max(0, slot.bookedCount - 1) },
        });
      }

      const record = await tx.marketplaceBooking.update({
        where: { id: bookingId },
        data: {
          bookingStatus: MarketplaceBookingStatus.PARTNER_REJECTED,
          cancelledAt: new Date(),
          cancelledByUserId: partnerActor.userId,
          cancellationReason: input.reason ?? 'Rejected by partner',
        },
      });
      await auditService.record(
        {
          actorId: partnerActor.userId,
          action: AuditAction.MARKETPLACE_BOOKING_STATUS_UPDATED,
          resourceType: 'MarketplaceBooking',
          resourceId: bookingId,
          details: { bookingStatus: MarketplaceBookingStatus.PARTNER_REJECTED },
        },
        tx
      );
      return record;
    });
    this.recordLockTrace(tracker);
    return this.sanitizePartnerBooking(updated, partnerActor.role);
  }

  async partnerStartService(
    partnerActor: { userId: string; role: UserRole },
    bookingId: string
  ) {
    const preBooking = await prisma.marketplaceBooking.findUnique({ where: { id: bookingId } });
    if (!preBooking) {
      throw new AppError('Marketplace booking not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
    }

    const tracker = new LockOrderTracker();
    const updated = await runSerializableTransaction(async (tx) => {
      tracker.acquire(LockLevel.L1_USER, 'User', partnerActor.userId);
      tracker.acquire(
        LockLevel.L4_PARTNER_PROFILE,
        'PartnerProfile',
        preBooking.partnerProfileId
      );
      tracker.acquire(LockLevel.L10_MARKETPLACE_BOOKING, 'MarketplaceBooking', bookingId);

      const partner = await tx.partnerProfile.findUnique({
        where: { id: preBooking.partnerProfileId },
      });
      const booking = await tx.marketplaceBooking.findUnique({ where: { id: bookingId } });
      if (!partner || !booking || partner.userId !== partnerActor.userId) {
        throw new AppError('Only the assigned partner can start service', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
      }

      await assertActivePatientConsent(
        tx,
        booking.bookedByUserId,
        ConsentPurpose.MARKETPLACE_SERVICE_DELIVERY
      );

      if (booking.bookingStatus !== MarketplaceBookingStatus.PARTNER_ACCEPTED) {
        throw new AppError(`Booking must be PARTNER_ACCEPTED before starting service (current: ${booking.bookingStatus})`, 409, ErrorCodes.CONFLICT);
      }

      const record = await tx.marketplaceBooking.update({
        where: { id: bookingId },
        data: {
          bookingStatus: MarketplaceBookingStatus.IN_PROGRESS,
          serviceStartedAt: new Date(),
        },
      });

      await auditService.record(
        {
          actorId: partnerActor.userId,
          action: AuditAction.MARKETPLACE_BOOKING_STATUS_UPDATED,
          resourceType: 'MarketplaceBooking',
          resourceId: bookingId,
          details: { bookingStatus: MarketplaceBookingStatus.IN_PROGRESS },
        },
        tx
      );
      return record;
    });
    this.recordLockTrace(tracker);
    return this.sanitizePartnerBooking(updated, partnerActor.role);
  }

  /**
   * Partner marks service delivered -> generates 6-digit OTP stored ONLY as
   * `completionOtpHmac` (for verification) and `completionOtpCiphertext` (AES-256-GCM for patient retrieval).
   * Plaintext OTP is never returned to the partner or written to audit logs.
   */
  async partnerMarkServiceCompleted(
    partnerActor: { userId: string; role: UserRole },
    bookingId: string
  ) {
    const preBooking = await prisma.marketplaceBooking.findUnique({ where: { id: bookingId } });
    if (!preBooking) {
      throw new AppError('Marketplace booking not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
    }

    const otp = generateSixDigitOtp();
    const otpHmac = hashCompletionOtpHmac(otp, bookingId);
    const otpCiphertext = encryptFieldAes256Gcm(otp);

    const tracker = new LockOrderTracker();
    const updated = await runSerializableTransaction(async (tx) => {
      tracker.acquire(LockLevel.L1_USER, 'User', partnerActor.userId);
      tracker.acquire(
        LockLevel.L4_PARTNER_PROFILE,
        'PartnerProfile',
        preBooking.partnerProfileId
      );
      tracker.acquire(LockLevel.L10_MARKETPLACE_BOOKING, 'MarketplaceBooking', bookingId);

      const partner = await tx.partnerProfile.findUnique({
        where: { id: preBooking.partnerProfileId },
      });
      const booking = await tx.marketplaceBooking.findUnique({ where: { id: bookingId } });
      if (!partner || !booking || partner.userId !== partnerActor.userId) {
        throw new AppError('Only the assigned partner can mark service completed', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
      }

      await assertActivePatientConsent(
        tx,
        booking.bookedByUserId,
        ConsentPurpose.MARKETPLACE_SERVICE_DELIVERY
      );

      if (booking.bookingStatus !== MarketplaceBookingStatus.IN_PROGRESS) {
        throw new AppError(`Service must be IN_PROGRESS before provider completion (current: ${booking.bookingStatus})`, 409, ErrorCodes.CONFLICT);
      }

      const now = new Date();
      const record = await tx.marketplaceBooking.update({
        where: { id: bookingId },
        data: {
          bookingStatus:
            MarketplaceBookingStatus.SERVICE_COMPLETED_PENDING_PATIENT_CONFIRMATION,
          providerCompletedAt: now,
          completionOtpHmac: otpHmac,
          completionOtpCiphertext: otpCiphertext,
          completionOtpExpiresAt: new Date(now.getTime() + COMPLETION_OTP_EXPIRY_MS),
          completionOtpFailedAttempts: 0,
          completionOtpLockedUntil: null,
        },
      });

      await auditService.record(
        {
          actorId: partnerActor.userId,
          action: AuditAction.MARKETPLACE_BOOKING_STATUS_UPDATED,
          resourceType: 'MarketplaceBooking',
          resourceId: bookingId,
          details: {
            bookingStatus:
              MarketplaceBookingStatus.SERVICE_COMPLETED_PENDING_PATIENT_CONFIRMATION,
          },
        },
        tx
      );
      return record;
    });
    this.recordLockTrace(tracker);
    return this.sanitizePartnerBooking(updated, partnerActor.role);
  }

  /**
   * Patient retrieves their booking details (including decrypted `patientCompletionOtp` if owner)
   * or partner/admin retrieves sanitized booking details.
   */
  async getMarketplaceBookingById(
    actor: { userId: string; role: UserRole },
    bookingId: string
  ) {
    const booking = await prisma.marketplaceBooking.findUnique({
      where: { id: bookingId },
    });
    if (!booking) {
      throw new AppError('Marketplace booking not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
    }

    const partner = await prisma.partnerProfile.findUnique({
      where: { id: booking.partnerProfileId },
    });

    const isPatientOwner = booking.bookedByUserId === actor.userId;
    const isPartnerOwner = partner?.userId === actor.userId;
    const isAdmin =
      actor.role === UserRole.SUPER_ADMIN ||
      actor.role === UserRole.OPERATIONS_ADMIN ||
      actor.role === UserRole.CLINICAL_ADMIN ||
      actor.role === UserRole.FINANCE_ADMIN ||
      actor.role === UserRole.SUPPORT_ADMIN;

    if (!isPatientOwner && !isPartnerOwner && !isAdmin) {
      throw new AppError('IDOR protection: You are not authorized to access this marketplace booking', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
    }

    if (isPartnerOwner) {
      return this.sanitizePartnerBooking(booking, actor.role);
    }
    return this.sanitizeBooking(booking, {
      viewerRole: actor.role,
      isPatientOwner,
    });
  }

  /**
   * Confirms service completion via 6-digit OTP (submitted by Partner or Patient) or direct Patient App confirmation.
   * Transitions booking to `COMPLETED` and settlement to `HELD_DISPUTE_WINDOW` (24-hour dispute hold before payout eligibility).
   */
  async confirmServiceCompletion(
    actor: { userId: string; role: UserRole },
    bookingId: string,
    rawPayload: unknown
  ) {
    const input = parseZodOrThrow<ReturnType<typeof patientConfirmCompletionSchema.parse>>(
      patientConfirmCompletionSchema,
      rawPayload
    );

    const preBooking = await prisma.marketplaceBooking.findUnique({ where: { id: bookingId } });
    if (!preBooking) {
      throw new AppError('Marketplace booking not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
    }

    const tracker = new LockOrderTracker();
    const txOutcome = await runSerializableTransaction(async (tx) => {
      tracker.acquire(LockLevel.L1_USER, 'User', actor.userId);
      tracker.acquire(
        LockLevel.L4_PARTNER_PROFILE,
        'PartnerProfile',
        preBooking.partnerProfileId
      );
      tracker.acquire(LockLevel.L10_MARKETPLACE_BOOKING, 'MarketplaceBooking', bookingId);

      const booking = await tx.marketplaceBooking.findUnique({ where: { id: bookingId } });
      const partner = await tx.partnerProfile.findUnique({
        where: { id: preBooking.partnerProfileId },
      });
      if (!booking || !partner) {
        throw new AppError('Booking or partner not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
      }

      const isPatientOwner = booking.bookedByUserId === actor.userId;
      const isPartnerOwner = partner.userId === actor.userId;
      if (!isPatientOwner && !isPartnerOwner) {
        throw new AppError('Only the booking patient or assigned partner can confirm service completion', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
      }

      if (isPartnerOwner) {
        await assertActivePatientConsent(
          tx,
          booking.bookedByUserId,
          ConsentPurpose.MARKETPLACE_SERVICE_DELIVERY
        );
      }

      if (
        booking.bookingStatus !==
        MarketplaceBookingStatus.SERVICE_COMPLETED_PENDING_PATIENT_CONFIRMATION
      ) {
        throw new AppError(`Booking is not awaiting completion confirmation (current: ${booking.bookingStatus})`, 409, ErrorCodes.CONFLICT);
      }

      const now = new Date();
      if (
        booking.completionOtpLockedUntil &&
        new Date(booking.completionOtpLockedUntil).getTime() > now.getTime()
      ) {
        throw new AppError('Completion OTP verification is temporarily locked due to repeated failed attempts', 429, ErrorCodes.RATE_LIMIT_EXCEEDED);
      }

      if (isPartnerOwner || input.confirmationChannel === 'OTP_VERIFIED') {
        if (!input.otp) {
          throw new AppError('6-digit completion OTP is required for OTP_VERIFIED confirmation', 400, ErrorCodes.VALIDATION_ERROR);
        }
        if (
          !booking.completionOtpHmac ||
          !booking.completionOtpExpiresAt ||
          new Date(booking.completionOtpExpiresAt).getTime() <= now.getTime()
        ) {
          throw new AppError('Completion OTP has expired', 409, ErrorCodes.CONFLICT);
        }

        const isOtpValid = verifyCompletionOtpHmac(
          input.otp,
          booking.id,
          booking.completionOtpHmac
        );
        if (!isOtpValid) {
          const nextAttempts = (booking.completionOtpFailedAttempts ?? 0) + 1;
          const lockedUntil =
            nextAttempts >= MAX_OTP_FAILED_ATTEMPTS
              ? new Date(now.getTime() + COMPLETION_OTP_LOCKOUT_MS)
              : null;

          await tx.marketplaceBooking.update({
            where: { id: booking.id },
            data: {
              completionOtpFailedAttempts: nextAttempts,
              completionOtpLockedUntil: lockedUntil,
            },
          });

          return {
            otpFailedAttempts: nextAttempts,
            completedBooking: null as Record<string, any> | null,
            isPartnerOwner,
          };
        }
      }

      const disputeWindowEndsAt = new Date(now.getTime() + DISPUTE_HOLD_WINDOW_MS);
      const completedBooking = await tx.marketplaceBooking.update({
        where: { id: booking.id },
        data: {
          bookingStatus: MarketplaceBookingStatus.COMPLETED,
          settlementStatus: MarketplaceSettlementStatus.HELD_DISPUTE_WINDOW,
          patientConfirmedCompletedAt: now,
          completionConfirmationChannel: isPatientOwner
            ? input.confirmationChannel
            : 'OTP_VERIFIED',
          completionOtpCiphertext: null,
          completionOtpHmac: null,
          disputeWindowEndsAt,
        },
      });

      const settlement = await tx.partnerSettlementLedger.findUnique({
        where: { bookingId: booking.id },
      });
      if (settlement) {
        tracker.acquire(
          LockLevel.L17_PARTNER_SETTLEMENT_LEDGER,
          'PartnerSettlementLedger',
          settlement.id
        );
        await tx.partnerSettlementLedger.update({
          where: { id: settlement.id },
          data: {
            settlementStatus: MarketplaceSettlementStatus.HELD_DISPUTE_WINDOW,
            eligibleForPayoutAt: disputeWindowEndsAt,
          },
        });
      }

      await auditService.record(
        {
          actorId: actor.userId,
          action: AuditAction.MARKETPLACE_BOOKING_COMPLETION_CONFIRMED,
          resourceType: 'MarketplaceBooking',
          resourceId: booking.id,
          details: {
            bookingStatus: MarketplaceBookingStatus.COMPLETED,
            settlementStatus: MarketplaceSettlementStatus.HELD_DISPUTE_WINDOW,
            disputeWindowEndsAt: disputeWindowEndsAt.toISOString(),
          },
        },
        tx
      );
      return { otpFailedAttempts: 0, completedBooking, isPartnerOwner };
    });
    this.recordLockTrace(tracker);
    if (!txOutcome.completedBooking) {
      const attempts = txOutcome.otpFailedAttempts;
      throw new AppError(
        attempts >= MAX_OTP_FAILED_ATTEMPTS
          ? 'Maximum completion OTP attempts exceeded; verification locked for 15 minutes'
          : 'Invalid completion OTP',
        attempts >= MAX_OTP_FAILED_ATTEMPTS ? 429 : 401,
        attempts >= MAX_OTP_FAILED_ATTEMPTS
          ? ErrorCodes.RATE_LIMIT_EXCEEDED
          : ErrorCodes.UNAUTHORIZED
      );
    }
    if (txOutcome.isPartnerOwner) {
      return this.sanitizePartnerBooking(txOutcome.completedBooking, actor.role);
    }
    return this.sanitizeBooking(txOutcome.completedBooking, {
      viewerRole: actor.role,
      isPatientOwner: txOutcome.completedBooking.bookedByUserId === actor.userId,
    });
  }

  /**
   * 48-hour Unresponsive Patient Escalation:
   * Never auto-completes or releases payout without patient confirmation.
   * Instead transitions booking to `UNRESPONSIVE_ESCALATED_ADMIN_REVIEW` and settlement to `HELD_ADMIN_REVIEW`.
   */
  async escalateUnresponsiveBooking(
    actor: { userId: string; role: UserRole },
    bookingId: string,
    nowOverride?: Date
  ) {
    const preBooking = await prisma.marketplaceBooking.findUnique({ where: { id: bookingId } });
    if (!preBooking) {
      throw new AppError('Marketplace booking not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
    }

    const tracker = new LockOrderTracker();
    const escalated = await runSerializableTransaction(async (tx) => {
      tracker.acquire(LockLevel.L1_USER, 'User', actor.userId);
      tracker.acquire(LockLevel.L10_MARKETPLACE_BOOKING, 'MarketplaceBooking', bookingId);

      const booking = await tx.marketplaceBooking.findUnique({ where: { id: bookingId } });
      if (!booking) {
        throw new AppError('Marketplace booking not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
      }
      if (
        booking.bookingStatus !==
        MarketplaceBookingStatus.SERVICE_COMPLETED_PENDING_PATIENT_CONFIRMATION
      ) {
        throw new AppError(`Booking is not pending patient confirmation (current: ${booking.bookingStatus})`, 409, ErrorCodes.CONFLICT);
      }

      const now = nowOverride ?? new Date();
      const completedAtMs = booking.providerCompletedAt
        ? new Date(booking.providerCompletedAt).getTime()
        : now.getTime();
      if (now.getTime() - completedAtMs < UNRESPONSIVE_PATIENT_ESCALATION_MS) {
        throw new AppError('48-hour patient confirmation window has not yet elapsed', 409, ErrorCodes.CONFLICT);
      }

      const updated = await tx.marketplaceBooking.update({
        where: { id: booking.id },
        data: {
          bookingStatus: MarketplaceBookingStatus.UNRESPONSIVE_ESCALATED_ADMIN_REVIEW,
          settlementStatus: MarketplaceSettlementStatus.HELD_ADMIN_REVIEW,
          unresponsiveEscalatedAt: now,
          completionOtpCiphertext: null,
          completionOtpHmac: null,
        },
      });

      const settlement = await tx.partnerSettlementLedger.findUnique({
        where: { bookingId: booking.id },
      });
      if (settlement) {
        tracker.acquire(
          LockLevel.L17_PARTNER_SETTLEMENT_LEDGER,
          'PartnerSettlementLedger',
          settlement.id
        );
        await tx.partnerSettlementLedger.update({
          where: { id: settlement.id },
          data: {
            settlementStatus: MarketplaceSettlementStatus.HELD_ADMIN_REVIEW,
            eligibleForPayoutAt: null,
          },
        });
      }

      await auditService.record(
        {
          actorId: actor.userId,
          action: AuditAction.MARKETPLACE_BOOKING_UNRESPONSIVE_ESCALATED,
          resourceType: 'MarketplaceBooking',
          resourceId: booking.id,
          details: {
            bookingStatus: MarketplaceBookingStatus.UNRESPONSIVE_ESCALATED_ADMIN_REVIEW,
            settlementStatus: MarketplaceSettlementStatus.HELD_ADMIN_REVIEW,
          },
        },
        tx
      );
      return updated;
    });
    this.recordLockTrace(tracker);
    return this.sanitizeBooking(escalated, { viewerRole: actor.role });
  }

  /**
   * Admin reviews an `UNRESPONSIVE_ESCALATED_ADMIN_REVIEW` booking.
   * High-value bookings (>= ₹5,000 / 500,000 paise) require Dual-Control (`secondApproverAdminUserId !== adminActor.userId`).
   */
  async adminResolveUnresponsiveEscalation(
    adminActor: { userId: string; role: UserRole },
    bookingId: string,
    rawPayload: unknown
  ) {
    const allowedRoles = new Set<UserRole>([
      UserRole.SUPER_ADMIN,
      UserRole.OPERATIONS_ADMIN,
      UserRole.CLINICAL_ADMIN,
    ]);
    if (!allowedRoles.has(adminActor.role)) {
      throw new AppError('Only SUPER_ADMIN, OPERATIONS_ADMIN, or CLINICAL_ADMIN can resolve unresponsive escalations', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
    }

    const input = parseZodOrThrow<
      ReturnType<typeof adminResolveUnresponsiveCompletionSchema.parse>
    >(adminResolveUnresponsiveCompletionSchema, rawPayload);

    const tracker = new LockOrderTracker();
    const resolved = await runSerializableTransaction(async (tx) => {
      tracker.acquire(LockLevel.L1_USER, 'User', adminActor.userId);
      tracker.acquire(LockLevel.L10_MARKETPLACE_BOOKING, 'MarketplaceBooking', bookingId);

      const booking = await tx.marketplaceBooking.findUnique({ where: { id: bookingId } });
      if (!booking) {
        throw new AppError('Marketplace booking not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
      }
      if (
        booking.bookingStatus !== MarketplaceBookingStatus.UNRESPONSIVE_ESCALATED_ADMIN_REVIEW
      ) {
        throw new AppError(`Booking is not in UNRESPONSIVE_ESCALATED_ADMIN_REVIEW status`, 409, ErrorCodes.CONFLICT);
      }

      if (booking.grossTotalAmountPaise >= DUAL_CONTROL_HIGH_VALUE_THRESHOLD_PAISE) {
        if (
          !input.secondApproverAdminUserId ||
          input.secondApproverAdminUserId === adminActor.userId
        ) {
          throw new AppError(
            'High-value unresponsive booking (>= 500,000 paise) requires a distinct secondApproverAdminUserId (Dual Control)',
            400,
            ErrorCodes.VALIDATION_ERROR
          );
        }
      }

      const now = new Date();
      if (input.decision === 'OPEN_DISPUTE') {
        const updated = await tx.marketplaceBooking.update({
          where: { id: booking.id },
          data: {
            bookingStatus: MarketplaceBookingStatus.DISPUTED,
            settlementStatus: MarketplaceSettlementStatus.HELD_ADMIN_REVIEW,
            adminCompletionReviewedByUserId: adminActor.userId,
            adminCompletionSecondApproverUserId: input.secondApproverAdminUserId ?? null,
            adminCompletionReviewedAt: now,
            adminCompletionReviewReason: input.reason,
          },
        });
        await tx.serviceDisputeTicket.create({
          data: {
            bookingId: booking.id,
            raisedByUserId: adminActor.userId,
            category: 'UNRESPONSIVE_PATIENT_ESCALATION_DISPUTE',
            descriptionEncrypted: encryptFieldAes256Gcm(input.reason),
            status: DisputeTicketStatus.UNDER_ADMIN_REVIEW,
          },
        });
        return updated;
      }

      // APPROVE_COMPLETION -> COMPLETED + 24h dispute window
      const disputeWindowEndsAt = new Date(now.getTime() + DISPUTE_HOLD_WINDOW_MS);
      const updated = await tx.marketplaceBooking.update({
        where: { id: booking.id },
        data: {
          bookingStatus: MarketplaceBookingStatus.COMPLETED,
          settlementStatus: MarketplaceSettlementStatus.HELD_DISPUTE_WINDOW,
          completionConfirmationChannel: 'ADMIN_EVIDENCE_VERIFIED',
          adminCompletionReviewedByUserId: adminActor.userId,
          adminCompletionSecondApproverUserId: input.secondApproverAdminUserId ?? null,
          adminCompletionReviewedAt: now,
          adminCompletionReviewReason: input.reason,
          disputeWindowEndsAt,
        },
      });

      const settlement = await tx.partnerSettlementLedger.findUnique({
        where: { bookingId: booking.id },
      });
      if (settlement) {
        tracker.acquire(
          LockLevel.L17_PARTNER_SETTLEMENT_LEDGER,
          'PartnerSettlementLedger',
          settlement.id
        );
        await tx.partnerSettlementLedger.update({
          where: { id: settlement.id },
          data: {
            settlementStatus: MarketplaceSettlementStatus.HELD_DISPUTE_WINDOW,
            eligibleForPayoutAt: disputeWindowEndsAt,
          },
        });
      }

      await auditService.record(
        {
          actorId: adminActor.userId,
          action: AuditAction.MARKETPLACE_BOOKING_COMPLETION_CONFIRMED,
          resourceType: 'MarketplaceBooking',
          resourceId: booking.id,
          details: {
            decision: input.decision,
            secondApproverAdminUserId: input.secondApproverAdminUserId ?? null,
            disputeWindowEndsAt: disputeWindowEndsAt.toISOString(),
          },
        },
        tx
      );
      return updated;
    });
    this.recordLockTrace(tracker);
    return this.sanitizeBooking(resolved, { viewerRole: adminActor.role });
  }

  // ==========================================================================
  // 11. PLATFORM REFUND RESERVE ACCOUNT & DUAL-CONTROL TOP-UP
  // ==========================================================================

  private async getOrCreateRefundReserveAccount(tx: DatabaseClient) {
    let reserve = await tx.platformRefundReserveAccount.findUnique({
      where: { id: 'DEFAULT_RESERVE' },
    });
    if (!reserve) {
      reserve = await tx.platformRefundReserveAccount.create({
        data: {
          id: 'DEFAULT_RESERVE',
          availableReservePaise: 0,
          lockedPendingRefundPaise: 0,
          totalDisbursedRefundPaise: 0,
          totalRecoveredFromPartnersPaise: 0,
        },
      });
    }
    return reserve;
  }

  async adminTopUpRefundReserve(
    adminActor: { userId: string; role: UserRole },
    rawPayload: unknown
  ) {
    if (
      adminActor.role !== UserRole.SUPER_ADMIN &&
      adminActor.role !== UserRole.FINANCE_ADMIN
    ) {
      throw new AppError('Only SUPER_ADMIN or FINANCE_ADMIN can top up the platform refund reserve account', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
    }

    const input = parseZodOrThrow<ReturnType<typeof topUpRefundReserveSchema.parse>>(
      topUpRefundReserveSchema,
      rawPayload
    );

    if (input.amountPaise >= DUAL_CONTROL_RESERVE_TOPUP_THRESHOLD_PAISE) {
      if (
        !input.secondApproverAdminUserId ||
        input.secondApproverAdminUserId === adminActor.userId
      ) {
        throw new AppError(
          'Refund reserve top-up >= 10,000,000 paise (₹1,00,000) requires a distinct secondApproverAdminUserId (Dual Control)',
          400,
          ErrorCodes.VALIDATION_ERROR
        );
      }
    }

    const tracker = new LockOrderTracker();
    try {
      const result = await runSerializableTransaction(async (tx) => {
        tracker.acquire(LockLevel.L1_USER, 'User', adminActor.userId);
        if (input.secondApproverAdminUserId) {
          const secondUser = await tx.user.findUnique({
            where: { id: input.secondApproverAdminUserId },
          });
          if (
            !secondUser ||
            (secondUser.role !== UserRole.SUPER_ADMIN &&
              secondUser.role !== UserRole.FINANCE_ADMIN)
          ) {
            throw new AppError('secondApproverAdminUserId must be a valid SUPER_ADMIN or FINANCE_ADMIN user', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
          }
        }

        const reserve = await this.getOrCreateRefundReserveAccount(tx);
        tracker.acquire(
          LockLevel.L14_PLATFORM_REFUND_RESERVE_ACCOUNT,
          'PlatformRefundReserveAccount',
          reserve.id
        );

        const updatedReserve = await tx.platformRefundReserveAccount.update({
          where: { id: reserve.id },
          data: {
            availableReservePaise: reserve.availableReservePaise + input.amountPaise,
            updatedByAdminUserId: adminActor.userId,
          },
        });

        const ledger = await tx.platformRefundReserveLedger.create({
          data: {
            reserveAccountId: reserve.id,
            entryType: ReserveLedgerEntryType.TOP_UP_CREDIT,
            amountPaise: input.amountPaise,
            balanceAfterAvailablePaise: updatedReserve.availableReservePaise,
            balanceAfterLockedPaise: updatedReserve.lockedPendingRefundPaise,
            bankTreasuryReferenceUtr: input.bankTreasuryReferenceUtr,
            initiatedByAdminUserId: adminActor.userId,
            approvedBySecondAdminUserId: input.secondApproverAdminUserId ?? null,
            reason: input.reason,
          },
        });
        tracker.acquire(
          LockLevel.L15_PLATFORM_REFUND_RESERVE_LEDGER,
          'PlatformRefundReserveLedger',
          ledger.id
        );

        return { account: updatedReserve, reserve: updatedReserve, ledger };
      });
      this.recordLockTrace(tracker);
      return result;
    } catch (err) {
      if (isPrismaUniqueConstraintError(err)) {
        throw new AppError('Duplicate bankTreasuryReferenceUtr for refund reserve top-up', 409, ErrorCodes.CONFLICT);
      }
      throw err;
    }
  }

  // ==========================================================================
  // 12. REFUND REQUEST, RESERVE LOCKING, RECONCILIATION & POST-PAYOUT RECOVERY
  // ==========================================================================

  async createRefundRequest(
    actor: { userId: string; role: UserRole },
    bookingId: string,
    rawPayload: unknown
  ) {
    const input = parseZodOrThrow<ReturnType<typeof createRefundRequestSchema.parse>>(
      createRefundRequestSchema,
      rawPayload
    );

    const existingByIdempotency = await prisma.refundRequest.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (existingByIdempotency) {
      // Idempotency keys are global; never let a caller replay another patient's
      // refund request or use a key against a different booking.
      if (existingByIdempotency.bookingId !== bookingId) {
        throw new AppError(
          'Idempotency key is already associated with a different booking',
          409,
          ErrorCodes.CONFLICT
        );
      }

      const replayBooking = await prisma.marketplaceBooking.findUnique({
        where: { id: existingByIdempotency.bookingId },
      });
      if (!replayBooking) {
        throw new AppError('Marketplace booking not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
      }

      const isPatientOwner = replayBooking.bookedByUserId === actor.userId;
      const isAdmin =
        actor.role === UserRole.SUPER_ADMIN ||
        actor.role === UserRole.FINANCE_ADMIN ||
        actor.role === UserRole.OPERATIONS_ADMIN;
      if (!isPatientOwner && !isAdmin) {
        throw new AppError(
          'Only the booking patient or an authorized admin can access this refund request',
          403,
          ErrorCodes.INSUFFICIENT_PERMISSIONS
        );
      }
      return existingByIdempotency;
    }

    const tracker = new LockOrderTracker();
    try {
      const created = await runSerializableTransaction(async (tx) => {
        tracker.acquire(LockLevel.L1_USER, 'User', actor.userId);
        tracker.acquire(LockLevel.L10_MARKETPLACE_BOOKING, 'MarketplaceBooking', bookingId);

        const booking = await tx.marketplaceBooking.findUnique({ where: { id: bookingId } });
        if (!booking) {
          throw new AppError('Marketplace booking not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
        }

        const isPatientOwner = booking.bookedByUserId === actor.userId;
        const isAdmin =
          actor.role === UserRole.SUPER_ADMIN ||
          actor.role === UserRole.FINANCE_ADMIN ||
          actor.role === UserRole.OPERATIONS_ADMIN;
        if (!isPatientOwner && !isAdmin) {
          throw new AppError('Only the booking patient or an authorized admin can request a refund', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
        }

        if (
          booking.paymentStatus !== MarketplacePaymentStatus.PAID_VERIFIED &&
          booking.paymentStatus !== MarketplacePaymentStatus.PARTIALLY_REFUNDED &&
          booking.paymentStatus !== MarketplacePaymentStatus.REFUND_PENDING
        ) {
          throw new AppError(`Booking paymentStatus ${booking.paymentStatus} is not eligible for refund`, 409, ErrorCodes.CONFLICT);
        }

        const remainingRefundable =
          booking.grossTotalAmountPaise - booking.refundedGrossAmountPaise;
        if (input.requestedAmountPaise > remainingRefundable) {
          throw new AppError(`Requested refund (${input.requestedAmountPaise} paise) exceeds remaining refundable balance (${remainingRefundable} paise)`, 400, ErrorCodes.VALIDATION_ERROR);
        }

        // Pre-validate split math
        this.computeRefundSplit({
          booking,
          approvedAmountPaise: input.requestedAmountPaise,
          allocationMode: input.allocationMode,
          explicitServiceGrossRefundPaise: input.explicitServiceGrossRefundPaise,
          explicitHomeVisitGrossRefundPaise: input.explicitHomeVisitGrossRefundPaise,
        });

        const refundReq = await tx.refundRequest.create({
          data: {
            bookingId: booking.id,
            idempotencyKey: input.idempotencyKey,
            requestedByUserId: actor.userId,
            allocationMode: input.allocationMode,
            requestedAmountPaise: input.requestedAmountPaise,
            reason: input.reason,
            refundStatus: MarketplaceRefundStatus.REFUND_REQUESTED,
          },
        });
        tracker.acquire(LockLevel.L16_REFUND_REQUEST, 'RefundRequest', refundReq.id);

        await tx.marketplaceBooking.update({
          where: { id: booking.id },
          data: {
            refundStatus: MarketplaceRefundStatus.REFUND_REQUESTED,
          },
        });

        await auditService.record(
          {
            actorId: actor.userId,
            action: AuditAction.MARKETPLACE_REFUND_REQUESTED,
            resourceType: 'RefundRequest',
            resourceId: refundReq.id,
            details: {
              bookingId: booking.id,
              requestedAmountPaise: refundReq.requestedAmountPaise,
              allocationMode: refundReq.allocationMode,
            },
          },
          tx
        );

        return refundReq;
      });
      this.recordLockTrace(tracker);
      return created;
    } catch (err) {
      if (isPrismaUniqueConstraintError(err)) {
        throw new AppError('An active pending refund request already exists for this booking', 409, ErrorCodes.CONFLICT);
      }
      throw err;
    }
  }

  /**
   * Executes the Refund Lifecycle State Machine (`INITIATE_PROCESSING`, `CONFIRM_DISBURSED`,
   * `MARK_GATEWAY_TIMEOUT`, `RECONCILE_CONFIRM_DISBURSED`, `RECONCILE_MARK_FAILED`, `REJECT_REFUND`).
   *
   * Strictly follows L1 -> L4 -> L10 -> L12 -> L14 -> L15 -> L16 -> L17 -> L18 lock hierarchy.
   */
  async adminProcessRefundRequest(
    adminActor: { userId: string; role: UserRole },
    refundRequestId: string,
    rawPayload: unknown
  ) {
    if (
      adminActor.role !== UserRole.SUPER_ADMIN &&
      adminActor.role !== UserRole.FINANCE_ADMIN
    ) {
      throw new AppError('Only SUPER_ADMIN or FINANCE_ADMIN can process refund requests', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
    }

    const input = parseZodOrThrow<ReturnType<typeof adminProcessRefundSchema.parse>>(
      adminProcessRefundSchema,
      rawPayload
    );

    const preRefund = await prisma.refundRequest.findUnique({ where: { id: refundRequestId } });
    if (!preRefund) {
      throw new AppError('Refund request not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
    }
    const preBooking = await prisma.marketplaceBooking.findUnique({
      where: { id: preRefund.bookingId },
    });
    if (!preBooking) {
      throw new AppError('Booking not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
    }

    const tracker = new LockOrderTracker();
    const result = await runSerializableTransaction(async (tx) => {
      tracker.acquire(LockLevel.L1_USER, 'User', adminActor.userId);
      tracker.acquire(
        LockLevel.L4_PARTNER_PROFILE,
        'PartnerProfile',
        preBooking.partnerProfileId
      );
      tracker.acquire(
        LockLevel.L10_MARKETPLACE_BOOKING,
        'MarketplaceBooking',
        preBooking.id
      );

      const booking = await tx.marketplaceBooking.findUnique({
        where: { id: preBooking.id },
      });
      const settlement = await tx.partnerSettlementLedger.findUnique({
        where: { bookingId: preBooking.id },
      });
      const reserve = await this.getOrCreateRefundReserveAccount(tx);
      tracker.acquire(
        LockLevel.L14_PLATFORM_REFUND_RESERVE_ACCOUNT,
        'PlatformRefundReserveAccount',
        reserve.id
      );
      tracker.acquire(LockLevel.L16_REFUND_REQUEST, 'RefundRequest', refundRequestId);
      if (settlement) {
        tracker.acquire(
          LockLevel.L17_PARTNER_SETTLEMENT_LEDGER,
          'PartnerSettlementLedger',
          settlement.id
        );
      }

      const refundReq = await tx.refundRequest.findUnique({ where: { id: refundRequestId } });
      if (!booking || !refundReq) {
        throw new AppError('Booking or refund request not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
      }

      const isPostPayout =
        settlement?.settlementStatus === MarketplaceSettlementStatus.SETTLED_PAID;

      // 1. REJECT_REFUND
      if (input.action === 'REJECT_REFUND') {
        if (refundReq.refundStatus !== MarketplaceRefundStatus.REFUND_REQUESTED) {
          throw new AppError(`Cannot reject refund in status ${refundReq.refundStatus}`, 409, ErrorCodes.CONFLICT);
        }
        const rejected = await tx.refundRequest.update({
          where: { id: refundReq.id },
          data: {
            refundStatus: MarketplaceRefundStatus.REFUND_REJECTED,
            approvedByAdminUserId: adminActor.userId,
            processedAt: new Date(),
          },
        });
        await tx.marketplaceBooking.update({
          where: { id: booking.id },
          data: {
            refundStatus:
              booking.refundedGrossAmountPaise > 0
                ? MarketplaceRefundStatus.REFUND_COMPLETED
                : MarketplaceRefundStatus.REFUND_REJECTED,
          },
        });
        return { refundRequest: rejected, booking, recoveryLedger: null };
      }

      // 2. INITIATE_PROCESSING (locks platform reserve if post-payout)
      if (input.action === 'INITIATE_PROCESSING') {
        if (
          refundReq.refundStatus !== MarketplaceRefundStatus.REFUND_REQUESTED &&
          refundReq.refundStatus !== MarketplaceRefundStatus.REFUND_FAILED
        ) {
          throw new AppError(`Cannot initiate processing for refund in status ${refundReq.refundStatus}`, 409, ErrorCodes.CONFLICT);
        }

        const approvedAmount = input.approvedAmountPaise ?? refundReq.requestedAmountPaise;
        const allocationMode = input.allocationMode ?? refundReq.allocationMode;
        const split = this.computeRefundSplit({
          booking,
          approvedAmountPaise: approvedAmount,
          allocationMode,
          explicitServiceGrossRefundPaise: input.explicitServiceGrossRefundPaise,
          explicitHomeVisitGrossRefundPaise: input.explicitHomeVisitGrossRefundPaise,
        });

        // If settlement is attached to an unpaid payout batch (REQUESTED or APPROVED_PROCESSING), auto-supersede it first
        if (
          settlement &&
          settlement.payoutRequestId &&
          settlement.settlementStatus === MarketplaceSettlementStatus.PAYOUT_INITIATED
        ) {
          const unpaidPayout = await tx.partnerPayoutRequest.findUnique({
            where: { id: settlement.payoutRequestId },
          });
          if (
            unpaidPayout &&
            (unpaidPayout.payoutStatus === PayoutRequestStatus.REQUESTED ||
              unpaidPayout.payoutStatus === PayoutRequestStatus.APPROVED_PROCESSING)
          ) {
            await this.supersedeUnpaidPayoutBatchInTx(
              tx,
              tracker,
              unpaidPayout,
              'Auto-superseded due to refund processing before bank settlement'
            );
          }
        }

        let reserveLockedPaise = 0;
        let reserveLocked = false;
        if (isPostPayout) {
          if (reserve.availableReservePaise < split.approvedAmountPaise) {
            throw new AppError(`Insufficient PlatformRefundReserveAccount available balance (${reserve.availableReservePaise} paise) to fund post-payout refund (${split.approvedAmountPaise} paise)`, 409, ErrorCodes.CONFLICT);
          }
          const updatedReserve = await tx.platformRefundReserveAccount.update({
            where: { id: reserve.id },
            data: {
              availableReservePaise:
                reserve.availableReservePaise - split.approvedAmountPaise,
              lockedPendingRefundPaise:
                reserve.lockedPendingRefundPaise + split.approvedAmountPaise,
              updatedByAdminUserId: adminActor.userId,
            },
          });
          await tx.platformRefundReserveLedger.create({
            data: {
              reserveAccountId: reserve.id,
              entryType: ReserveLedgerEntryType.REFUND_LOCK_RESERVE,
              amountPaise: split.approvedAmountPaise,
              balanceAfterAvailablePaise: updatedReserve.availableReservePaise,
              balanceAfterLockedPaise: updatedReserve.lockedPendingRefundPaise,
              referenceRefundRequestId: refundReq.id,
              initiatedByAdminUserId: adminActor.userId,
              reason: `Reserve locked for post-payout refund request ${refundReq.id}`,
            },
          });
          reserveLockedPaise = split.approvedAmountPaise;
          reserveLocked = true;
        }

        const processingReq = await tx.refundRequest.update({
          where: { id: refundReq.id },
          data: {
            approvedByAdminUserId: adminActor.userId,
            allocationMode: split.allocationMode,
            approvedAmountPaise: split.approvedAmountPaise,
            serviceGrossRefundedPaise: split.serviceGrossRefundedPaise,
            homeVisitGrossRefundedPaise: split.homeVisitGrossRefundedPaise,
            commissionReversedPaise: split.commissionReversedPaise,
            partnerPayableReducedPaise: split.partnerPayableReducedPaise,
            reserveLockedPaise,
            reserveLocked,
            refundStatus: MarketplaceRefundStatus.REFUND_PROCESSING,
          },
        });

        await tx.marketplaceBooking.update({
          where: { id: booking.id },
          data: {
            refundStatus: MarketplaceRefundStatus.REFUND_PROCESSING,
          },
        });

        return { refundRequest: processingReq, booking, recoveryLedger: null };
      }

      // 3. MARK_GATEWAY_TIMEOUT (transitions REFUND_PROCESSING -> REFUND_GATEWAY_RECONCILIATION_REQUIRED, keeping reserveLocked = true)
      if (input.action === 'MARK_GATEWAY_TIMEOUT') {
        if (refundReq.refundStatus !== MarketplaceRefundStatus.REFUND_PROCESSING) {
          throw new AppError('Only REFUND_PROCESSING requests can transition to REFUND_GATEWAY_RECONCILIATION_REQUIRED', 409, ErrorCodes.CONFLICT);
        }
        const reconReq = await tx.refundRequest.update({
          where: { id: refundReq.id },
          data: {
            refundStatus: MarketplaceRefundStatus.REFUND_GATEWAY_RECONCILIATION_REQUIRED,
          },
        });
        await tx.marketplaceBooking.update({
          where: { id: booking.id },
          data: {
            refundStatus: MarketplaceRefundStatus.REFUND_GATEWAY_RECONCILIATION_REQUIRED,
          },
        });
        return { refundRequest: reconReq, booking, recoveryLedger: null };
      }

      // 4. RECONCILE_MARK_FAILED (releases locked reserve and transitions to REFUND_FAILED)
      if (input.action === 'RECONCILE_MARK_FAILED') {
        if (
          refundReq.refundStatus !==
            MarketplaceRefundStatus.REFUND_GATEWAY_RECONCILIATION_REQUIRED &&
          refundReq.refundStatus !== MarketplaceRefundStatus.REFUND_PROCESSING
        ) {
          throw new AppError(`Cannot mark refund failed from status ${refundReq.refundStatus}`, 409, ErrorCodes.CONFLICT);
        }

        if (refundReq.reserveLocked && refundReq.reserveLockedPaise > 0) {
          const updatedReserve = await tx.platformRefundReserveAccount.update({
            where: { id: reserve.id },
            data: {
              availableReservePaise:
                reserve.availableReservePaise + refundReq.reserveLockedPaise,
              lockedPendingRefundPaise: Math.max(
                0,
                reserve.lockedPendingRefundPaise - refundReq.reserveLockedPaise
              ),
              updatedByAdminUserId: adminActor.userId,
            },
          });
          await tx.platformRefundReserveLedger.create({
            data: {
              reserveAccountId: reserve.id,
              entryType: ReserveLedgerEntryType.REFUND_LOCK_RELEASED,
              amountPaise: refundReq.reserveLockedPaise,
              balanceAfterAvailablePaise: updatedReserve.availableReservePaise,
              balanceAfterLockedPaise: updatedReserve.lockedPendingRefundPaise,
              referenceRefundRequestId: refundReq.id,
              initiatedByAdminUserId: adminActor.userId,
              reason: input.reason ?? 'Gateway reconciliation confirmed refund not disbursed; reserve lock released',
            },
          });
        }

        const failedReq = await tx.refundRequest.update({
          where: { id: refundReq.id },
          data: {
            refundStatus: MarketplaceRefundStatus.REFUND_FAILED,
            reserveLocked: false,
            reserveLockedPaise: 0,
          },
        });
        await tx.marketplaceBooking.update({
          where: { id: booking.id },
          data: {
            refundStatus: MarketplaceRefundStatus.REFUND_FAILED,
          },
        });
        return { refundRequest: failedReq, booking, recoveryLedger: null };
      }

      // 5. CONFIRM_DISBURSED or RECONCILE_CONFIRM_DISBURSED
      if (
        input.action === 'CONFIRM_DISBURSED' ||
        input.action === 'RECONCILE_CONFIRM_DISBURSED'
      ) {
        if (!input.disbursementReferenceUtr) {
          throw new AppError('disbursementReferenceUtr is required when confirming refund disbursement', 400, ErrorCodes.VALIDATION_ERROR);
        }

        let activeRefund = refundReq;
        let currentReserve = reserve;

        // Allow direct one-step confirmation from REFUND_REQUESTED by running lock & split automatically
        if (activeRefund.refundStatus === MarketplaceRefundStatus.REFUND_REQUESTED) {
          const approvedAmount =
            input.approvedAmountPaise ?? activeRefund.requestedAmountPaise;
          const allocationMode = input.allocationMode ?? activeRefund.allocationMode;
          const split = this.computeRefundSplit({
            booking,
            approvedAmountPaise: approvedAmount,
            allocationMode,
            explicitServiceGrossRefundPaise: input.explicitServiceGrossRefundPaise,
            explicitHomeVisitGrossRefundPaise: input.explicitHomeVisitGrossRefundPaise,
          });

          if (
            settlement &&
            settlement.payoutRequestId &&
            settlement.settlementStatus === MarketplaceSettlementStatus.PAYOUT_INITIATED
          ) {
            const unpaidPayout = await tx.partnerPayoutRequest.findUnique({
              where: { id: settlement.payoutRequestId },
            });
            if (
              unpaidPayout &&
              (unpaidPayout.payoutStatus === PayoutRequestStatus.REQUESTED ||
                unpaidPayout.payoutStatus === PayoutRequestStatus.APPROVED_PROCESSING)
            ) {
              await this.supersedeUnpaidPayoutBatchInTx(
                tx,
                tracker,
                unpaidPayout,
                'Auto-superseded due to refund disbursement before bank settlement'
              );
            }
          }

          let reserveLockedPaise = 0;
          let reserveLocked = false;
          if (isPostPayout) {
            if (currentReserve.availableReservePaise < split.approvedAmountPaise) {
              throw new AppError(`Insufficient PlatformRefundReserveAccount available balance (${currentReserve.availableReservePaise} paise) to fund post-payout refund (${split.approvedAmountPaise} paise)`, 409, ErrorCodes.CONFLICT);
            }
            currentReserve = await tx.platformRefundReserveAccount.update({
              where: { id: currentReserve.id },
              data: {
                availableReservePaise:
                  currentReserve.availableReservePaise - split.approvedAmountPaise,
                lockedPendingRefundPaise:
                  currentReserve.lockedPendingRefundPaise + split.approvedAmountPaise,
                updatedByAdminUserId: adminActor.userId,
              },
            });
            await tx.platformRefundReserveLedger.create({
              data: {
                reserveAccountId: currentReserve.id,
                entryType: ReserveLedgerEntryType.REFUND_LOCK_RESERVE,
                amountPaise: split.approvedAmountPaise,
                balanceAfterAvailablePaise: currentReserve.availableReservePaise,
                balanceAfterLockedPaise: currentReserve.lockedPendingRefundPaise,
                referenceRefundRequestId: activeRefund.id,
                initiatedByAdminUserId: adminActor.userId,
                reason: `Reserve locked for post-payout refund request ${activeRefund.id}`,
              },
            });
            reserveLockedPaise = split.approvedAmountPaise;
            reserveLocked = true;
          }

          activeRefund = await tx.refundRequest.update({
            where: { id: activeRefund.id },
            data: {
              approvedByAdminUserId: adminActor.userId,
              allocationMode: split.allocationMode,
              approvedAmountPaise: split.approvedAmountPaise,
              serviceGrossRefundedPaise: split.serviceGrossRefundedPaise,
              homeVisitGrossRefundedPaise: split.homeVisitGrossRefundedPaise,
              commissionReversedPaise: split.commissionReversedPaise,
              partnerPayableReducedPaise: split.partnerPayableReducedPaise,
              reserveLockedPaise,
              reserveLocked,
              refundStatus: MarketplaceRefundStatus.REFUND_PROCESSING,
            },
          });
        } else if (
          activeRefund.refundStatus !== MarketplaceRefundStatus.REFUND_PROCESSING &&
          activeRefund.refundStatus !==
            MarketplaceRefundStatus.REFUND_GATEWAY_RECONCILIATION_REQUIRED
        ) {
          throw new AppError(`Cannot confirm disbursement for refund in status ${activeRefund.refundStatus}`, 409, ErrorCodes.CONFLICT);
        }

        const approvedAmountPaise = activeRefund.approvedAmountPaise!;
        const debitEntry = await tx.paymentLedgerEntry.create({
          data: {
            bookingId: booking.id,
            idempotencyKey: `refund-debit:${activeRefund.id}`,
            entryType: PaymentLedgerEntryType.REFUND_DEBIT,
            amountPaise: approvedAmountPaise,
            channelType: PaymentChannelType.ADMIN_VERIFIED_TRANSFER,
            externalReferenceUtr: input.disbursementReferenceUtr,
            verificationStatus: PaymentVerificationStatus.VERIFIED,
            submittedByUserId: adminActor.userId,
            verifiedByAdminUserId: adminActor.userId,
            verifiedAt: new Date(),
          },
        });

        if (activeRefund.reserveLocked && activeRefund.reserveLockedPaise > 0) {
          currentReserve = await tx.platformRefundReserveAccount.update({
            where: { id: currentReserve.id },
            data: {
              lockedPendingRefundPaise: Math.max(
                0,
                currentReserve.lockedPendingRefundPaise - activeRefund.reserveLockedPaise
              ),
              totalDisbursedRefundPaise:
                currentReserve.totalDisbursedRefundPaise + activeRefund.reserveLockedPaise,
              updatedByAdminUserId: adminActor.userId,
            },
          });
          await tx.platformRefundReserveLedger.create({
            data: {
              reserveAccountId: currentReserve.id,
              entryType: ReserveLedgerEntryType.REFUND_DISBURSED_FINAL,
              amountPaise: activeRefund.reserveLockedPaise,
              balanceAfterAvailablePaise: currentReserve.availableReservePaise,
              balanceAfterLockedPaise: currentReserve.lockedPendingRefundPaise,
              referenceRefundRequestId: activeRefund.id,
              bankTreasuryReferenceUtr: input.disbursementReferenceUtr,
              initiatedByAdminUserId: adminActor.userId,
              reason: `Final post-payout refund disbursed via UTR ${input.disbursementReferenceUtr}`,
            },
          });
        }

        const completedRefund = await tx.refundRequest.update({
          where: { id: activeRefund.id },
          data: {
            refundStatus: MarketplaceRefundStatus.REFUND_COMPLETED,
            disbursementReferenceUtr: input.disbursementReferenceUtr,
            paymentLedgerEntryId: debitEntry.id,
            reserveLocked: false,
            processedAt: new Date(),
          },
        });

        const newRefundedGross = booking.refundedGrossAmountPaise + approvedAmountPaise;
        const newRefundedService =
          booking.refundedServiceGrossPaise + activeRefund.serviceGrossRefundedPaise;
        const newRefundedHome =
          booking.refundedHomeVisitGrossPaise + activeRefund.homeVisitGrossRefundedPaise;
        const newRefundedComm =
          booking.refundedCommissionPaise + activeRefund.commissionReversedPaise;
        const newRefundedPartner =
          booking.refundedPartnerAmountPaise + activeRefund.partnerPayableReducedPaise;
        const isFullRefund = newRefundedGross === booking.grossTotalAmountPaise;

        let nextSettlementStatus = booking.settlementStatus;
        let recoveryLedger: Record<string, any> | null = null;

        if (settlement) {
          if (isPostPayout) {
            // Historical SETTLED_PAID PartnerSettlementLedger & PartnerPayoutRequest remain 100% immutable!
            // If partnerPayableReducedPaise > 0, record a PartnerRecoveryLedger at L18.
            // If partnerPayableReducedPaise == 0 (e.g. 1-paisa boundary where commissionReversed == 1, partnerReduced == 0),
            // skip creating PartnerRecoveryLedger to satisfy totalRecoveryAmountPaise > 0 CHECK constraint.
            if (activeRefund.partnerPayableReducedPaise > 0) {
              const createdRecovery = await tx.partnerRecoveryLedger.create({
                data: {
                  partnerProfileId: booking.partnerProfileId,
                  bookingId: booking.id,
                  refundRequestId: completedRefund.id,
                  originalPayoutRequestId: settlement.payoutRequestId!,
                  totalRecoveryAmountPaise: activeRefund.partnerPayableReducedPaise,
                  recoveredAmountPaise: 0,
                  remainingAmountPaise: activeRefund.partnerPayableReducedPaise,
                  recoveryStatus: PartnerRecoveryStatus.PENDING_DEDUCTION,
                },
              });
              recoveryLedger = createdRecovery;
              tracker.acquire(
                LockLevel.L18_PARTNER_PAYOUT_AND_RECOVERY,
                'PartnerRecoveryLedger',
                createdRecovery.id
              );

              await auditService.record(
                {
                  actorId: adminActor.userId,
                  action: AuditAction.MARKETPLACE_RECOVERY_RECORDED,
                  resourceType: 'PartnerRecoveryLedger',
                  resourceId: createdRecovery.id,
                  details: {
                    partnerProfileId: booking.partnerProfileId,
                    bookingId: booking.id,
                    refundRequestId: completedRefund.id,
                    totalRecoveryAmountPaise: createdRecovery.totalRecoveryAmountPaise,
                  },
                },
                tx
              );
            }
          } else {
            // Pre-payout refund: directly reduce PartnerSettlementLedger
            const newRefundDeduction =
              settlement.refundDeductionPaise + activeRefund.partnerPayableReducedPaise;
            const newFinalPayable =
              settlement.initialPartnerPayablePaise - newRefundDeduction;
            const updatedSettlementStatus =
              newFinalPayable === 0
                ? MarketplaceSettlementStatus.REVERSED_REFUNDED
                : settlement.settlementStatus;

            await tx.partnerSettlementLedger.update({
              where: { id: settlement.id },
              data: {
                refundDeductionPaise: newRefundDeduction,
                finalPartnerPayablePaise: newFinalPayable,
                settlementStatus: updatedSettlementStatus,
              },
            });
            nextSettlementStatus = updatedSettlementStatus;
          }
        }

        const updatedBooking = await tx.marketplaceBooking.update({
          where: { id: booking.id },
          data: {
            refundedGrossAmountPaise: newRefundedGross,
            refundedServiceGrossPaise: newRefundedService,
            refundedHomeVisitGrossPaise: newRefundedHome,
            refundedCommissionPaise: newRefundedComm,
            refundedPartnerAmountPaise: newRefundedPartner,
            paymentStatus: isFullRefund
              ? MarketplacePaymentStatus.FULLY_REFUNDED
              : MarketplacePaymentStatus.PARTIALLY_REFUNDED,
            refundStatus: MarketplaceRefundStatus.REFUND_COMPLETED,
            settlementStatus: nextSettlementStatus,
          },
        });

        await auditService.record(
          {
            actorId: adminActor.userId,
            action: AuditAction.MARKETPLACE_REFUND_PROCESSED,
            resourceType: 'RefundRequest',
            resourceId: completedRefund.id,
            details: {
              bookingId: booking.id,
              approvedAmountPaise,
              serviceGrossRefundedPaise: completedRefund.serviceGrossRefundedPaise,
              homeVisitGrossRefundedPaise: completedRefund.homeVisitGrossRefundedPaise,
              commissionReversedPaise: completedRefund.commissionReversedPaise,
              partnerPayableReducedPaise: completedRefund.partnerPayableReducedPaise,
              isPostPayout,
              recoveryLedgerId: recoveryLedger?.id ?? null,
            },
          },
          tx
        );

        return {
          refundRequest: completedRefund,
          booking: updatedBooking,
          recoveryLedger,
        };
      }

      throw new AppError('Unsupported refund action', 400, ErrorCodes.VALIDATION_ERROR);
    });

    this.recordLockTrace(tracker);
    return {
      ...result.refundRequest,
      refundRequest: result.refundRequest,
      booking: this.sanitizeBooking(result.booking, { viewerRole: adminActor.role }),
      recoveryLedger: result.recoveryLedger,
    };
  }

  /**
   * Internal helper: Supersedes an unpaid PartnerPayoutRequest (`REQUESTED` or `APPROVED_PROCESSING`)
   * when one of its constituent settlements is disputed or refunded before bank disbursement.
   * Restores all constituent settlements to `ELIGIBLE_FOR_PAYOUT`, reverses any `PAYOUT_OFFSET`
   * recovery deductions back to `PartnerRecoveryLedger`, and marks the batch `CANCELLED_SUPERSEDED`.
   */
  private async supersedeUnpaidPayoutBatchInTx(
    tx: DatabaseClient,
    tracker: LockOrderTracker,
    payoutRequest: Record<string, any>,
    reason: string
  ): Promise<void> {
    tracker.acquire(
      LockLevel.L18_PARTNER_PAYOUT_AND_RECOVERY,
      'PartnerPayoutRequest',
      payoutRequest.id
    );

    const constituentSettlements = await tx.partnerSettlementLedger.findMany({
      where: { payoutRequestId: payoutRequest.id },
    });
    for (const s of constituentSettlements.sort((a, b) => a.id.localeCompare(b.id))) {
      await tx.partnerSettlementLedger.update({
        where: { id: s.id },
        data: {
          payoutRequestId: null,
          settlementStatus: MarketplaceSettlementStatus.ELIGIBLE_FOR_PAYOUT,
        },
      });
      await tx.marketplaceBooking.update({
        where: { id: s.bookingId },
        data: {
          settlementStatus: MarketplaceSettlementStatus.ELIGIBLE_FOR_PAYOUT,
        },
      });
    }

    // Reverse any PAYOUT_OFFSET recovery deductions attached to this unpaid payout batch
    const deductions = await tx.partnerRecoveryDeduction.findMany({
      where: {
        payoutRequestId: payoutRequest.id,
        deductionMethod: RecoveryDeductionMethod.PAYOUT_OFFSET,
      },
    });
    for (const ded of deductions) {
      const recLedger = await tx.partnerRecoveryLedger.findUnique({
        where: { id: ded.recoveryLedgerId },
      });
      if (recLedger) {
        const restoredRecovered = Math.max(
          0,
          recLedger.recoveredAmountPaise - ded.deductedAmountPaise
        );
        const restoredRemaining =
          recLedger.totalRecoveryAmountPaise - restoredRecovered;
        await tx.partnerRecoveryLedger.update({
          where: { id: recLedger.id },
          data: {
            recoveredAmountPaise: restoredRecovered,
            remainingAmountPaise: restoredRemaining,
            recoveryStatus:
              restoredRecovered === 0
                ? PartnerRecoveryStatus.PENDING_DEDUCTION
                : PartnerRecoveryStatus.PARTIALLY_RECOVERED,
          },
        });
      }
      await tx.partnerRecoveryDeduction.delete({ where: { id: ded.id } });
    }

    await tx.partnerPayoutRequest.update({
      where: { id: payoutRequest.id },
      data: {
        payoutStatus: PayoutRequestStatus.CANCELLED_SUPERSEDED,
        failureReason: reason,
      },
    });
  }

  // ==========================================================================
  // 13. SETTLEMENT RELEASE, PAYOUT REQUEST & FIFO RECOVERY DEDUCTION
  // ==========================================================================

  /**
   * Releases mature `HELD_DISPUTE_WINDOW` settlements whose 24h dispute window has elapsed
   * and have no open dispute tickets or pending refund requests into `ELIGIBLE_FOR_PAYOUT`.
   */
  async releaseMatureSettlements(nowOverride?: Date) {
    const now = nowOverride ?? new Date();
    const candidates = await prisma.partnerSettlementLedger.findMany({
      where: {
        settlementStatus: MarketplaceSettlementStatus.HELD_DISPUTE_WINDOW,
      },
    });

    const releasedIds: string[] = [];
    for (const s of candidates) {
      if (
        !s.eligibleForPayoutAt ||
        new Date(s.eligibleForPayoutAt).getTime() > now.getTime()
      ) {
        continue;
      }
      const openDisputes = await prisma.serviceDisputeTicket.count({
        where: {
          bookingId: s.bookingId,
          status: {
            in: [DisputeTicketStatus.OPEN, DisputeTicketStatus.UNDER_ADMIN_REVIEW],
          },
        },
      });
      if (openDisputes > 0) continue;

      const activeRefunds = await prisma.refundRequest.count({
        where: {
          bookingId: s.bookingId,
          refundStatus: {
            in: [
              MarketplaceRefundStatus.REFUND_REQUESTED,
              MarketplaceRefundStatus.REFUND_PROCESSING,
              MarketplaceRefundStatus.REFUND_GATEWAY_RECONCILIATION_REQUIRED,
            ],
          },
        },
      });
      if (activeRefunds > 0) continue;

      if (s.finalPartnerPayablePaise <= 0) continue;

      await runSerializableTransaction(async (tx) => {
        await tx.partnerSettlementLedger.update({
          where: { id: s.id },
          data: {
            settlementStatus: MarketplaceSettlementStatus.ELIGIBLE_FOR_PAYOUT,
          },
        });
        await tx.marketplaceBooking.update({
          where: { id: s.bookingId },
          data: {
            settlementStatus: MarketplaceSettlementStatus.ELIGIBLE_FOR_PAYOUT,
          },
        });
      });
      releasedIds.push(s.id);
    }

    return { releasedCount: releasedIds.length, releasedSettlementIds: releasedIds };
  }

  /**
   * Creates a PartnerPayoutRequest batching all `ELIGIBLE_FOR_PAYOUT` settlements for the partner,
   * automatically applying FIFO offsets from any `PENDING_DEDUCTION` / `PARTIALLY_RECOVERED`
   * `PartnerRecoveryLedger` entries (`DISPUTED_BY_PARTNER` recovery entries are paused until admin review).
   */
  async createPartnerPayoutRequest(
    partnerActor: { userId: string; role: UserRole },
    rawPayload: unknown
  ) {
    const input = parseZodOrThrow<ReturnType<typeof createPayoutRequestSchema.parse>>(
      createPayoutRequestSchema,
      rawPayload
    );

    const tracker = new LockOrderTracker();
    const result = await runSerializableTransaction(async (tx) => {
      tracker.acquire(LockLevel.L1_USER, 'User', partnerActor.userId);
      const profile = await tx.partnerProfile.findUnique({
        where: { userId: partnerActor.userId },
      });
      if (!profile) {
        throw new AppError('Partner profile not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
      }
      tracker.acquire(LockLevel.L4_PARTNER_PROFILE, 'PartnerProfile', profile.id);

      // Idempotency keys are client-supplied. Scope retries to the authenticated
      // partner before returning any existing payout request.
      const existingByIdempotency = await tx.partnerPayoutRequest.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
      });
      if (existingByIdempotency) {
        if (existingByIdempotency.partnerProfileId !== profile.id) {
          throw new AppError('Payout request idempotency key conflict', 409, ErrorCodes.CONFLICT);
        }
        return { payoutRequest: existingByIdempotency, deductions: [] };
      }

      tracker.acquire(
        LockLevel.L5_PARTNER_PAYOUT_ACCOUNT,
        'PartnerPayoutAccount',
        input.payoutAccountId
      );

      const payoutAccount = await tx.partnerPayoutAccount.findUnique({
        where: { id: input.payoutAccountId },
      });
      if (!payoutAccount || payoutAccount.partnerProfileId !== profile.id) {
        throw new AppError('Payout account not found for this partner', 404, ErrorCodes.RESOURCE_NOT_FOUND);
      }
      if (
        payoutAccount.verificationStatus !== PayoutAccountVerificationStatus.VERIFIED ||
        !payoutAccount.isActive
      ) {
        throw new AppError('Payout account must be VERIFIED and active before requesting a payout', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
      }
      if (payoutAccount.payoutMethod !== PayoutMethodType.UPI_VPA) {
        throw new AppError(
          'Only verified UPI VPA payout accounts are supported. Contact AYUVDWAR support to update legacy payout details.',
          403,
          ErrorCodes.INSUFFICIENT_PERMISSIONS
        );
      }

      const eligibleSettlements = (
        await tx.partnerSettlementLedger.findMany({
          where: {
            partnerProfileId: profile.id,
            settlementStatus: MarketplaceSettlementStatus.ELIGIBLE_FOR_PAYOUT,
          },
        })
      )
        .filter((s) => s.finalPartnerPayablePaise > 0)
        .sort((a, b) => a.id.localeCompare(b.id));

      if (eligibleSettlements.length === 0) {
        throw new AppError('No eligible settlements available for payout', 409, ErrorCodes.CONFLICT);
      }

      // Lock bookings at L10 then settlements at L17
      const bookingIds = Array.from(
        new Set(eligibleSettlements.map((s) => s.bookingId))
      ).sort();
      for (const bId of bookingIds) {
        tracker.acquire(LockLevel.L10_MARKETPLACE_BOOKING, 'MarketplaceBooking', bId);
      }
      for (const s of eligibleSettlements) {
        tracker.acquire(
          LockLevel.L17_PARTNER_SETTLEMENT_LEDGER,
          'PartnerSettlementLedger',
          s.id
        );
      }

      const grossEligiblePayablePaise = eligibleSettlements.reduce(
        (sum, s) => sum + s.finalPartnerPayablePaise,
        0
      );

      // Fetch active recovery ledgers in FIFO createdAt order (excluding DISPUTED_BY_PARTNER)
      const activeRecoveries = (
        await tx.partnerRecoveryLedger.findMany({
          where: {
            partnerProfileId: profile.id,
            recoveryStatus: {
              in: [
                PartnerRecoveryStatus.PENDING_DEDUCTION,
                PartnerRecoveryStatus.PARTIALLY_RECOVERED,
              ],
            },
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        })
      ).filter((r) => r.remainingAmountPaise > 0);

      let remainingGrossToOffset = grossEligiblePayablePaise;
      const plannedDeductions: Array<{
        recoveryLedger: Record<string, any>;
        deductedAmountPaise: number;
      }> = [];

      for (const rec of activeRecoveries) {
        if (remainingGrossToOffset <= 0) break;
        const deduct = Math.min(remainingGrossToOffset, rec.remainingAmountPaise);
        if (deduct > 0) {
          plannedDeductions.push({ recoveryLedger: rec, deductedAmountPaise: deduct });
          remainingGrossToOffset -= deduct;
        }
      }

      const recoveryDeductedPaise =
        grossEligiblePayablePaise - remainingGrossToOffset;
      const totalNetPayablePaise = remainingGrossToOffset;

      const payoutRequest = await tx.partnerPayoutRequest.create({
        data: {
          partnerProfileId: profile.id,
          payoutAccountId: payoutAccount.id,
          idempotencyKey: input.idempotencyKey,
          grossEligiblePayablePaise,
          recoveryDeductedPaise,
          totalNetPayablePaise,
          payoutStatus: PayoutRequestStatus.REQUESTED,
          requestedByUserId: partnerActor.userId,
        },
      });
      tracker.acquire(
        LockLevel.L18_PARTNER_PAYOUT_AND_RECOVERY,
        'PartnerPayoutRequest',
        payoutRequest.id
      );

      for (const s of eligibleSettlements) {
        await tx.partnerSettlementLedger.update({
          where: { id: s.id },
          data: {
            payoutRequestId: payoutRequest.id,
            settlementStatus: MarketplaceSettlementStatus.PAYOUT_INITIATED,
          },
        });
        await tx.marketplaceBooking.update({
          where: { id: s.bookingId },
          data: {
            settlementStatus: MarketplaceSettlementStatus.PAYOUT_INITIATED,
          },
        });
      }

      const createdDeductions: Record<string, any>[] = [];
      for (const plan of plannedDeductions) {
        const newRecovered =
          plan.recoveryLedger.recoveredAmountPaise + plan.deductedAmountPaise;
        const newRemaining =
          plan.recoveryLedger.totalRecoveryAmountPaise - newRecovered;

        await tx.partnerRecoveryLedger.update({
          where: { id: plan.recoveryLedger.id },
          data: {
            recoveredAmountPaise: newRecovered,
            remainingAmountPaise: newRemaining,
            recoveryStatus:
              newRemaining === 0
                ? PartnerRecoveryStatus.FULLY_RECOVERED
                : PartnerRecoveryStatus.PARTIALLY_RECOVERED,
          },
        });

        const deductionRecord = await tx.partnerRecoveryDeduction.create({
          data: {
            recoveryLedgerId: plan.recoveryLedger.id,
            payoutRequestId: payoutRequest.id,
            deductionMethod: RecoveryDeductionMethod.PAYOUT_OFFSET,
            deductedAmountPaise: plan.deductedAmountPaise,
          },
        });
        createdDeductions.push(deductionRecord);
      }

      await auditService.record(
        {
          actorId: partnerActor.userId,
          action: AuditAction.MARKETPLACE_PAYOUT_REQUESTED,
          resourceType: 'PartnerPayoutRequest',
          resourceId: payoutRequest.id,
          details: {
            partnerProfileId: profile.id,
            grossEligiblePayablePaise,
            recoveryDeductedPaise,
            totalNetPayablePaise,
            settlementCount: eligibleSettlements.length,
            deductionCount: createdDeductions.length,
          },
        },
        tx
      );

      return { payoutRequest, deductions: createdDeductions };
    });

    this.recordLockTrace(tracker);
    return result;
  }

  /**
   * Settles or fails a PartnerPayoutRequest.
   * When settled:
   * - Marks all constituent settlements and bookings `SETTLED_PAID`
   * - Replenishes `PlatformRefundReserveAccount` (`RECOVERY_REPLENISH_CREDIT`) for any
   *   `PAYOUT_OFFSET` recovery deductions included in this payout batch.
   */
  async adminSettlePayoutRequest(
    adminActor: { userId: string; role: UserRole },
    payoutRequestId: string,
    rawPayload: unknown
  ) {
    if (
      adminActor.role !== UserRole.SUPER_ADMIN &&
      adminActor.role !== UserRole.FINANCE_ADMIN
    ) {
      throw new AppError('Only SUPER_ADMIN or FINANCE_ADMIN can settle partner payout requests', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
    }

    const input = parseZodOrThrow<ReturnType<typeof adminSettlePayoutRequestSchema.parse>>(
      adminSettlePayoutRequestSchema,
      rawPayload
    );

    const prePayout = await prisma.partnerPayoutRequest.findUnique({
      where: { id: payoutRequestId },
    });
    if (!prePayout) {
      throw new AppError('Payout request not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
    }

    const tracker = new LockOrderTracker();
    const settled = await runSerializableTransaction(async (tx) => {
      tracker.acquire(LockLevel.L1_USER, 'User', adminActor.userId);
      tracker.acquire(
        LockLevel.L4_PARTNER_PROFILE,
        'PartnerProfile',
        prePayout.partnerProfileId
      );

      const settlements = (
        await tx.partnerSettlementLedger.findMany({
          where: { payoutRequestId },
        })
      ).sort((a, b) => a.id.localeCompare(b.id));

      const bookingIds = Array.from(new Set(settlements.map((s) => s.bookingId))).sort();
      for (const bId of bookingIds) {
        tracker.acquire(LockLevel.L10_MARKETPLACE_BOOKING, 'MarketplaceBooking', bId);
      }

      const reserve = await this.getOrCreateRefundReserveAccount(tx);
      tracker.acquire(
        LockLevel.L14_PLATFORM_REFUND_RESERVE_ACCOUNT,
        'PlatformRefundReserveAccount',
        reserve.id
      );

      for (const s of settlements) {
        tracker.acquire(
          LockLevel.L17_PARTNER_SETTLEMENT_LEDGER,
          'PartnerSettlementLedger',
          s.id
        );
      }

      const payout = await tx.partnerPayoutRequest.findUnique({
        where: { id: payoutRequestId },
      });
      if (!payout) {
        throw new AppError('Payout request not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
      }

      if (
        payout.payoutStatus !== PayoutRequestStatus.REQUESTED &&
        payout.payoutStatus !== PayoutRequestStatus.APPROVED_PROCESSING
      ) {
        throw new AppError(`Cannot settle or fail payout request in terminal status ${payout.payoutStatus}`, 409, ErrorCodes.CONFLICT);
      }

      if (input.decision === 'FAIL') {
        await this.supersedeUnpaidPayoutBatchInTx(
          tx,
          tracker,
          payout,
          input.failureReason ?? 'Payout transfer failed at bank gateway'
        );
        const failed = await tx.partnerPayoutRequest.update({
          where: { id: payout.id },
          data: {
            payoutStatus: PayoutRequestStatus.FAILED,
            processedByAdminUserId: adminActor.userId,
            failureReason: input.failureReason ?? 'Payout transfer failed',
          },
        });
        await auditService.record(
          {
            actorId: adminActor.userId,
            action: AuditAction.MARKETPLACE_PAYOUT_FAILED,
            resourceType: 'PartnerPayoutRequest',
            resourceId: failed.id,
            details: {
              partnerProfileId: failed.partnerProfileId,
              payoutStatus: failed.payoutStatus,
              failureReason: failed.failureReason,
            },
          },
          tx
        );
        return failed;
      }

      // SETTLE path
      if (payout.totalNetPayablePaise > 0 && !input.bankReferenceUtr) {
        throw new AppError('bankReferenceUtr is required when settling a non-zero net payout', 400, ErrorCodes.VALIDATION_ERROR);
      }
      tracker.acquire(
        LockLevel.L18_PARTNER_PAYOUT_AND_RECOVERY,
        'PartnerPayoutRequest',
        payout.id
      );

      const now = new Date();
      const updatedPayout = await tx.partnerPayoutRequest.update({
        where: { id: payout.id },
        data: {
          payoutStatus: PayoutRequestStatus.SETTLED,
          processedByAdminUserId: adminActor.userId,
          bankReferenceUtr:
            input.bankReferenceUtr ?? `ZERO-NET-OFFSET-${payout.id.slice(0, 8)}`,
          settledAt: now,
        },
      });

      for (const s of settlements) {
        await tx.partnerSettlementLedger.update({
          where: { id: s.id },
          data: {
            settlementStatus: MarketplaceSettlementStatus.SETTLED_PAID,
            settledAt: now,
          },
        });
        await tx.marketplaceBooking.update({
          where: { id: s.bookingId },
          data: {
            settlementStatus: MarketplaceSettlementStatus.SETTLED_PAID,
          },
        });
      }

      // Replenish PlatformRefundReserveAccount for any PAYOUT_OFFSET recovery deductions
      const deductions = await tx.partnerRecoveryDeduction.findMany({
        where: {
          payoutRequestId: payout.id,
          deductionMethod: RecoveryDeductionMethod.PAYOUT_OFFSET,
        },
      });
      let currentReserve = reserve;
      for (const ded of deductions) {
        currentReserve = await tx.platformRefundReserveAccount.update({
          where: { id: currentReserve.id },
          data: {
            availableReservePaise:
              currentReserve.availableReservePaise + ded.deductedAmountPaise,
            totalRecoveredFromPartnersPaise:
              currentReserve.totalRecoveredFromPartnersPaise + ded.deductedAmountPaise,
            updatedByAdminUserId: adminActor.userId,
          },
        });
        await tx.platformRefundReserveLedger.create({
          data: {
            reserveAccountId: currentReserve.id,
            entryType: ReserveLedgerEntryType.RECOVERY_REPLENISH_CREDIT,
            amountPaise: ded.deductedAmountPaise,
            balanceAfterAvailablePaise: currentReserve.availableReservePaise,
            balanceAfterLockedPaise: currentReserve.lockedPendingRefundPaise,
            referenceRecoveryDeductionId: ded.id,
            initiatedByAdminUserId: adminActor.userId,
            reason: `Reserve replenished via payout recovery deduction ${ded.id}`,
          },
        });
      }

      await auditService.record(
        {
          actorId: adminActor.userId,
          action: AuditAction.MARKETPLACE_PAYOUT_SETTLED,
          resourceType: 'PartnerPayoutRequest',
          resourceId: updatedPayout.id,
          details: {
            partnerProfileId: updatedPayout.partnerProfileId,
            grossEligiblePayablePaise: updatedPayout.grossEligiblePayablePaise,
            recoveryDeductedPaise: updatedPayout.recoveryDeductedPaise,
            totalNetPayablePaise: updatedPayout.totalNetPayablePaise,
            bankReferenceUtr: updatedPayout.bankReferenceUtr,
          },
        },
        tx
      );

      return updatedPayout;
    });

    this.recordLockTrace(tracker);
    return settled;
  }

  // ==========================================================================
  // 14. POST-PAYOUT PARTNER RECOVERY DISPUTE, DIRECT REPAYMENT & ADMIN WAIVER
  // ==========================================================================

  async partnerDisputeRecoveryLedger(
    partnerActor: { userId: string; role: UserRole },
    recoveryLedgerId: string,
    rawPayload: unknown
  ) {
    const input = parseZodOrThrow<ReturnType<typeof partnerDisputeRecoverySchema.parse>>(
      partnerDisputeRecoverySchema,
      rawPayload
    );

    const tracker = new LockOrderTracker();
    const updated = await runSerializableTransaction(async (tx) => {
      tracker.acquire(LockLevel.L1_USER, 'User', partnerActor.userId);
      const profile = await tx.partnerProfile.findUnique({
        where: { userId: partnerActor.userId },
      });
      if (!profile) {
        throw new AppError('Partner profile not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
      }
      tracker.acquire(LockLevel.L4_PARTNER_PROFILE, 'PartnerProfile', profile.id);
      tracker.acquire(
        LockLevel.L18_PARTNER_PAYOUT_AND_RECOVERY,
        'PartnerRecoveryLedger',
        recoveryLedgerId
      );

      const rec = await tx.partnerRecoveryLedger.findUnique({
        where: { id: recoveryLedgerId },
      });
      if (!rec || rec.partnerProfileId !== profile.id) {
        throw new AppError('Partner recovery ledger not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
      }
      if (
        rec.recoveryStatus !== PartnerRecoveryStatus.PENDING_DEDUCTION &&
        rec.recoveryStatus !== PartnerRecoveryStatus.PARTIALLY_RECOVERED
      ) {
        throw new AppError(`Cannot dispute recovery ledger in status ${rec.recoveryStatus}`, 409, ErrorCodes.CONFLICT);
      }

      return tx.partnerRecoveryLedger.update({
        where: { id: recoveryLedgerId },
        data: {
          recoveryStatus: PartnerRecoveryStatus.DISPUTED_BY_PARTNER,
          partnerDisputeReason: input.disputeReason,
          disputedAt: new Date(),
        },
      });
    });
    this.recordLockTrace(tracker);
    return updated;
  }

  async adminResolveRecoveryLedger(
    adminActor: { userId: string; role: UserRole },
    recoveryLedgerId: string,
    rawPayload: unknown
  ) {
    if (
      adminActor.role !== UserRole.SUPER_ADMIN &&
      adminActor.role !== UserRole.FINANCE_ADMIN
    ) {
      throw new AppError('Only SUPER_ADMIN or FINANCE_ADMIN can resolve partner recovery ledgers', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
    }

    const input = parseZodOrThrow<ReturnType<typeof adminResolveRecoverySchema.parse>>(
      adminResolveRecoverySchema,
      rawPayload
    );

    const tracker = new LockOrderTracker();
    const resolved = await runSerializableTransaction(async (tx) => {
      tracker.acquire(LockLevel.L1_USER, 'User', adminActor.userId);
      const reserve = await this.getOrCreateRefundReserveAccount(tx);
      tracker.acquire(
        LockLevel.L14_PLATFORM_REFUND_RESERVE_ACCOUNT,
        'PlatformRefundReserveAccount',
        reserve.id
      );
      tracker.acquire(
        LockLevel.L18_PARTNER_PAYOUT_AND_RECOVERY,
        'PartnerRecoveryLedger',
        recoveryLedgerId
      );

      const rec = await tx.partnerRecoveryLedger.findUnique({
        where: { id: recoveryLedgerId },
      });
      if (!rec) {
        throw new AppError('Partner recovery ledger not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
      }

      const now = new Date();

      if (input.action === 'UPHOLD_RECOVERY') {
        return tx.partnerRecoveryLedger.update({
          where: { id: rec.id },
          data: {
            recoveryStatus:
              rec.recoveredAmountPaise > 0
                ? PartnerRecoveryStatus.PARTIALLY_RECOVERED
                : PartnerRecoveryStatus.PENDING_DEDUCTION,
            disputeReviewedByAdminUserId: adminActor.userId,
            disputeResolutionNotes: input.reason,
            disputeResolvedAt: now,
          },
        });
      }

      if (input.action === 'RECORD_DIRECT_REPAYMENT') {
        if (!input.directRepaymentUtr) {
          throw new AppError('directRepaymentUtr is required for RECORD_DIRECT_REPAYMENT', 400, ErrorCodes.VALIDATION_ERROR);
        }
        const repayAmount = input.amountPaise ?? rec.remainingAmountPaise;
        if (repayAmount <= 0 || repayAmount > rec.remainingAmountPaise) {
          throw new AppError(`Direct repayment amount (${repayAmount}) must be between 1 and ${rec.remainingAmountPaise} paise`, 400, ErrorCodes.VALIDATION_ERROR);
        }

        const deduction = await tx.partnerRecoveryDeduction.create({
          data: {
            recoveryLedgerId: rec.id,
            deductionMethod: RecoveryDeductionMethod.DIRECT_BANK_REPAYMENT,
            deductedAmountPaise: repayAmount,
            directRepaymentUtr: input.directRepaymentUtr,
            recordedByAdminUserId: adminActor.userId,
          },
        });

        const updatedReserve = await tx.platformRefundReserveAccount.update({
          where: { id: reserve.id },
          data: {
            availableReservePaise: reserve.availableReservePaise + repayAmount,
            totalRecoveredFromPartnersPaise:
              reserve.totalRecoveredFromPartnersPaise + repayAmount,
            updatedByAdminUserId: adminActor.userId,
          },
        });
        await tx.platformRefundReserveLedger.create({
          data: {
            reserveAccountId: reserve.id,
            entryType: ReserveLedgerEntryType.RECOVERY_REPLENISH_CREDIT,
            amountPaise: repayAmount,
            balanceAfterAvailablePaise: updatedReserve.availableReservePaise,
            balanceAfterLockedPaise: updatedReserve.lockedPendingRefundPaise,
            referenceRecoveryDeductionId: deduction.id,
            bankTreasuryReferenceUtr: input.directRepaymentUtr,
            initiatedByAdminUserId: adminActor.userId,
            reason: input.reason,
          },
        });

        const newRecovered = rec.recoveredAmountPaise + repayAmount;
        const newRemaining = rec.totalRecoveryAmountPaise - newRecovered;

        return tx.partnerRecoveryLedger.update({
          where: { id: rec.id },
          data: {
            recoveredAmountPaise: newRecovered,
            remainingAmountPaise: newRemaining,
            recoveryStatus:
              newRemaining === 0
                ? PartnerRecoveryStatus.SETTLED_DIRECT_REPAYMENT
                : PartnerRecoveryStatus.PARTIALLY_RECOVERED,
          },
        });
      }

      if (input.action === 'WAIVE_RECOVERY') {
        if (rec.remainingAmountPaise >= DUAL_CONTROL_HIGH_VALUE_THRESHOLD_PAISE) {
          if (
            !input.secondApproverAdminUserId ||
            input.secondApproverAdminUserId === adminActor.userId
          ) {
            throw new AppError(
              'Recovery waiver >= 500,000 paise (₹5,000) requires a distinct secondApproverAdminUserId (Dual Control)',
              400,
              ErrorCodes.VALIDATION_ERROR
            );
          }
        }

        const waiveAmount = rec.remainingAmountPaise;
        if (waiveAmount <= 0) {
          throw new AppError('No remaining balance to waive on this recovery ledger', 409, ErrorCodes.CONFLICT);
        }

        await tx.partnerRecoveryDeduction.create({
          data: {
            recoveryLedgerId: rec.id,
            deductionMethod: RecoveryDeductionMethod.ADMIN_WAIVER,
            deductedAmountPaise: waiveAmount,
            recordedByAdminUserId: adminActor.userId,
          },
        });

        return tx.partnerRecoveryLedger.update({
          where: { id: rec.id },
          data: {
            recoveredAmountPaise: rec.totalRecoveryAmountPaise,
            remainingAmountPaise: 0,
            recoveryStatus: PartnerRecoveryStatus.WAIVED_BY_ADMIN,
            waivedByAdminUserId: adminActor.userId,
            waiverSecondApproverUserId: input.secondApproverAdminUserId ?? null,
            waiverReason: input.reason,
            waivedAt: now,
          },
        });
      }

      throw new AppError('Unsupported recovery resolution action', 400, ErrorCodes.VALIDATION_ERROR);
    });
    this.recordLockTrace(tracker);
    return resolved;
  }

  // ==========================================================================
  // 15. SERVICE DISPUTE TICKETS & UNPAID PAYOUT BATCH AUTO-SUPERSEDE
  // ==========================================================================

  /**
   * Opens a ServiceDisputeTicket on a booking.
   * If the booking's settlement is currently in `HELD_DISPUTE_WINDOW`, `ELIGIBLE_FOR_PAYOUT`, or
   * `PAYOUT_INITIATED` (attached to an unpaid payout batch), it automatically supersedes the unpaid
   * payout batch and holds the settlement in `HELD_DISPUTE_WINDOW`.
   */
  async createServiceDisputeTicket(
    actor: { userId: string; role: UserRole },
    bookingId: string,
    rawPayload: unknown
  ) {
    const input = parseZodOrThrow<ReturnType<typeof createDisputeTicketSchema.parse>>(
      createDisputeTicketSchema,
      rawPayload
    );

    const preBooking = await prisma.marketplaceBooking.findUnique({ where: { id: bookingId } });
    if (!preBooking) {
      throw new AppError('Marketplace booking not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
    }

    const tracker = new LockOrderTracker();
    const result = await runSerializableTransaction(async (tx) => {
      tracker.acquire(LockLevel.L1_USER, 'User', actor.userId);
      tracker.acquire(
        LockLevel.L4_PARTNER_PROFILE,
        'PartnerProfile',
        preBooking.partnerProfileId
      );
      tracker.acquire(LockLevel.L10_MARKETPLACE_BOOKING, 'MarketplaceBooking', bookingId);

      const booking = await tx.marketplaceBooking.findUnique({ where: { id: bookingId } });
      const partner = await tx.partnerProfile.findUnique({
        where: { id: preBooking.partnerProfileId },
      });
      if (!booking || !partner) {
        throw new AppError('Booking or partner not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
      }

      const isPatientOwner = booking.bookedByUserId === actor.userId;
      const isPartnerOwner = partner.userId === actor.userId;
      const isAdmin =
        actor.role === UserRole.SUPER_ADMIN ||
        actor.role === UserRole.OPERATIONS_ADMIN ||
        actor.role === UserRole.CLINICAL_ADMIN ||
        actor.role === UserRole.SUPPORT_ADMIN;

      if (!isPatientOwner && !isPartnerOwner && !isAdmin) {
        throw new AppError('Only the patient, assigned partner, or an authorized admin can open a dispute ticket', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
      }

      const settlement = await tx.partnerSettlementLedger.findUnique({
        where: { bookingId: booking.id },
      });
      let supersededPayoutRequestId: string | null = null;

      if (settlement) {
        tracker.acquire(
          LockLevel.L17_PARTNER_SETTLEMENT_LEDGER,
          'PartnerSettlementLedger',
          settlement.id
        );

        if (
          settlement.payoutRequestId &&
          settlement.settlementStatus === MarketplaceSettlementStatus.PAYOUT_INITIATED
        ) {
          const payoutReq = await tx.partnerPayoutRequest.findUnique({
            where: { id: settlement.payoutRequestId },
          });
          if (
            payoutReq &&
            (payoutReq.payoutStatus === PayoutRequestStatus.REQUESTED ||
              payoutReq.payoutStatus === PayoutRequestStatus.APPROVED_PROCESSING)
          ) {
            await this.supersedeUnpaidPayoutBatchInTx(
              tx,
              tracker,
              payoutReq,
              `Auto-superseded because booking ${booking.id} entered DISPUTED status before payout settlement`
            );
            supersededPayoutRequestId = payoutReq.id;
          }
        }

        if (settlement.settlementStatus !== MarketplaceSettlementStatus.SETTLED_PAID) {
          await tx.partnerSettlementLedger.update({
            where: { id: settlement.id },
            data: {
              settlementStatus: MarketplaceSettlementStatus.HELD_DISPUTE_WINDOW,
              payoutRequestId: null,
            },
          });
        }
      }

      const updatedBooking = await tx.marketplaceBooking.update({
        where: { id: booking.id },
        data: {
          bookingStatus: MarketplaceBookingStatus.DISPUTED,
          ...(booking.settlementStatus !== MarketplaceSettlementStatus.SETTLED_PAID
            ? { settlementStatus: MarketplaceSettlementStatus.HELD_DISPUTE_WINDOW }
            : {}),
        },
      });

      const ticket = await tx.serviceDisputeTicket.create({
        data: {
          bookingId: booking.id,
          raisedByUserId: actor.userId,
          category: input.category,
          descriptionEncrypted: encryptFieldAes256Gcm(input.description),
          status: DisputeTicketStatus.OPEN,
        },
      });

      await auditService.record(
        {
          actorId: actor.userId,
          action: AuditAction.MARKETPLACE_DISPUTE_OPENED,
          resourceType: 'ServiceDisputeTicket',
          resourceId: ticket.id,
          details: {
            bookingId: booking.id,
            category: ticket.category,
            supersededPayoutRequestId,
          },
        },
        tx
      );

      return {
        ticket,
        booking: updatedBooking,
        supersededPayoutRequestId,
      };
    });

    this.recordLockTrace(tracker);
    const partnerOwner = await prisma.partnerProfile.findUnique({
      where: { id: result.booking.partnerProfileId },
    });
    const sanitizedBooking =
      partnerOwner?.userId === actor.userId
        ? await this.sanitizePartnerBooking(result.booking, actor.role)
        : this.sanitizeBooking(result.booking, { viewerRole: actor.role });
    return {
      ticket: result.ticket,
      booking: sanitizedBooking,
      supersededPayoutRequestId: result.supersededPayoutRequestId,
      supersededPayoutIds: result.supersededPayoutRequestId
        ? [result.supersededPayoutRequestId]
        : [],
    };
  }

  async adminResolveDisputeTicket(
    adminActor: { userId: string; role: UserRole },
    ticketId: string,
    rawPayload: unknown
  ) {
    const allowedRoles = new Set<UserRole>([
      UserRole.SUPER_ADMIN,
      UserRole.OPERATIONS_ADMIN,
      UserRole.CLINICAL_ADMIN,
      UserRole.SUPPORT_ADMIN,
    ]);
    if (!allowedRoles.has(adminActor.role)) {
      throw new AppError('Not authorized to resolve service dispute tickets', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
    }

    const input = parseZodOrThrow<ReturnType<typeof adminResolveDisputeTicketSchema.parse>>(
      adminResolveDisputeTicketSchema,
      rawPayload
    );

    const updated = await runSerializableTransaction(async (tx) => {
      const ticket = await tx.serviceDisputeTicket.findUnique({ where: { id: ticketId } });
      if (!ticket) {
        throw new AppError('Dispute ticket not found', 404, ErrorCodes.RESOURCE_NOT_FOUND);
      }

      const resolvedTicket = await tx.serviceDisputeTicket.update({
        where: { id: ticketId },
        data: {
          status: input.status,
          resolvedByAdminUserId: adminActor.userId,
          resolutionNotes: input.resolutionNotes,
          resolvedAt: new Date(),
        },
      });

      if (input.status === DisputeTicketStatus.RESOLVED_PARTNER_FAVOR) {
        const settlement = await tx.partnerSettlementLedger.findUnique({
          where: { bookingId: ticket.bookingId },
        });
        if (
          settlement &&
          settlement.settlementStatus !== MarketplaceSettlementStatus.SETTLED_PAID
        ) {
          await tx.partnerSettlementLedger.update({
            where: { id: settlement.id },
            data: {
              settlementStatus: MarketplaceSettlementStatus.ELIGIBLE_FOR_PAYOUT,
            },
          });
          await tx.marketplaceBooking.update({
            where: { id: ticket.bookingId },
            data: {
              bookingStatus: MarketplaceBookingStatus.COMPLETED,
              settlementStatus: MarketplaceSettlementStatus.ELIGIBLE_FOR_PAYOUT,
            },
          });
        }
      }

      return resolvedTicket;
    });
    return updated;
  }

  /**
   * Verifies `ON DELETE RESTRICT` referential integrity by attempting a database delete
   * and converting Prisma `P2003` foreign key errors into `409 Conflict`.
   */
  async attemptDeleteProtectedEntity(
    entityType: 'PartnerProfile' | 'PartnerServiceCatalog' | 'MarketplaceBooking',
    id: string
  ) {
    try {
      if (entityType === 'PartnerProfile') {
        return await prisma.partnerProfile.delete({ where: { id } });
      }
      if (entityType === 'PartnerServiceCatalog') {
        return await prisma.partnerServiceCatalog.delete({ where: { id } });
      }
      return await prisma.marketplaceBooking.delete({ where: { id } });
    } catch (err) {
      if (isPrismaForeignKeyConstraintError(err)) {
        throw new AppError(`ON DELETE RESTRICT: Cannot delete ${entityType} (${id}) because dependent marketplace financial or clinical records reference it`, 409, ErrorCodes.CONFLICT);
      }
      throw err;
    }
  }

  // ==========================================================================
  // 14. ADDITIVE PATIENT, PARTNER & ADMIN WORKSPACE QUERIES (DAY 2)
  // ==========================================================================

  /**
   * Grants or updates the patient's MARKETPLACE_SERVICE_DELIVERY consent so that
   * authenticated patients can book verified marketplace partners directly from Android.
   */
  async upsertPatientMarketplaceConsent(
    patientActor: { userId: string; role: UserRole },
    rawPayload?: unknown
  ) {
    if (patientActor.role !== UserRole.PATIENT) {
      throw new AppError(
        'Only authenticated PATIENT accounts can grant marketplace service delivery consent',
        403,
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }

    const body =
      rawPayload && typeof rawPayload === 'object' && !Array.isArray(rawPayload)
        ? (rawPayload as Record<string, unknown>)
        : {};
    if (typeof body.isGranted !== 'boolean') {
      throw new AppError(
        'Explicit boolean isGranted is required to grant or withdraw marketplace consent',
        400,
        ErrorCodes.VALIDATION_ERROR
      );
    }
    const isGranted = body.isGranted;
    const consentVersion =
      typeof body.consentVersion === 'string' && body.consentVersion.trim().length > 0
        ? body.consentVersion.trim().slice(0, 32)
        : '1.0';

    const tracker = new LockOrderTracker();
    const saved = await runSerializableTransaction(async (tx) => {
      tracker.acquire(LockLevel.L1_USER, 'User', patientActor.userId);
      let patient = await tx.patient.findUnique({
        where: { userId: patientActor.userId },
      });

      if (!patient) {
        const userRecord = await tx.user.findUnique({
          where: { id: patientActor.userId },
        });
        patient = await tx.patient.create({
          data: {
            patientId: `NTA-2026-${Math.floor(100000 + Math.random() * 899999)}`,
            userId: patientActor.userId,
            fullName: userRecord?.fullName || 'AYUVDWAR Patient',
            city: 'Todabhim',
            state: 'Rajasthan',
            pincode: '321611',
          },
        });
      }
      tracker.acquire(LockLevel.L2_PATIENT, 'Patient', patient.id);

      const now = new Date();
      const existingConsent = await tx.patientConsent.findUnique({
        where: {
          patientUserId_purpose: {
            patientUserId: patientActor.userId,
            purpose: ConsentPurpose.MARKETPLACE_SERVICE_DELIVERY,
          },
        },
      });

      const consentRecord = await tx.patientConsent.upsert({
        where: {
          patientUserId_purpose: {
            patientUserId: patientActor.userId,
            purpose: ConsentPurpose.MARKETPLACE_SERVICE_DELIVERY,
          },
        },
        create: {
          patientUserId: patientActor.userId,
          patientProfileId: patient.id,
          purpose: ConsentPurpose.MARKETPLACE_SERVICE_DELIVERY,
          isGranted,
          consentVersion,
          grantedAt: isGranted ? now : null,
          revokedAt: isGranted ? null : now,
        },
        update: {
          patientProfileId: patient.id,
          isGranted,
          consentVersion,
          grantedAt: isGranted ? now : existingConsent?.grantedAt ?? null,
          revokedAt: isGranted ? null : now,
        },
      });

      tracker.acquire(LockLevel.L3_PATIENT_CONSENT, 'PatientConsent', consentRecord.id);

      await auditService.record(
        {
          actorId: patientActor.userId,
          action: isGranted ? AuditAction.PATIENT_CONSENT_GRANTED : AuditAction.PATIENT_CONSENT_REVOKED,
          resourceType: 'PatientConsent',
          resourceId: consentRecord.id,
          details: {
            purpose: ConsentPurpose.MARKETPLACE_SERVICE_DELIVERY,
            isGranted,
            consentVersion,
          },
        },
        tx
      );

      return consentRecord;
    });

    this.recordLockTrace(tracker);
    return saved;
  }

  /**
   * Lists the authenticated patient's own marketplace bookings with sanitized details,
   * partner display info, service title, latest payment record, and patient-only completion OTP.
   */
  async listPatientMarketplaceBookings(patientActor: { userId: string; role: UserRole }) {
    if (patientActor.role !== UserRole.PATIENT) {
      throw new AppError(
        'Only authenticated PATIENT accounts can list their marketplace bookings',
        403,
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }

    const bookings = await prisma.marketplaceBooking.findMany({
      where: { bookedByUserId: patientActor.userId },
      orderBy: { createdAt: 'desc' },
    });

    const items: Array<Record<string, any>> = [];
    for (const b of bookings) {
      const sanitized = this.sanitizeBooking(b, {
        viewerRole: patientActor.role,
        isPatientOwner: true,
      });
      const partner = await prisma.partnerProfile.findUnique({
        where: { id: b.partnerProfileId },
      });
      const service = await prisma.partnerServiceCatalog.findUnique({
        where: { id: b.serviceCatalogId },
      });
      const payments = await prisma.paymentLedgerEntry.findMany({
        where: { bookingId: b.id },
        orderBy: { createdAt: 'desc' },
      });
      const refunds = await prisma.refundRequest.findMany({
        where: { bookingId: b.id },
        orderBy: { createdAt: 'desc' },
      });
      const disputes = await prisma.serviceDisputeTicket.findMany({
        where: { bookingId: b.id },
        orderBy: { createdAt: 'desc' },
      });

      items.push({
        ...sanitized,
        partnerSummary: partner
          ? {
              id: partner.id,
              displayName: partner.displayName,
              partnerCategory: partner.partnerCategory,
              verificationStatus: partner.verificationStatus,
              serviceCity: partner.serviceCity,
              servicePincode: partner.servicePincode,
            }
          : null,
        serviceSummary: service
          ? {
              id: service.id,
              serviceCode: service.serviceCode,
              serviceNameEn: service.serviceNameEn,
              serviceNameHi: service.serviceNameHi,
              deliveryMode: service.deliveryMode,
              durationMinutes: service.durationMinutes,
            }
          : null,
        latestPayment: payments[0] ?? null,
        latestRefund: refunds[0] ?? null,
        latestDispute: disputes[0]
          ? {
              id: disputes[0].id,
              category: disputes[0].category,
              status: disputes[0].status,
              resolutionNotes: disputes[0].resolutionNotes,
            }
          : null,
      });
    }

    return { items };
  }

  /**
   * Returns the authenticated partner's own workspace: profile, masked payout accounts,
   * service catalog items, availability slots, assigned bookings (strictly sanitized so
   * patient completion OTP is NEVER exposed to partner), settlements, payout requests,
   * and recovery ledgers.
   */
  async getPartnerWorkspaceOverview(partnerActor: { userId: string; role: UserRole }) {
    if (!PARTNER_USER_ROLES.has(partnerActor.role)) {
      throw new AppError(
        `Role ${partnerActor.role} is not eligible for Partner Marketplace console access`,
        403,
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }

    const profile = await prisma.partnerProfile.findUnique({
      where: { userId: partnerActor.userId },
    });
    if (!profile) {
      return {
        profile: null,
        payoutAccounts: [],
        services: [],
        availabilitySlots: [],
        bookings: [],
        settlements: [],
        payoutRequests: [],
        recoveries: [],
      };
    }

    const [
      rawPayoutAccounts,
      services,
      availabilitySlots,
      rawBookings,
      settlements,
      payoutRequests,
      recoveries,
    ] = await Promise.all([
      prisma.partnerPayoutAccount.findMany({
        where: { partnerProfileId: profile.id },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.partnerServiceCatalog.findMany({
        where: { partnerProfileId: profile.id },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.partnerAvailabilitySlot.findMany({
        where: { partnerProfileId: profile.id },
        orderBy: { slotStartTime: 'asc' },
      }),
      prisma.marketplaceBooking.findMany({
        where: { partnerProfileId: profile.id },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.partnerSettlementLedger.findMany({
        where: { partnerProfileId: profile.id },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.partnerPayoutRequest.findMany({
        where: { partnerProfileId: profile.id },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.partnerRecoveryLedger.findMany({
        where: { partnerProfileId: profile.id },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const serviceMap = new Map<string, Record<string, any>>(
      services.map((s: Record<string, any>) => [String(s.id), s])
    );
    const sanitizedBookings = await Promise.all(rawBookings.map(async (b: Record<string, any>) => {
      const clean = await this.sanitizePartnerBooking(b, partnerActor.role);
      // Authorize delivery address for home-visit/delivery modes only when booking is confirmed or active
      const authorizedStatusesForAddress = new Set<MarketplaceBookingStatus>([
        MarketplaceBookingStatus.CONFIRMED,
        MarketplaceBookingStatus.PARTNER_ACCEPTED,
        MarketplaceBookingStatus.IN_PROGRESS,
        MarketplaceBookingStatus.SERVICE_COMPLETED_PENDING_PATIENT_CONFIRMATION,
      ]);
      if (!authorizedStatusesForAddress.has(b.bookingStatus)) {
        delete clean.patientAddress;
        delete clean.clinicalNotes;
      }
      const svc = serviceMap.get(String(b.serviceCatalogId));
      return {
        ...clean,
        serviceSummary: svc
          ? {
              id: svc.id,
              serviceCode: svc.serviceCode,
              serviceNameEn: svc.serviceNameEn,
              serviceNameHi: svc.serviceNameHi,
              deliveryMode: svc.deliveryMode,
              durationMinutes: svc.durationMinutes,
            }
          : null,
      };
    }));

    return {
      profile: this.sanitizePartnerProfile(profile, partnerActor.role),
      payoutAccounts: rawPayoutAccounts.map((acc: Record<string, any>) =>
        this.sanitizePayoutAccount(acc)
      ),
      services,
      availabilitySlots,
      bookings: sanitizedBookings,
      settlements,
      payoutRequests,
      recoveries,
    };
  }

  /**
   * Role-restricted Admin Marketplace Operations overview for the Admin Web Dashboard.
   * Strictly enforces the FINANCE_ADMIN clinical firewall (FINANCE_ADMIN never receives
   * clinicalNotes or patientAddress) and restricts operational/clinical queues by role.
   */
  async getAdminMarketplaceOverview(adminActor: { userId: string; role: UserRole }) {
    const allowedAdminRoles = new Set<UserRole>([
      UserRole.SUPER_ADMIN,
      UserRole.OPERATIONS_ADMIN,
      UserRole.CLINICAL_ADMIN,
      UserRole.FINANCE_ADMIN,
      UserRole.SUPPORT_ADMIN,
    ]);
    if (!allowedAdminRoles.has(adminActor.role)) {
      throw new AppError(
        'Not authorized to access admin marketplace operations overview',
        403,
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }

    const canVerifyPartnersAndServices =
      adminActor.role === UserRole.SUPER_ADMIN ||
      adminActor.role === UserRole.OPERATIONS_ADMIN ||
      adminActor.role === UserRole.CLINICAL_ADMIN;

    const canManageFinance =
      adminActor.role === UserRole.SUPER_ADMIN || adminActor.role === UserRole.FINANCE_ADMIN;

    const [
      rawPartners,
      rawPayoutAccounts,
      rawServices,
      rawBookings,
      rawPayments,
      rawRefunds,
      rawSettlements,
      rawPayoutRequests,
      rawRecoveries,
      rawDisputes,
      reserveAccount,
    ] = await Promise.all([
      prisma.partnerProfile.findMany({ orderBy: { createdAt: 'desc' } }),
      prisma.partnerPayoutAccount.findMany({ orderBy: { createdAt: 'desc' } }),
      prisma.partnerServiceCatalog.findMany({ orderBy: { createdAt: 'desc' } }),
      prisma.marketplaceBooking.findMany({ orderBy: { createdAt: 'desc' } }),
      canManageFinance
        ? prisma.paymentLedgerEntry.findMany({ orderBy: { createdAt: 'desc' } })
        : Promise.resolve([]),
      canManageFinance
        ? prisma.refundRequest.findMany({ orderBy: { createdAt: 'desc' } })
        : Promise.resolve([]),
      canManageFinance
        ? prisma.partnerSettlementLedger.findMany({ orderBy: { createdAt: 'desc' } })
        : Promise.resolve([]),
      canManageFinance
        ? prisma.partnerPayoutRequest.findMany({ orderBy: { createdAt: 'desc' } })
        : Promise.resolve([]),
      canManageFinance
        ? prisma.partnerRecoveryLedger.findMany({ orderBy: { createdAt: 'desc' } })
        : Promise.resolve([]),
      canVerifyPartnersAndServices || adminActor.role === UserRole.SUPPORT_ADMIN
        ? prisma.serviceDisputeTicket.findMany({ orderBy: { createdAt: 'desc' } })
        : Promise.resolve([]),
      canManageFinance
        ? prisma.platformRefundReserveAccount.findUnique({
            where: { id: 'DEFAULT_RESERVE' },
          })
        : Promise.resolve(null),
    ]);

    return {
      roleCapabilities: {
        role: adminActor.role,
        canVerifyPartnersAndServices,
        canManageFinance,
        canResolveDisputes:
          canVerifyPartnersAndServices || adminActor.role === UserRole.SUPPORT_ADMIN,
      },
      partners: rawPartners.map((p: Record<string, any>) =>
        this.sanitizePartnerProfile(p, adminActor.role)
      ),
      payoutAccounts: canManageFinance
        ? rawPayoutAccounts.map((acc: Record<string, any>) => this.sanitizePayoutAccount(acc))
        : [],
      services: canVerifyPartnersAndServices ? rawServices : [],
      bookings: rawBookings.map((b: Record<string, any>) =>
        this.sanitizeBooking(b, {
          viewerRole: adminActor.role,
          isPatientOwner: false,
        })
      ),
      payments: rawPayments,
      refunds: rawRefunds,
      settlements: rawSettlements,
      payoutRequests: rawPayoutRequests,
      recoveries: rawRecoveries,
      disputes: rawDisputes.map((d: Record<string, any>) => ({
        id: d.id,
        bookingId: d.bookingId,
        raisedByUserId: d.raisedByUserId,
        category: d.category,
        status: d.status,
        resolutionNotes: d.resolutionNotes,
        resolvedByAdminUserId: d.resolvedByAdminUserId,
        createdAt: d.createdAt,
        resolvedAt: d.resolvedAt,
      })),
      reserveAccount: reserveAccount ?? {
        id: 'DEFAULT_RESERVE',
        availableReservePaise: 0,
        lockedPendingRefundPaise: 0,
        totalDisbursedRefundPaise: 0,
        totalRecoveredFromPartnersPaise: 0,
      },
    };
  }
}

export const marketplaceService = new MarketplaceService();


