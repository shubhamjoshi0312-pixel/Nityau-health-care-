import {
  CommissionScopeType,
  DisputeTicketStatus,
  PartnerCategory,
  PartnerVerificationStatus,
  PaymentChannelType,
  PayoutAccountVerificationStatus,
  PayoutMethodType,
  RefundAllocationMode,
  ServiceApprovalStatus,
  ServiceDeliveryMode,
} from '@prisma/client';
import { z } from 'zod';

const PINCODE_REGEX = /^[1-9][0-9]{5}$/;
const UPI_ID_REGEX = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/;
const UTR_REGEX = /^[A-Za-z0-9\-_]{6,64}$/;
const OTP_REGEX = /^[0-9]{6}$/;

export const registerPartnerProfileSchema = z
  .object({
    displayName: z.string().trim().min(2).max(120),
    legalBusinessName: z.string().trim().min(2).max(160).optional(),
    registrationNumber: z.string().trim().min(3).max(80),
    licenseAuthority: z.string().trim().min(2).max(120),
    licenseExpiryDate: z.string().datetime({ offset: true }).or(z.string().min(10)),
    qualificationSummary: z.string().trim().min(2).max(300),
    yearsOfExperience: z.number().int().min(0).max(80).default(0),
    serviceCity: z.string().trim().min(2).max(80),
    servicePincode: z.string().trim().regex(PINCODE_REGEX, 'Invalid 6-digit Indian pincode'),
    serviceRadiusKm: z.number().int().min(1).max(100).default(10),
    clinicAddress: z.string().trim().min(5).max(400).optional(),
    submitForVerification: z.boolean().default(true),
  })
  .strict();

export const updatePartnerProfileSchema = z
  .object({
    displayName: z.string().trim().min(2).max(120).optional(),
    legalBusinessName: z.string().trim().min(2).max(160).nullable().optional(),
    qualificationSummary: z.string().trim().min(2).max(300).optional(),
    yearsOfExperience: z.number().int().min(0).max(80).optional(),
    serviceCity: z.string().trim().min(2).max(80).optional(),
    servicePincode: z
      .string()
      .trim()
      .regex(PINCODE_REGEX, 'Invalid 6-digit Indian pincode')
      .optional(),
    serviceRadiusKm: z.number().int().min(1).max(100).optional(),
    clinicAddress: z.string().trim().min(5).max(400).nullable().optional(),
    isAcceptingBookings: z.boolean().optional(),
    submitForVerification: z.boolean().optional(),
  })
  .strict();

export const adminVerifyPartnerProfileSchema = z
  .object({
    verificationStatus: z.enum([
      PartnerVerificationStatus.PENDING_ADMIN_REVIEW,
      PartnerVerificationStatus.CHANGES_REQUESTED,
      PartnerVerificationStatus.VERIFIED_APPROVED,
      PartnerVerificationStatus.REJECTED,
      PartnerVerificationStatus.SUSPENDED,
    ]),
    rejectionReason: z.string().trim().min(3).max(500).optional(),
    isPubliclyListed: z.boolean().optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (
      (data.verificationStatus === PartnerVerificationStatus.REJECTED ||
        data.verificationStatus === PartnerVerificationStatus.CHANGES_REQUESTED ||
        data.verificationStatus === PartnerVerificationStatus.SUSPENDED) &&
      !data.rejectionReason
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'rejectionReason is required when rejecting, requesting changes, or suspending a partner profile',
        path: ['rejectionReason'],
      });
    }
  });

export const createPayoutAccountSchema = z
  .object({
    // AYUVDWAR pilot payout policy: collect only a UPI VPA. The owner manually
    // transfers earnings to the bank account linked to this verified UPI ID.
    payoutMethod: z.literal(PayoutMethodType.UPI_VPA),
    beneficiaryName: z.string().trim().min(2).max(120),
    upiId: z.string().trim().regex(UPI_ID_REGEX, 'Invalid UPI ID format'),
  })
  .strict();

export const adminVerifyPayoutAccountSchema = z
  .object({
    verificationStatus: z.enum([
      PayoutAccountVerificationStatus.VERIFIED,
      PayoutAccountVerificationStatus.REJECTED,
    ]),
  })
  .strict();


export const createLabTestSelectionSchema = z
  .object({
    serviceCode: z.string().trim().toUpperCase().regex(/^LAB_[A-Z0-9_]{2,35}$/),
  })
  .strict();

export const updateLabTestSelectionSchema = z
  .object({
    basePricePaise: z.number().int().min(100).max(50_000_000).nullable().optional(),
    preparationNotes: z.string().trim().max(500).nullable().optional(),
    durationMinutes: z.number().int().min(10).max(720).nullable().optional(),
  })
  .strict();

export const adminReviewLabTestSelectionSchema = z
  .object({
    decision: z.enum(['APPROVE', 'REJECT']),
    rejectionReason: z.string().trim().min(3).max(500).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.decision === 'REJECT' && !data.rejectionReason) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'rejectionReason is required when rejecting a lab test selection',
        path: ['rejectionReason'],
      });
    }
  });

export const createPartnerServiceCatalogSchema = z
  .object({
    serviceCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9_\-]{3,40}$/, 'serviceCode must be 3-40 uppercase alphanumeric characters'),
    title: z.string().trim().min(3).max(140),
    titleHindi: z.string().trim().min(2).max(140).optional(),
    description: z.string().trim().min(5).max(1000),
    deliveryMode: z
      .nativeEnum(ServiceDeliveryMode)
      .refine(
        (mode) =>
          mode !== ServiceDeliveryMode.TELECONSULTATION &&
          mode !== ServiceDeliveryMode.MEDICINE_DELIVERY,
        'Video consultation and online medicine delivery are not enabled yet'
      ),
    basePricePaise: z.number().int().min(0).max(50_000_000).default(0),
    homeVisitFeePaise: z.number().int().min(0).max(5_000_000).default(0),
    durationMinutes: z.number().int().min(10).max(720),
    preparationInstructions: z.string().trim().max(500).optional(),
  })
  .strict();

export const updatePartnerServiceCatalogSchema = z
  .object({
    title: z.string().trim().min(3).max(140).optional(),
    titleHindi: z.string().trim().min(2).max(140).nullable().optional(),
    description: z.string().trim().min(5).max(1000).optional(),
    basePricePaise: z.number().int().min(100).max(50_000_000).optional(),
    homeVisitFeePaise: z.number().int().min(0).max(5_000_000).optional(),
    durationMinutes: z.number().int().min(10).max(720).optional(),
    preparationInstructions: z.string().trim().max(500).nullable().optional(),
    isActive: z.boolean().optional(),
    priceChangeReason: z.string().trim().min(3).max(300).optional(),
  })
  .strict();

export const adminApproveServiceCatalogSchema = z
  .object({
    approvalStatus: z.enum([
      ServiceApprovalStatus.APPROVED,
      ServiceApprovalStatus.REJECTED,
      ServiceApprovalStatus.SUSPENDED,
    ]),
    rejectionReason: z.string().trim().min(3).max(500).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (
      (data.approvalStatus === ServiceApprovalStatus.REJECTED ||
        data.approvalStatus === ServiceApprovalStatus.SUSPENDED) &&
      !data.rejectionReason
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'rejectionReason is required when rejecting or suspending a partner service',
        path: ['rejectionReason'],
      });
    }
  });

export const createAvailabilitySlotSchema = z
  .object({
    serviceCatalogId: z.string().uuid().optional(),
    slotStartTime: z.string().datetime({ offset: true }).or(z.string().min(10)),
    slotEndTime: z.string().datetime({ offset: true }).or(z.string().min(10)),
    maxConcurrentCapacity: z.number().int().min(1).max(50).default(1),
  })
  .strict();

export const updateAvailabilitySlotSchema = z
  .object({
    isBlocked: z.boolean().optional(),
    maxConcurrentCapacity: z.number().int().min(1).max(50).optional(),
  })
  .strict();

export const upsertCommissionConfigSchema = z
  .object({
    scopeType: z.nativeEnum(CommissionScopeType),
    partnerCategory: z.nativeEnum(PartnerCategory).optional(),
    partnerProfileId: z.string().uuid().optional(),
    serviceCatalogId: z.string().uuid().optional(),
    commissionBasisPoints: z.number().int().min(0).max(3000),
    homeVisitFeeCommissionBps: z.number().int().min(0).max(3000),
    reason: z.string().trim().min(3).max(400),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.scopeType === CommissionScopeType.GLOBAL_DEFAULT) {
      if (data.partnerCategory || data.partnerProfileId || data.serviceCatalogId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'GLOBAL_DEFAULT commission config cannot specify category, partner, or service target IDs',
          path: ['scopeType'],
        });
      }
    } else if (data.scopeType === CommissionScopeType.CATEGORY_OVERRIDE) {
      if (!data.partnerCategory || data.partnerProfileId || data.serviceCatalogId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'CATEGORY_OVERRIDE requires partnerCategory only',
          path: ['partnerCategory'],
        });
      }
    } else if (data.scopeType === CommissionScopeType.PARTNER_OVERRIDE) {
      if (!data.partnerProfileId || data.partnerCategory || data.serviceCatalogId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'PARTNER_OVERRIDE requires partnerProfileId only',
          path: ['partnerProfileId'],
        });
      }
    } else if (data.scopeType === CommissionScopeType.SERVICE_OVERRIDE) {
      if (!data.serviceCatalogId || data.partnerCategory || data.partnerProfileId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'SERVICE_OVERRIDE requires serviceCatalogId only',
          path: ['serviceCatalogId'],
        });
      }
    }
  });

export const createMarketplaceBookingSchema = z
  .object({
    idempotencyKey: z.string().trim().min(6).max(128),
    partnerProfileId: z.string().uuid(),
    serviceCatalogId: z.string().uuid(),
    availabilitySlotId: z.string().uuid(),
    fulfillmentMode: z.enum(['HOME_SAMPLE_COLLECTION', 'CENTER_VISIT']).optional(),
    patientAddress: z.string().trim().min(5).max(500).optional(),
    clinicalNotes: z.string().trim().max(1000).optional(),
  })
  .strict();

export const rescheduleMarketplaceBookingSchema = z
  .object({
    rescheduleIdempotencyKey: z.string().trim().min(6).max(128),
    newAvailabilitySlotId: z.string().uuid(),
    reason: z.string().trim().min(3).max(400),
  })
  .strict();

export const cancelMarketplaceBookingSchema = z
  .object({
    cancellationReason: z.string().trim().min(3).max(400),
  })
  .strict();

export const submitBookingPaymentSchema = z
  .object({
    idempotencyKey: z.string().trim().min(6).max(128),
    amountPaise: z.number().int().min(100),
    channelType: z
      .nativeEnum(PaymentChannelType)
      .default(PaymentChannelType.MANUAL_UTR_VERIFIED),
    externalReferenceUtr: z
      .string()
      .trim()
      .toUpperCase()
      .regex(UTR_REGEX, 'UTR / payment reference must be 6-64 alphanumeric characters'),
  })
  .strict();

export const adminVerifyPaymentSchema = z
  .object({
    decision: z.enum(['VERIFY', 'REJECT']),
    rejectionReason: z.string().trim().min(3).max(400).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.decision === 'REJECT' && !data.rejectionReason) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'rejectionReason is required when rejecting a payment entry',
        path: ['rejectionReason'],
      });
    }
  });

export const paymentWebhookPayloadSchema = z
  .object({
    providerCode: z.string().trim().min(2).max(60),
    providerEventId: z.string().trim().min(4).max(128),
    providerMerchantId: z.string().trim().min(2).max(120),
    eventType: z.enum(['PAYMENT_CAPTURED', 'PAYMENT_FAILED']),
    bookingId: z.string().uuid(),
    amountPaise: z.number().int().min(1),
    externalReferenceUtr: z.string().trim().toUpperCase().regex(UTR_REGEX),
  })
  .strict();

export const partnerRespondBookingSchema = z
  .object({
    decision: z.enum(['ACCEPT', 'REJECT']),
    rejectionReason: z.string().trim().min(3).max(400).optional(),
    reason: z.string().trim().min(3).max(400).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.decision === 'REJECT' && !data.rejectionReason && !data.reason) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'rejectionReason is required when rejecting a booking',
        path: ['rejectionReason'],
      });
    }
  });

export const patientConfirmCompletionSchema = z
  .object({
    otp: z.string().trim().regex(OTP_REGEX, 'Completion OTP must be a 6-digit number').optional(),
    confirmationChannel: z
      .enum(['PATIENT_APP_DIRECT', 'PARTNER_OTP_CHALLENGE', 'OTP_VERIFIED'])
      .default('PATIENT_APP_DIRECT'),
  })
  .strict();

export const adminResolveUnresponsiveCompletionSchema = z
  .object({
    decision: z.enum(['APPROVE_COMPLETION', 'OPEN_DISPUTE']),
    reason: z.string().trim().min(5).max(500),
    secondApproverAdminUserId: z.string().uuid().optional(),
  })
  .strict();

export const createRefundRequestSchema = z
  .object({
    idempotencyKey: z.string().trim().min(6).max(128),
    requestedAmountPaise: z.number().int().min(1),
    allocationMode: z.nativeEnum(RefundAllocationMode).default(RefundAllocationMode.PROPORTIONAL),
    explicitServiceGrossRefundPaise: z.number().int().min(0).optional(),
    explicitHomeVisitGrossRefundPaise: z.number().int().min(0).optional(),
    reason: z.string().trim().min(5).max(500),
  })
  .strict();

export const adminProcessRefundSchema = z
  .object({
    action: z.enum([
      'INITIATE_PROCESSING',
      'CONFIRM_DISBURSED',
      'MARK_GATEWAY_TIMEOUT',
      'RECONCILE_CONFIRM_DISBURSED',
      'RECONCILE_MARK_FAILED',
      'REJECT_REFUND',
    ]),
    approvedAmountPaise: z.number().int().min(1).optional(),
    allocationMode: z.nativeEnum(RefundAllocationMode).optional(),
    explicitServiceGrossRefundPaise: z.number().int().min(0).optional(),
    explicitHomeVisitGrossRefundPaise: z.number().int().min(0).optional(),
    disbursementReferenceUtr: z.string().trim().toUpperCase().regex(UTR_REGEX).optional(),
    reason: z.string().trim().min(3).max(500).optional(),
  })
  .strict();

export const topUpRefundReserveSchema = z
  .object({
    amountPaise: z.number().int().min(100).max(500_000_000),
    bankTreasuryReferenceUtr: z.string().trim().toUpperCase().regex(UTR_REGEX),
    secondApproverAdminUserId: z.string().uuid().optional(),
    reason: z.string().trim().min(5).max(500),
  })
  .strict();

export const createPayoutRequestSchema = z
  .object({
    idempotencyKey: z.string().trim().min(6).max(128),
    payoutAccountId: z.string().uuid(),
    settlementIds: z.array(z.string().uuid()).min(1).max(200).optional(),
  })
  .strict();

export const adminSettlePayoutRequestSchema = z
  .object({
    decision: z.enum(['SETTLE', 'MARK_FAILED', 'FAIL', 'CANCEL']),
    bankReferenceUtr: z.string().trim().toUpperCase().regex(UTR_REGEX).optional(),
    failureReason: z.string().trim().min(3).max(400).optional(),
  })
  .strict();

export const partnerDisputeRecoverySchema = z
  .object({
    disputeReason: z.string().trim().min(5).max(500),
  })
  .strict();

export const adminResolveRecoverySchema = z
  .object({
    action: z.enum(['UPHOLD_RECOVERY', 'RECORD_DIRECT_REPAYMENT', 'WAIVE_RECOVERY']),
    directRepaymentUtr: z.string().trim().toUpperCase().regex(UTR_REGEX).optional(),
    amountPaise: z.number().int().min(1).optional(),
    secondApproverAdminUserId: z.string().uuid().optional(),
    reason: z.string().trim().min(5).max(500),
  })
  .strict();

export const createDisputeTicketSchema = z
  .object({
    category: z.string().trim().min(3).max(80),
    description: z.string().trim().min(5).max(1000),
  })
  .strict();

export const adminResolveDisputeTicketSchema = z
  .object({
    status: z.enum([
      DisputeTicketStatus.RESOLVED_PATIENT_FAVOR,
      DisputeTicketStatus.RESOLVED_PARTNER_FAVOR,
      DisputeTicketStatus.CLOSED,
    ]),
    resolutionNotes: z.string().trim().min(5).max(800),
  })
  .strict();


export const selectLabMasterTestSchema = z
  .object({
    testCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9_\-]{3,40}$/, 'Invalid master test code format'),
    basePricePaise: z.number().int().min(100).max(50_000_000),
    homeCollectionAvailable: z.boolean().default(false),
    centerVisitAvailable: z.boolean().default(true),
    homeVisitFeePaise: z.number().int().min(0).max(5_000_000).default(0),
    turnaroundHours: z.number().int().min(1).max(720).optional(),
    durationMinutes: z.number().int().min(10).max(720).optional(),
    customPreparationInstructions: z.string().trim().max(500).optional(),
    isEnabled: z.boolean().default(true),
    submitForApproval: z.boolean().default(true),
  })
  .strict();

export const updateLabMasterTestSchema = z
  .object({
    basePricePaise: z.number().int().min(100).max(50_000_000).optional(),
    homeCollectionAvailable: z.boolean().optional(),
    centerVisitAvailable: z.boolean().optional(),
    homeVisitFeePaise: z.number().int().min(0).max(5_000_000).optional(),
    turnaroundHours: z.number().int().min(1).max(720).optional(),
    durationMinutes: z.number().int().min(10).max(720).optional(),
    customPreparationInstructions: z.string().trim().max(500).nullable().optional(),
    isEnabled: z.boolean().optional(),
    submitForApproval: z.boolean().optional(),
    priceChangeReason: z.string().trim().min(3).max(300).optional(),
  })
  .strict();

export const saveLabClinicalReviewSchema = z
  .object({
    status: z.enum(['VERIFIED', 'REJECTED']),
    specimenType: z.string().trim().min(2).max(250).optional(),
    tubeOrContainer: z.string().trim().min(2).max(250).optional(),
    additive: z.string().trim().min(2).max(250).optional(),
    requiredVolume: z.string().trim().min(2).max(150).optional(),
    collectionMethod: z.string().trim().min(5).max(1000).optional(),
    patientPreparation: z.string().trim().min(5).max(1000).optional(),
    precautions: z.string().trim().min(5).max(1000).optional(),
    storageAndTransport: z.string().trim().min(5).max(1000).optional(),
    rejectionCriteria: z.string().trim().min(5).max(1000).optional(),
    contraindications: z.string().trim().min(5).max(1000).optional(),
    methodNotes: z.string().trim().max(1000).optional(),
    reviewNotes: z.string().trim().min(5).max(1000),
  })
  .strict()
  .superRefine((data, context) => {
    if (data.status !== 'VERIFIED') return;
    const requiredFields = [
      'specimenType',
      'tubeOrContainer',
      'additive',
      'requiredVolume',
      'collectionMethod',
      'patientPreparation',
      'precautions',
      'storageAndTransport',
      'rejectionCriteria',
      'contraindications',
    ] as const;
    for (const field of requiredFields) {
      if (!data[field]) {
        context.addIssue({
          code: 'custom',
          path: [field],
          message: 'A qualified reviewer must supply this field before verification.',
        });
      }
    }
  });


export const labMasterTestSearchQuerySchema = z
  .object({
    category: z.string().trim().max(60).optional(),
    itemType: z.string().trim().max(40).optional(),
    search: z.string().trim().max(120).optional(),
    homeCollectionOnly: z
      .union([z.boolean(), z.string()])
      .optional()
      .transform((value) => value === true || value === 'true'),
  })
  .strict();

export const publicCatalogSearchQuerySchema = z
  .object({
    partnerCategory: z.nativeEnum(PartnerCategory).optional(),
    category: z.nativeEnum(PartnerCategory).optional(),
    city: z.string().trim().min(1).max(80).optional(),
    pincode: z.string().trim().regex(PINCODE_REGEX).optional(),
    deliveryMode: z.nativeEnum(ServiceDeliveryMode).optional(),
  })
  .strict();
