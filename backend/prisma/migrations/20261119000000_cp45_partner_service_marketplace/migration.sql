-- ============================================================================
-- NityaAyu Healthcare — Phase 3 (Checkpoint 4.5-B1)
-- Partner Service Marketplace Backend Migration
-- Additive Only: Preserves Checkpoint 4.4 Auth, Patient Identity & Home-Care
-- ============================================================================

-- Required for GiST composite UUID + TSTZRANGE exclusion constraint
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- 1. Extend Existing Enums (Additive Only)
ALTER TYPE "ConsentPurpose" ADD VALUE IF NOT EXISTS 'MARKETPLACE_SERVICE_DELIVERY';

ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PARTNER_PROFILE_REGISTERED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PARTNER_PROFILE_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PARTNER_VERIFICATION_STATUS_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PARTNER_PAYOUT_ACCOUNT_CREATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PARTNER_PAYOUT_ACCOUNT_VERIFIED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PARTNER_SERVICE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PARTNER_SERVICE_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PARTNER_SERVICE_PRICE_CHANGED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PARTNER_SERVICE_APPROVAL_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PARTNER_AVAILABILITY_SLOT_CREATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PARTNER_AVAILABILITY_SLOT_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PLATFORM_COMMISSION_CONFIG_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'MARKETPLACE_BOOKING_CREATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'MARKETPLACE_BOOKING_RESCHEDULED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'MARKETPLACE_BOOKING_STATUS_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'MARKETPLACE_BOOKING_COMPLETION_OTP_ISSUED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'MARKETPLACE_BOOKING_COMPLETION_CONFIRMED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'MARKETPLACE_BOOKING_UNRESPONSIVE_ESCALATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'MARKETPLACE_BOOKING_CANCELLED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'MARKETPLACE_PAYMENT_SUBMITTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'MARKETPLACE_PAYMENT_WEBHOOK_PROCESSED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'MARKETPLACE_PAYMENT_VERIFIED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'MARKETPLACE_PAYMENT_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'MARKETPLACE_REFUND_RESERVE_TOPPED_UP';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'MARKETPLACE_REFUND_REQUESTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'MARKETPLACE_REFUND_PROCESSED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'MARKETPLACE_REFUND_RECONCILED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'MARKETPLACE_SETTLEMENT_CREATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'MARKETPLACE_SETTLEMENT_RELEASED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'MARKETPLACE_PAYOUT_REQUESTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'MARKETPLACE_PAYOUT_SUPERSEDED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'MARKETPLACE_PAYOUT_SETTLED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'MARKETPLACE_PARTNER_RECOVERY_RECORDED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'MARKETPLACE_PARTNER_RECOVERY_DISPUTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'MARKETPLACE_PARTNER_RECOVERY_DEDUCTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'MARKETPLACE_PARTNER_RECOVERY_WAIVED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'MARKETPLACE_DISPUTE_OPENED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'MARKETPLACE_DISPUTE_RESOLVED';

-- 2. Create New Marketplace Enums
CREATE TYPE "PartnerCategory" AS ENUM (
  'DOCTOR',
  'LABORATORY',
  'STAFF_NURSE',
  'CRITICAL_CARE_NURSE',
  'ICU_NURSE',
  'GDA_CAREGIVER',
  'PHYSIOTHERAPIST',
  'PHLEBOTOMIST',
  'PHARMACY',
  'DELIVERY_PARTNER',
  'HOSPITAL_PARTNER'
);

CREATE TYPE "PartnerVerificationStatus" AS ENUM (
  'DRAFT',
  'PENDING_ADMIN_REVIEW',
  'VERIFIED_APPROVED',
  'CHANGES_REQUESTED',
  'REJECTED',
  'SUSPENDED'
);

CREATE TYPE "ServiceDeliveryMode" AS ENUM (
  'HOME_VISIT',
  'CLINIC_OR_FACILITY',
  'TELECONSULTATION',
  'SAMPLE_PICKUP',
  'MEDICINE_DELIVERY'
);

CREATE TYPE "ServiceApprovalStatus" AS ENUM (
  'PENDING_APPROVAL',
  'APPROVED',
  'REJECTED',
  'SUSPENDED'
);

CREATE TYPE "CommissionScopeType" AS ENUM (
  'GLOBAL_DEFAULT',
  'CATEGORY_OVERRIDE',
  'PARTNER_OVERRIDE',
  'SERVICE_OVERRIDE'
);

CREATE TYPE "MarketplaceBookingStatus" AS ENUM (
  'PENDING_PAYMENT',
  'PAYMENT_SUBMITTED_AWAITING_VERIFICATION',
  'CONFIRMED',
  'PARTNER_ACCEPTED',
  'PARTNER_REJECTED',
  'IN_PROGRESS',
  'SERVICE_COMPLETED_PENDING_PATIENT_CONFIRMATION',
  'UNRESPONSIVE_ESCALATED_ADMIN_REVIEW',
  'COMPLETED',
  'CANCELLED_BY_PATIENT',
  'CANCELLED_BY_PARTNER',
  'CANCELLED_BY_ADMIN',
  'EXPIRED_UNPAID',
  'DISPUTED'
);

CREATE TYPE "MarketplacePaymentStatus" AS ENUM (
  'UNPAID',
  'PAYMENT_PENDING_VERIFICATION',
  'PAID_VERIFIED',
  'PAYMENT_FAILED',
  'REFUND_PENDING',
  'PARTIALLY_REFUNDED',
  'FULLY_REFUNDED'
);

CREATE TYPE "PaymentChannelType" AS ENUM (
  'GATEWAY_WEBHOOK',
  'MANUAL_UTR_VERIFIED',
  'ADMIN_VERIFIED_TRANSFER'
);

CREATE TYPE "PaymentLedgerEntryType" AS ENUM (
  'COLLECTION_CREDIT',
  'REFUND_DEBIT'
);

CREATE TYPE "PaymentVerificationStatus" AS ENUM (
  'PENDING',
  'VERIFIED',
  'REJECTED'
);

CREATE TYPE "MarketplaceRefundStatus" AS ENUM (
  'NONE',
  'REFUND_REQUESTED',
  'REFUND_APPROVED',
  'REFUND_PROCESSING',
  'REFUND_GATEWAY_RECONCILIATION_REQUIRED',
  'REFUND_COMPLETED',
  'REFUND_REJECTED',
  'REFUND_FAILED'
);

CREATE TYPE "RefundAllocationMode" AS ENUM (
  'PROPORTIONAL',
  'SERVICE_ONLY',
  'HOME_VISIT_ONLY',
  'EXPLICIT_SPLIT'
);

CREATE TYPE "MarketplaceSettlementStatus" AS ENUM (
  'NOT_ELIGIBLE',
  'HELD_IN_ESCROW',
  'HELD_DISPUTE_WINDOW',
  'HELD_ADMIN_REVIEW',
  'ELIGIBLE_FOR_PAYOUT',
  'PAYOUT_INITIATED',
  'SETTLED_PAID',
  'REVERSED_REFUNDED'
);

CREATE TYPE "PayoutMethodType" AS ENUM (
  'BANK_IMPS_NEFT',
  'UPI_VPA'
);

CREATE TYPE "PayoutAccountVerificationStatus" AS ENUM (
  'PENDING_VERIFICATION',
  'VERIFIED',
  'REJECTED'
);

CREATE TYPE "PayoutRequestStatus" AS ENUM (
  'REQUESTED',
  'APPROVED_PROCESSING',
  'SETTLED',
  'FAILED',
  'CANCELLED_SUPERSEDED'
);

CREATE TYPE "PartnerRecoveryStatus" AS ENUM (
  'PENDING_DEDUCTION',
  'PARTIALLY_RECOVERED',
  'FULLY_RECOVERED',
  'DISPUTED_BY_PARTNER',
  'SETTLED_DIRECT_REPAYMENT',
  'WAIVED_BY_ADMIN'
);

CREATE TYPE "RecoveryDeductionMethod" AS ENUM (
  'PAYOUT_OFFSET',
  'DIRECT_BANK_REPAYMENT',
  'ADMIN_WAIVER'
);

CREATE TYPE "ReserveLedgerEntryType" AS ENUM (
  'TOP_UP_CREDIT',
  'REFUND_LOCK_RESERVE',
  'REFUND_DISBURSED_FINAL',
  'REFUND_LOCK_RELEASED',
  'RECOVERY_REPLENISH_CREDIT'
);

CREATE TYPE "DisputeTicketStatus" AS ENUM (
  'OPEN',
  'UNDER_ADMIN_REVIEW',
  'RESOLVED_PATIENT_FAVOR',
  'RESOLVED_PARTNER_FAVOR',
  'RESOLVED_PARTIAL_REFUND',
  'CLOSED'
);

-- 3. Create Tables & Constraints (All FK references use ON DELETE RESTRICT)

-- 3.1 PartnerProfile
CREATE TABLE "PartnerProfile" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "userId" TEXT NOT NULL,
  "partnerCategory" "PartnerCategory" NOT NULL,
  "displayName" VARCHAR(120) NOT NULL,
  "legalBusinessName" VARCHAR(160),
  "registrationNumberEncrypted" TEXT NOT NULL,
  "licenseNumberHash" VARCHAR(64) NOT NULL,
  "licenseNumberMasked" VARCHAR(32) NOT NULL,
  "licenseAuthority" VARCHAR(120) NOT NULL,
  "licenseExpiryDate" TIMESTAMPTZ NOT NULL,
  "qualificationSummary" VARCHAR(300) NOT NULL,
  "yearsOfExperience" INTEGER NOT NULL DEFAULT 0,
  "serviceCity" VARCHAR(80) NOT NULL,
  "servicePincode" VARCHAR(10) NOT NULL,
  "serviceRadiusKm" INTEGER NOT NULL DEFAULT 10,
  "clinicAddressEncrypted" TEXT,
  "verificationStatus" "PartnerVerificationStatus" NOT NULL DEFAULT 'DRAFT',
  "verifiedByAdminUserId" TEXT,
  "verifiedAt" TIMESTAMPTZ,
  "rejectionReason" VARCHAR(500),
  "isPubliclyListed" BOOLEAN NOT NULL DEFAULT false,
  "isAcceptingBookings" BOOLEAN NOT NULL DEFAULT false,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "PartnerProfile_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PartnerProfile_userId_key" UNIQUE ("userId"),
  CONSTRAINT "PartnerProfile_licenseNumberHash_key" UNIQUE ("licenseNumberHash"),
  CONSTRAINT "PartnerProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PartnerProfile_verifiedByAdminUserId_fkey" FOREIGN KEY ("verifiedByAdminUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PartnerProfile_experience_chk" CHECK ("yearsOfExperience" >= 0 AND "yearsOfExperience" <= 80),
  CONSTRAINT "PartnerProfile_radius_chk" CHECK ("serviceRadiusKm" >= 1 AND "serviceRadiusKm" <= 100),
  CONSTRAINT "PartnerProfile_public_listing_requires_verified_chk" CHECK (
    ("isPubliclyListed" = false AND "isAcceptingBookings" = false)
    OR ("verificationStatus" = 'VERIFIED_APPROVED')
  )
);

CREATE INDEX "PartnerProfile_category_status_city_idx"
  ON "PartnerProfile"("partnerCategory", "verificationStatus", "isPubliclyListed", "serviceCity");
CREATE INDEX "PartnerProfile_servicePincode_idx"
  ON "PartnerProfile"("servicePincode");

-- 3.2 PartnerPayoutAccount
CREATE TABLE "PartnerPayoutAccount" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "partnerProfileId" UUID NOT NULL,
  "payoutMethod" "PayoutMethodType" NOT NULL,
  "beneficiaryName" VARCHAR(120) NOT NULL,
  "accountDetailsEncrypted" TEXT NOT NULL,
  "accountDestinationHash" VARCHAR(64) NOT NULL,
  "maskedDestination" VARCHAR(40) NOT NULL,
  "verificationStatus" "PayoutAccountVerificationStatus" NOT NULL DEFAULT 'PENDING_VERIFICATION',
  "verifiedByAdminUserId" TEXT,
  "verifiedAt" TIMESTAMPTZ,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "PartnerPayoutAccount_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PartnerPayoutAccount_partner_dest_key" UNIQUE ("partnerProfileId", "accountDestinationHash"),
  CONSTRAINT "PartnerPayoutAccount_partnerProfileId_fkey" FOREIGN KEY ("partnerProfileId") REFERENCES "PartnerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PartnerPayoutAccount_verifiedByAdminUserId_fkey" FOREIGN KEY ("verifiedByAdminUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "PartnerPayoutAccount_partner_status_idx"
  ON "PartnerPayoutAccount"("partnerProfileId", "verificationStatus", "isActive");

-- 3.3 PartnerServiceCatalog
CREATE TABLE "PartnerServiceCatalog" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "partnerProfileId" UUID NOT NULL,
  "serviceCode" VARCHAR(40) NOT NULL,
  "title" VARCHAR(140) NOT NULL,
  "titleHindi" VARCHAR(140),
  "description" VARCHAR(1000) NOT NULL,
  "deliveryMode" "ServiceDeliveryMode" NOT NULL,
  "basePricePaise" INTEGER NOT NULL,
  "homeVisitFeePaise" INTEGER NOT NULL DEFAULT 0,
  "durationMinutes" INTEGER NOT NULL,
  "preparationInstructions" VARCHAR(500),
  "approvalStatus" "ServiceApprovalStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
  "approvedByAdminUserId" TEXT,
  "approvedAt" TIMESTAMPTZ,
  "rejectionReason" VARCHAR(500),
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "PartnerServiceCatalog_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PartnerServiceCatalog_partner_code_key" UNIQUE ("partnerProfileId", "serviceCode"),
  CONSTRAINT "PartnerServiceCatalog_partnerProfileId_fkey" FOREIGN KEY ("partnerProfileId") REFERENCES "PartnerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PartnerServiceCatalog_approvedByAdminUserId_fkey" FOREIGN KEY ("approvedByAdminUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PartnerServiceCatalog_basePricePaise_chk" CHECK ("basePricePaise" >= 100 AND "basePricePaise" <= 50000000),
  CONSTRAINT "PartnerServiceCatalog_homeVisitFeePaise_chk" CHECK ("homeVisitFeePaise" >= 0 AND "homeVisitFeePaise" <= 5000000),
  CONSTRAINT "PartnerServiceCatalog_durationMinutes_chk" CHECK ("durationMinutes" >= 10 AND "durationMinutes" <= 720)
);

CREATE INDEX "PartnerServiceCatalog_partner_status_idx"
  ON "PartnerServiceCatalog"("partnerProfileId", "approvalStatus", "isActive");
CREATE INDEX "PartnerServiceCatalog_delivery_status_idx"
  ON "PartnerServiceCatalog"("deliveryMode", "approvalStatus", "isActive");

-- 3.4 PartnerServicePriceHistory
CREATE TABLE "PartnerServicePriceHistory" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "serviceCatalogId" UUID NOT NULL,
  "previousBasePricePaise" INTEGER NOT NULL,
  "newBasePricePaise" INTEGER NOT NULL,
  "previousHomeVisitFeePaise" INTEGER NOT NULL,
  "newHomeVisitFeePaise" INTEGER NOT NULL,
  "changedByUserId" TEXT NOT NULL,
  "reason" VARCHAR(300),
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "PartnerServicePriceHistory_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PartnerServicePriceHistory_serviceCatalogId_fkey" FOREIGN KEY ("serviceCatalogId") REFERENCES "PartnerServiceCatalog"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PartnerServicePriceHistory_changedByUserId_fkey" FOREIGN KEY ("changedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PartnerServicePriceHistory_prices_chk" CHECK (
    "previousBasePricePaise" >= 100 AND "newBasePricePaise" >= 100
    AND "previousHomeVisitFeePaise" >= 0 AND "newHomeVisitFeePaise" >= 0
  )
);

CREATE INDEX "PartnerServicePriceHistory_service_created_idx"
  ON "PartnerServicePriceHistory"("serviceCatalogId", "createdAt");

-- 3.5 PartnerAvailabilitySlot
CREATE TABLE "PartnerAvailabilitySlot" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "partnerProfileId" UUID NOT NULL,
  "serviceCatalogId" UUID,
  "slotStartTime" TIMESTAMPTZ NOT NULL,
  "slotEndTime" TIMESTAMPTZ NOT NULL,
  "maxConcurrentCapacity" INTEGER NOT NULL DEFAULT 1,
  "bookedCount" INTEGER NOT NULL DEFAULT 0,
  "isBlocked" BOOLEAN NOT NULL DEFAULT false,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "PartnerAvailabilitySlot_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PartnerAvailabilitySlot_partner_time_key" UNIQUE ("partnerProfileId", "slotStartTime", "slotEndTime"),
  CONSTRAINT "PartnerAvailabilitySlot_partnerProfileId_fkey" FOREIGN KEY ("partnerProfileId") REFERENCES "PartnerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PartnerAvailabilitySlot_serviceCatalogId_fkey" FOREIGN KEY ("serviceCatalogId") REFERENCES "PartnerServiceCatalog"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PartnerAvailabilitySlot_time_order_chk" CHECK ("slotEndTime" > "slotStartTime"),
  CONSTRAINT "PartnerAvailabilitySlot_capacity_chk" CHECK (
    "maxConcurrentCapacity" >= 1
    AND "maxConcurrentCapacity" <= 50
    AND "bookedCount" >= 0
    AND "bookedCount" <= "maxConcurrentCapacity"
  )
);

CREATE INDEX "PartnerAvailabilitySlot_partner_start_blocked_idx"
  ON "PartnerAvailabilitySlot"("partnerProfileId", "slotStartTime", "isBlocked");

-- 3.6 PlatformCommissionConfig (Default 500 bps = 5%)
CREATE TABLE "PlatformCommissionConfig" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "scopeType" "CommissionScopeType" NOT NULL DEFAULT 'GLOBAL_DEFAULT',
  "partnerCategory" "PartnerCategory",
  "partnerProfileId" UUID,
  "serviceCatalogId" UUID,
  "commissionBasisPoints" INTEGER NOT NULL DEFAULT 500,
  "homeVisitFeeCommissionBps" INTEGER NOT NULL DEFAULT 500,
  "effectiveFrom" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "effectiveTo" TIMESTAMPTZ,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "configuredByAdminUserId" TEXT NOT NULL,
  "reason" VARCHAR(400) NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "PlatformCommissionConfig_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PlatformCommissionConfig_partnerProfileId_fkey" FOREIGN KEY ("partnerProfileId") REFERENCES "PartnerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PlatformCommissionConfig_serviceCatalogId_fkey" FOREIGN KEY ("serviceCatalogId") REFERENCES "PartnerServiceCatalog"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PlatformCommissionConfig_configuredByAdminUserId_fkey" FOREIGN KEY ("configuredByAdminUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PlatformCommissionConfig_bps_range_chk" CHECK (
    "commissionBasisPoints" >= 0 AND "commissionBasisPoints" <= 3000
    AND "homeVisitFeeCommissionBps" >= 0 AND "homeVisitFeeCommissionBps" <= 3000
  ),
  CONSTRAINT "PlatformCommissionConfig_scope_target_chk" CHECK (
    ("scopeType" = 'GLOBAL_DEFAULT' AND "partnerCategory" IS NULL AND "partnerProfileId" IS NULL AND "serviceCatalogId" IS NULL)
    OR ("scopeType" = 'CATEGORY_OVERRIDE' AND "partnerCategory" IS NOT NULL AND "partnerProfileId" IS NULL AND "serviceCatalogId" IS NULL)
    OR ("scopeType" = 'PARTNER_OVERRIDE' AND "partnerProfileId" IS NOT NULL AND "partnerCategory" IS NULL AND "serviceCatalogId" IS NULL)
    OR ("scopeType" = 'SERVICE_OVERRIDE' AND "serviceCatalogId" IS NOT NULL AND "partnerCategory" IS NULL AND "partnerProfileId" IS NULL)
  )
);

CREATE INDEX "PlatformCommissionConfig_scope_active_idx"
  ON "PlatformCommissionConfig"("scopeType", "isActive", "effectiveFrom");

-- Partial unique indexes ensuring at most ONE active commission rule per scope target
CREATE UNIQUE INDEX "PlatformCommissionConfig_one_active_global_default_key"
  ON "PlatformCommissionConfig"("scopeType")
  WHERE "scopeType" = 'GLOBAL_DEFAULT' AND "isActive" = true;

CREATE UNIQUE INDEX "PlatformCommissionConfig_one_active_category_override_key"
  ON "PlatformCommissionConfig"("partnerCategory")
  WHERE "scopeType" = 'CATEGORY_OVERRIDE' AND "isActive" = true;

CREATE UNIQUE INDEX "PlatformCommissionConfig_one_active_partner_override_key"
  ON "PlatformCommissionConfig"("partnerProfileId")
  WHERE "scopeType" = 'PARTNER_OVERRIDE' AND "isActive" = true;

CREATE UNIQUE INDEX "PlatformCommissionConfig_one_active_service_override_key"
  ON "PlatformCommissionConfig"("serviceCatalogId")
  WHERE "scopeType" = 'SERVICE_OVERRIDE' AND "isActive" = true;

-- 3.7 MarketplaceBooking
CREATE TABLE "MarketplaceBooking" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "idempotencyKey" VARCHAR(128) NOT NULL,
  "patientId" UUID NOT NULL,
  "bookedByUserId" TEXT NOT NULL,
  "consentId" UUID NOT NULL,
  "partnerProfileId" UUID NOT NULL,
  "partnerCategorySnapshot" "PartnerCategory" NOT NULL,
  "serviceCatalogId" UUID NOT NULL,
  "availabilitySlotId" UUID NOT NULL,
  "deliveryMode" "ServiceDeliveryMode" NOT NULL,
  "startDateTime" TIMESTAMPTZ NOT NULL,
  "endDateTime" TIMESTAMPTZ NOT NULL,
  "patientAddressEncrypted" TEXT,
  "clinicalNotesEncrypted" TEXT,
  "quotedBasePricePaise" INTEGER NOT NULL,
  "quotedHomeVisitFeePaise" INTEGER NOT NULL DEFAULT 0,
  "grossTotalAmountPaise" INTEGER NOT NULL,
  "appliedCommissionConfigId" UUID NOT NULL,
  "appliedCommissionBps" INTEGER NOT NULL DEFAULT 500,
  "appliedHomeVisitCommissionBps" INTEGER NOT NULL DEFAULT 500,
  "platformServiceCommissionPaise" INTEGER NOT NULL,
  "platformHomeVisitCommissionPaise" INTEGER NOT NULL DEFAULT 0,
  "platformCommissionPaise" INTEGER NOT NULL,
  "partnerServiceSharePaise" INTEGER NOT NULL,
  "partnerHomeVisitSharePaise" INTEGER NOT NULL DEFAULT 0,
  "partnerNetPayablePaise" INTEGER NOT NULL,
  "refundedGrossAmountPaise" INTEGER NOT NULL DEFAULT 0,
  "refundedServiceGrossPaise" INTEGER NOT NULL DEFAULT 0,
  "refundedHomeVisitGrossPaise" INTEGER NOT NULL DEFAULT 0,
  "refundedCommissionPaise" INTEGER NOT NULL DEFAULT 0,
  "refundedPartnerAmountPaise" INTEGER NOT NULL DEFAULT 0,
  "bookingStatus" "MarketplaceBookingStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
  "paymentStatus" "MarketplacePaymentStatus" NOT NULL DEFAULT 'UNPAID',
  "refundStatus" "MarketplaceRefundStatus" NOT NULL DEFAULT 'NONE',
  "settlementStatus" "MarketplaceSettlementStatus" NOT NULL DEFAULT 'NOT_ELIGIBLE',
  "paymentExpiresAt" TIMESTAMPTZ NOT NULL,
  "completionOtpHmac" VARCHAR(128),
  "completionOtpCiphertext" TEXT,
  "completionOtpExpiresAt" TIMESTAMPTZ,
  "otpFailedAttempts" INTEGER NOT NULL DEFAULT 0,
  "otpLockedUntil" TIMESTAMPTZ,
  "completionConfirmedByUserId" TEXT,
  "completionConfirmationChannel" VARCHAR(40),
  "providerAcceptedAt" TIMESTAMPTZ,
  "serviceStartedAt" TIMESTAMPTZ,
  "providerCompletedAt" TIMESTAMPTZ,
  "patientConfirmedCompletionAt" TIMESTAMPTZ,
  "unresponsiveEscalatedAt" TIMESTAMPTZ,
  "adminCompletionReviewedByUserId" TEXT,
  "adminCompletionSecondApproverUserId" TEXT,
  "adminCompletionReviewedAt" TIMESTAMPTZ,
  "adminCompletionReviewReason" VARCHAR(500),
  "continuityHandoverRequired" BOOLEAN NOT NULL DEFAULT false,
  "disputeWindowEndsAt" TIMESTAMPTZ,
  "cancelledAt" TIMESTAMPTZ,
  "cancelledByUserId" TEXT,
  "cancellationReason" VARCHAR(400),
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "MarketplaceBooking_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MarketplaceBooking_idempotencyKey_key" UNIQUE ("idempotencyKey"),
  CONSTRAINT "MarketplaceBooking_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketplaceBooking_bookedByUserId_fkey" FOREIGN KEY ("bookedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketplaceBooking_consentId_fkey" FOREIGN KEY ("consentId") REFERENCES "PatientConsent"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketplaceBooking_partnerProfileId_fkey" FOREIGN KEY ("partnerProfileId") REFERENCES "PartnerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketplaceBooking_serviceCatalogId_fkey" FOREIGN KEY ("serviceCatalogId") REFERENCES "PartnerServiceCatalog"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketplaceBooking_availabilitySlotId_fkey" FOREIGN KEY ("availabilitySlotId") REFERENCES "PartnerAvailabilitySlot"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketplaceBooking_appliedCommissionConfigId_fkey" FOREIGN KEY ("appliedCommissionConfigId") REFERENCES "PlatformCommissionConfig"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketplaceBooking_completionConfirmedByUserId_fkey" FOREIGN KEY ("completionConfirmedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketplaceBooking_adminCompletionReviewedByUserId_fkey" FOREIGN KEY ("adminCompletionReviewedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketplaceBooking_adminCompletionSecondApproverUserId_fkey" FOREIGN KEY ("adminCompletionSecondApproverUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketplaceBooking_cancelledByUserId_fkey" FOREIGN KEY ("cancelledByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MarketplaceBooking_time_order_chk" CHECK ("endDateTime" > "startDateTime"),
  CONSTRAINT "MarketplaceBooking_component_conservation_chk" CHECK (
    "quotedBasePricePaise" >= 100
    AND "quotedHomeVisitFeePaise" >= 0
    AND "platformServiceCommissionPaise" >= 0
    AND "platformHomeVisitCommissionPaise" >= 0
    AND "partnerServiceSharePaise" >= 0
    AND "partnerHomeVisitSharePaise" >= 0
    AND ("platformServiceCommissionPaise" + "partnerServiceSharePaise" = "quotedBasePricePaise")
    AND ("platformHomeVisitCommissionPaise" + "partnerHomeVisitSharePaise" = "quotedHomeVisitFeePaise")
    AND ("platformServiceCommissionPaise" + "platformHomeVisitCommissionPaise" = "platformCommissionPaise")
    AND ("partnerServiceSharePaise" + "partnerHomeVisitSharePaise" = "partnerNetPayablePaise")
  ),
  CONSTRAINT "MarketplaceBooking_total_conservation_chk" CHECK (
    ("quotedBasePricePaise" + "quotedHomeVisitFeePaise" = "grossTotalAmountPaise")
    AND ("platformCommissionPaise" + "partnerNetPayablePaise" = "grossTotalAmountPaise")
  ),
  CONSTRAINT "MarketplaceBooking_cumulative_refund_conservation_chk" CHECK (
    "refundedGrossAmountPaise" >= 0
    AND "refundedGrossAmountPaise" <= "grossTotalAmountPaise"
    AND "refundedServiceGrossPaise" >= 0
    AND "refundedServiceGrossPaise" <= "quotedBasePricePaise"
    AND "refundedHomeVisitGrossPaise" >= 0
    AND "refundedHomeVisitGrossPaise" <= "quotedHomeVisitFeePaise"
    AND ("refundedServiceGrossPaise" + "refundedHomeVisitGrossPaise" = "refundedGrossAmountPaise")
    AND "refundedCommissionPaise" >= 0
    AND "refundedCommissionPaise" <= "platformCommissionPaise"
    AND "refundedPartnerAmountPaise" >= 0
    AND "refundedPartnerAmountPaise" <= "partnerNetPayablePaise"
    AND ("refundedCommissionPaise" + "refundedPartnerAmountPaise" = "refundedGrossAmountPaise")
  ),
  CONSTRAINT "MarketplaceBooking_dual_control_unresponsive_completion_chk" CHECK (
    "adminCompletionReviewedByUserId" IS NULL
    OR "grossTotalAmountPaise" < 500000
    OR (
      "adminCompletionSecondApproverUserId" IS NOT NULL
      AND "adminCompletionSecondApproverUserId" <> "adminCompletionReviewedByUserId"
    )
  )
);

-- PostgreSQL GiST exclusion constraint: Individual Practitioners (Cap = 1) can NEVER have overlapping active bookings
ALTER TABLE "MarketplaceBooking"
  ADD CONSTRAINT "MarketplaceBooking_individual_partner_no_time_overlap_excl"
  EXCLUDE USING gist (
    "partnerProfileId" WITH =,
    tstzrange("startDateTime", "endDateTime", '[)') WITH &&
  )
  WHERE (
    "partnerCategorySnapshot" NOT IN ('LABORATORY', 'PHARMACY', 'HOSPITAL_PARTNER')
    AND "bookingStatus" IN (
      'PENDING_PAYMENT',
      'PAYMENT_SUBMITTED_AWAITING_VERIFICATION',
      'CONFIRMED',
      'PARTNER_ACCEPTED',
      'IN_PROGRESS',
      'SERVICE_COMPLETED_PENDING_PATIENT_CONFIRMATION',
      'UNRESPONSIVE_ESCALATED_ADMIN_REVIEW',
      'COMPLETED',
      'DISPUTED'
    )
  );

CREATE INDEX "MarketplaceBooking_patient_status_created_idx"
  ON "MarketplaceBooking"("patientId", "bookingStatus", "createdAt");
CREATE INDEX "MarketplaceBooking_partner_status_start_idx"
  ON "MarketplaceBooking"("partnerProfileId", "bookingStatus", "startDateTime");
CREATE INDEX "MarketplaceBooking_settlement_dispute_idx"
  ON "MarketplaceBooking"("settlementStatus", "disputeWindowEndsAt");
CREATE INDEX "MarketplaceBooking_status_expires_idx"
  ON "MarketplaceBooking"("bookingStatus", "paymentExpiresAt");

-- 3.8 BookingRescheduleReceipt
CREATE TABLE "BookingRescheduleReceipt" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "bookingId" UUID NOT NULL,
  "rescheduleIdempotencyKey" VARCHAR(128) NOT NULL,
  "oldAvailabilitySlotId" UUID NOT NULL,
  "newAvailabilitySlotId" UUID NOT NULL,
  "oldStartDateTime" TIMESTAMPTZ NOT NULL,
  "oldEndDateTime" TIMESTAMPTZ NOT NULL,
  "newStartDateTime" TIMESTAMPTZ NOT NULL,
  "newEndDateTime" TIMESTAMPTZ NOT NULL,
  "rescheduledByUserId" TEXT NOT NULL,
  "reason" VARCHAR(400) NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "BookingRescheduleReceipt_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BookingRescheduleReceipt_rescheduleIdempotencyKey_key" UNIQUE ("rescheduleIdempotencyKey"),
  CONSTRAINT "BookingRescheduleReceipt_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "MarketplaceBooking"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "BookingRescheduleReceipt_oldAvailabilitySlotId_fkey" FOREIGN KEY ("oldAvailabilitySlotId") REFERENCES "PartnerAvailabilitySlot"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "BookingRescheduleReceipt_newAvailabilitySlotId_fkey" FOREIGN KEY ("newAvailabilitySlotId") REFERENCES "PartnerAvailabilitySlot"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "BookingRescheduleReceipt_rescheduledByUserId_fkey" FOREIGN KEY ("rescheduledByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "BookingRescheduleReceipt_distinct_slots_chk" CHECK ("oldAvailabilitySlotId" <> "newAvailabilitySlotId")
);

CREATE INDEX "BookingRescheduleReceipt_booking_created_idx"
  ON "BookingRescheduleReceipt"("bookingId", "createdAt");

-- 3.9 PaymentLedgerEntry
CREATE TABLE "PaymentLedgerEntry" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "bookingId" UUID NOT NULL,
  "idempotencyKey" VARCHAR(128) NOT NULL,
  "entryType" "PaymentLedgerEntryType" NOT NULL,
  "amountPaise" INTEGER NOT NULL,
  "channelType" "PaymentChannelType" NOT NULL,
  "externalReferenceUtr" VARCHAR(64) NOT NULL,
  "gatewayEventId" VARCHAR(128),
  "gatewaySignatureVerified" BOOLEAN NOT NULL DEFAULT false,
  "verificationStatus" "PaymentVerificationStatus" NOT NULL DEFAULT 'PENDING',
  "submittedByUserId" TEXT,
  "verifiedByAdminUserId" TEXT,
  "verifiedAt" TIMESTAMPTZ,
  "rejectionReason" VARCHAR(400),
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "PaymentLedgerEntry_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PaymentLedgerEntry_idempotencyKey_key" UNIQUE ("idempotencyKey"),
  CONSTRAINT "PaymentLedgerEntry_externalReferenceUtr_key" UNIQUE ("externalReferenceUtr"),
  CONSTRAINT "PaymentLedgerEntry_gatewayEventId_key" UNIQUE ("gatewayEventId"),
  CONSTRAINT "PaymentLedgerEntry_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "MarketplaceBooking"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PaymentLedgerEntry_submittedByUserId_fkey" FOREIGN KEY ("submittedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PaymentLedgerEntry_verifiedByAdminUserId_fkey" FOREIGN KEY ("verifiedByAdminUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PaymentLedgerEntry_amount_positive_chk" CHECK ("amountPaise" > 0)
);

CREATE INDEX "PaymentLedgerEntry_booking_type_status_idx"
  ON "PaymentLedgerEntry"("bookingId", "entryType", "verificationStatus");

-- Partial unique index: at most ONE verified COLLECTION_CREDIT entry per booking
CREATE UNIQUE INDEX "PaymentLedgerEntry_one_verified_collection_per_booking_key"
  ON "PaymentLedgerEntry"("bookingId")
  WHERE "entryType" = 'COLLECTION_CREDIT' AND "verificationStatus" = 'VERIFIED';

-- 3.10 PaymentWebhookEventReceipt
CREATE TABLE "PaymentWebhookEventReceipt" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "providerCode" VARCHAR(40) NOT NULL,
  "providerEventId" VARCHAR(128) NOT NULL,
  "providerMerchantId" VARCHAR(80) NOT NULL,
  "eventType" VARCHAR(60) NOT NULL,
  "bookingId" UUID NOT NULL,
  "paymentLedgerEntryId" UUID,
  "payloadSha256" VARCHAR(64) NOT NULL,
  "signatureHeaderTimestamp" BIGINT NOT NULL,
  "signatureVerified" BOOLEAN NOT NULL DEFAULT true,
  "processingStatus" VARCHAR(40) NOT NULL,
  "receivedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "processedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "PaymentWebhookEventReceipt_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PaymentWebhookEventReceipt_paymentLedgerEntryId_key" UNIQUE ("paymentLedgerEntryId"),
  CONSTRAINT "PaymentWebhookEventReceipt_provider_event_key" UNIQUE ("providerCode", "providerEventId"),
  CONSTRAINT "PaymentWebhookEventReceipt_provider_payload_key" UNIQUE ("providerCode", "payloadSha256"),
  CONSTRAINT "PaymentWebhookEventReceipt_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "MarketplaceBooking"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PaymentWebhookEventReceipt_paymentLedgerEntryId_fkey" FOREIGN KEY ("paymentLedgerEntryId") REFERENCES "PaymentLedgerEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PaymentWebhookEventReceipt_signature_verified_chk" CHECK ("signatureVerified" = true)
);

CREATE INDEX "PaymentWebhookEventReceipt_booking_received_idx"
  ON "PaymentWebhookEventReceipt"("bookingId", "receivedAt");

-- 3.11 PlatformRefundReserveAccount
CREATE TABLE "PlatformRefundReserveAccount" (
  "id" VARCHAR(40) NOT NULL DEFAULT 'DEFAULT_RESERVE',
  "availableReservePaise" INTEGER NOT NULL DEFAULT 0,
  "lockedPendingRefundPaise" INTEGER NOT NULL DEFAULT 0,
  "totalDisbursedRefundPaise" INTEGER NOT NULL DEFAULT 0,
  "totalRecoveredFromPartnersPaise" INTEGER NOT NULL DEFAULT 0,
  "updatedByAdminUserId" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "PlatformRefundReserveAccount_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PlatformRefundReserveAccount_updatedByAdminUserId_fkey" FOREIGN KEY ("updatedByAdminUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PlatformRefundReserveAccount_singleton_id_chk" CHECK ("id" = 'DEFAULT_RESERVE'),
  CONSTRAINT "PlatformRefundReserveAccount_non_negative_balances_chk" CHECK (
    "availableReservePaise" >= 0
    AND "lockedPendingRefundPaise" >= 0
    AND "totalDisbursedRefundPaise" >= 0
    AND "totalRecoveredFromPartnersPaise" >= 0
  )
);

-- 3.12 RefundRequest
CREATE TABLE "RefundRequest" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "bookingId" UUID NOT NULL,
  "idempotencyKey" VARCHAR(128) NOT NULL,
  "requestedByUserId" TEXT NOT NULL,
  "approvedByAdminUserId" TEXT,
  "allocationMode" "RefundAllocationMode" NOT NULL DEFAULT 'PROPORTIONAL',
  "requestedAmountPaise" INTEGER NOT NULL,
  "approvedAmountPaise" INTEGER NOT NULL DEFAULT 0,
  "serviceGrossRefundedPaise" INTEGER NOT NULL DEFAULT 0,
  "homeVisitGrossRefundedPaise" INTEGER NOT NULL DEFAULT 0,
  "commissionReversedPaise" INTEGER NOT NULL DEFAULT 0,
  "partnerPayableReducedPaise" INTEGER NOT NULL DEFAULT 0,
  "reserveLockedPaise" INTEGER NOT NULL DEFAULT 0,
  "reserveLocked" BOOLEAN NOT NULL DEFAULT false,
  "reason" VARCHAR(500) NOT NULL,
  "refundStatus" "MarketplaceRefundStatus" NOT NULL DEFAULT 'REFUND_REQUESTED',
  "disbursementReferenceUtr" VARCHAR(64),
  "paymentLedgerEntryId" UUID,
  "reconciledByAdminUserId" TEXT,
  "reconciledAt" TIMESTAMPTZ,
  "reconciliationReason" VARCHAR(500),
  "processedAt" TIMESTAMPTZ,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "RefundRequest_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RefundRequest_idempotencyKey_key" UNIQUE ("idempotencyKey"),
  CONSTRAINT "RefundRequest_disbursementReferenceUtr_key" UNIQUE ("disbursementReferenceUtr"),
  CONSTRAINT "RefundRequest_paymentLedgerEntryId_key" UNIQUE ("paymentLedgerEntryId"),
  CONSTRAINT "RefundRequest_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "MarketplaceBooking"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "RefundRequest_requestedByUserId_fkey" FOREIGN KEY ("requestedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "RefundRequest_approvedByAdminUserId_fkey" FOREIGN KEY ("approvedByAdminUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "RefundRequest_paymentLedgerEntryId_fkey" FOREIGN KEY ("paymentLedgerEntryId") REFERENCES "PaymentLedgerEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "RefundRequest_reconciledByAdminUserId_fkey" FOREIGN KEY ("reconciledByAdminUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "RefundRequest_split_conservation_chk" CHECK (
    "requestedAmountPaise" > 0
    AND "approvedAmountPaise" >= 0
    AND "serviceGrossRefundedPaise" >= 0
    AND "homeVisitGrossRefundedPaise" >= 0
    AND "commissionReversedPaise" >= 0
    AND "partnerPayableReducedPaise" >= 0
    AND "reserveLockedPaise" >= 0
    AND ("serviceGrossRefundedPaise" + "homeVisitGrossRefundedPaise" = "approvedAmountPaise")
    AND ("commissionReversedPaise" + "partnerPayableReducedPaise" = "approvedAmountPaise")
  )
);

CREATE INDEX "RefundRequest_booking_status_idx"
  ON "RefundRequest"("bookingId", "refundStatus");

-- Partial unique index: at most ONE active pending or reserve-locked RefundRequest per booking
CREATE UNIQUE INDEX "RefundRequest_one_active_pending_per_booking_key"
  ON "RefundRequest"("bookingId")
  WHERE "refundStatus" IN (
    'REFUND_REQUESTED',
    'REFUND_PROCESSING',
    'REFUND_GATEWAY_RECONCILIATION_REQUIRED'
  ) OR "reserveLocked" = true;

-- 3.13 PartnerPayoutRequest
CREATE TABLE "PartnerPayoutRequest" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "idempotencyKey" VARCHAR(128) NOT NULL,
  "partnerProfileId" UUID NOT NULL,
  "payoutAccountId" UUID NOT NULL,
  "grossEligiblePayablePaise" INTEGER NOT NULL,
  "recoveryDeductedPaise" INTEGER NOT NULL DEFAULT 0,
  "totalNetPayablePaise" INTEGER NOT NULL,
  "payoutStatus" "PayoutRequestStatus" NOT NULL DEFAULT 'REQUESTED',
  "requestedByUserId" TEXT NOT NULL,
  "processedByAdminUserId" TEXT,
  "bankReferenceUtr" VARCHAR(64),
  "failureReason" VARCHAR(400),
  "supersededAt" TIMESTAMPTZ,
  "supersededReason" VARCHAR(500),
  "settledAt" TIMESTAMPTZ,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "PartnerPayoutRequest_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PartnerPayoutRequest_idempotencyKey_key" UNIQUE ("idempotencyKey"),
  CONSTRAINT "PartnerPayoutRequest_bankReferenceUtr_key" UNIQUE ("bankReferenceUtr"),
  CONSTRAINT "PartnerPayoutRequest_partnerProfileId_fkey" FOREIGN KEY ("partnerProfileId") REFERENCES "PartnerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PartnerPayoutRequest_payoutAccountId_fkey" FOREIGN KEY ("payoutAccountId") REFERENCES "PartnerPayoutAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PartnerPayoutRequest_requestedByUserId_fkey" FOREIGN KEY ("requestedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PartnerPayoutRequest_processedByAdminUserId_fkey" FOREIGN KEY ("processedByAdminUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PartnerPayoutRequest_net_conservation_chk" CHECK (
    "grossEligiblePayablePaise" > 0
    AND "recoveryDeductedPaise" >= 0
    AND "recoveryDeductedPaise" <= "grossEligiblePayablePaise"
    AND "totalNetPayablePaise" >= 0
    AND ("grossEligiblePayablePaise" - "recoveryDeductedPaise" = "totalNetPayablePaise")
  )
);

CREATE INDEX "PartnerPayoutRequest_partner_status_created_idx"
  ON "PartnerPayoutRequest"("partnerProfileId", "payoutStatus", "createdAt");

-- 3.14 PartnerSettlementLedger
CREATE TABLE "PartnerSettlementLedger" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "bookingId" UUID NOT NULL,
  "partnerProfileId" UUID NOT NULL,
  "grossBookingAmountPaise" INTEGER NOT NULL,
  "platformCommissionPaise" INTEGER NOT NULL,
  "initialPartnerPayablePaise" INTEGER NOT NULL,
  "refundDeductionPaise" INTEGER NOT NULL DEFAULT 0,
  "finalPartnerPayablePaise" INTEGER NOT NULL,
  "settlementStatus" "MarketplaceSettlementStatus" NOT NULL DEFAULT 'HELD_DISPUTE_WINDOW',
  "eligibleForPayoutAt" TIMESTAMPTZ NOT NULL,
  "payoutRequestId" UUID,
  "settledAt" TIMESTAMPTZ,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "PartnerSettlementLedger_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PartnerSettlementLedger_bookingId_key" UNIQUE ("bookingId"),
  CONSTRAINT "PartnerSettlementLedger_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "MarketplaceBooking"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PartnerSettlementLedger_partnerProfileId_fkey" FOREIGN KEY ("partnerProfileId") REFERENCES "PartnerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PartnerSettlementLedger_payoutRequestId_fkey" FOREIGN KEY ("payoutRequestId") REFERENCES "PartnerPayoutRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PartnerSettlementLedger_payable_conservation_chk" CHECK (
    "grossBookingAmountPaise" > 0
    AND "platformCommissionPaise" >= 0
    AND "initialPartnerPayablePaise" >= 0
    AND ("platformCommissionPaise" + "initialPartnerPayablePaise" = "grossBookingAmountPaise")
    AND "refundDeductionPaise" >= 0
    AND "refundDeductionPaise" <= "initialPartnerPayablePaise"
    AND "finalPartnerPayablePaise" >= 0
    AND ("initialPartnerPayablePaise" - "refundDeductionPaise" = "finalPartnerPayablePaise")
  ),
  CONSTRAINT "PartnerSettlementLedger_settled_immutability_chk" CHECK (
    "settlementStatus" <> 'SETTLED_PAID'
    OR ("payoutRequestId" IS NOT NULL AND "settledAt" IS NOT NULL)
  )
);

CREATE INDEX "PartnerSettlementLedger_partner_status_eligible_idx"
  ON "PartnerSettlementLedger"("partnerProfileId", "settlementStatus", "eligibleForPayoutAt");
CREATE INDEX "PartnerSettlementLedger_payoutRequestId_idx"
  ON "PartnerSettlementLedger"("payoutRequestId");

-- 3.15 PartnerRecoveryLedger
CREATE TABLE "PartnerRecoveryLedger" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "partnerProfileId" UUID NOT NULL,
  "bookingId" UUID NOT NULL,
  "refundRequestId" UUID NOT NULL,
  "originalPayoutRequestId" UUID NOT NULL,
  "totalRecoveryAmountPaise" INTEGER NOT NULL,
  "recoveredAmountPaise" INTEGER NOT NULL DEFAULT 0,
  "remainingAmountPaise" INTEGER NOT NULL,
  "recoveryStatus" "PartnerRecoveryStatus" NOT NULL DEFAULT 'PENDING_DEDUCTION',
  "partnerDisputeReason" VARCHAR(500),
  "disputedAt" TIMESTAMPTZ,
  "disputeReviewedByAdminUserId" TEXT,
  "disputeResolutionNotes" VARCHAR(500),
  "disputeResolvedAt" TIMESTAMPTZ,
  "waivedByAdminUserId" TEXT,
  "waiverSecondApproverUserId" TEXT,
  "waiverReason" VARCHAR(500),
  "waivedAt" TIMESTAMPTZ,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "PartnerRecoveryLedger_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PartnerRecoveryLedger_refundRequestId_key" UNIQUE ("refundRequestId"),
  CONSTRAINT "PartnerRecoveryLedger_partnerProfileId_fkey" FOREIGN KEY ("partnerProfileId") REFERENCES "PartnerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PartnerRecoveryLedger_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "MarketplaceBooking"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PartnerRecoveryLedger_refundRequestId_fkey" FOREIGN KEY ("refundRequestId") REFERENCES "RefundRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PartnerRecoveryLedger_originalPayoutRequestId_fkey" FOREIGN KEY ("originalPayoutRequestId") REFERENCES "PartnerPayoutRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PartnerRecoveryLedger_disputeReviewedByAdminUserId_fkey" FOREIGN KEY ("disputeReviewedByAdminUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PartnerRecoveryLedger_waivedByAdminUserId_fkey" FOREIGN KEY ("waivedByAdminUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PartnerRecoveryLedger_waiverSecondApproverUserId_fkey" FOREIGN KEY ("waiverSecondApproverUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PartnerRecoveryLedger_balance_conservation_chk" CHECK (
    "totalRecoveryAmountPaise" > 0
    AND "recoveredAmountPaise" >= 0
    AND "remainingAmountPaise" >= 0
    AND ("recoveredAmountPaise" + "remainingAmountPaise" = "totalRecoveryAmountPaise")
  ),
  CONSTRAINT "PartnerRecoveryLedger_dual_control_waiver_chk" CHECK (
    "recoveryStatus" <> 'WAIVED_BY_ADMIN'
    OR "totalRecoveryAmountPaise" < 500000
    OR (
      "waivedByAdminUserId" IS NOT NULL
      AND "waiverSecondApproverUserId" IS NOT NULL
      AND "waivedByAdminUserId" <> "waiverSecondApproverUserId"
    )
  )
);

CREATE INDEX "PartnerRecoveryLedger_partner_status_created_idx"
  ON "PartnerRecoveryLedger"("partnerProfileId", "recoveryStatus", "createdAt");

-- 3.16 PartnerRecoveryDeduction
CREATE TABLE "PartnerRecoveryDeduction" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "recoveryLedgerId" UUID NOT NULL,
  "payoutRequestId" UUID,
  "deductionMethod" "RecoveryDeductionMethod" NOT NULL DEFAULT 'PAYOUT_OFFSET',
  "deductedAmountPaise" INTEGER NOT NULL,
  "directRepaymentUtr" VARCHAR(64),
  "recordedByAdminUserId" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "PartnerRecoveryDeduction_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PartnerRecoveryDeduction_directRepaymentUtr_key" UNIQUE ("directRepaymentUtr"),
  CONSTRAINT "PartnerRecoveryDeduction_recovery_payout_key" UNIQUE ("recoveryLedgerId", "payoutRequestId"),
  CONSTRAINT "PartnerRecoveryDeduction_recoveryLedgerId_fkey" FOREIGN KEY ("recoveryLedgerId") REFERENCES "PartnerRecoveryLedger"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PartnerRecoveryDeduction_payoutRequestId_fkey" FOREIGN KEY ("payoutRequestId") REFERENCES "PartnerPayoutRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PartnerRecoveryDeduction_recordedByAdminUserId_fkey" FOREIGN KEY ("recordedByAdminUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PartnerRecoveryDeduction_amount_positive_chk" CHECK ("deductedAmountPaise" > 0),
  CONSTRAINT "PartnerRecoveryDeduction_method_target_chk" CHECK (
    ("deductionMethod" = 'PAYOUT_OFFSET' AND "payoutRequestId" IS NOT NULL)
    OR ("deductionMethod" = 'DIRECT_BANK_REPAYMENT' AND "directRepaymentUtr" IS NOT NULL AND "recordedByAdminUserId" IS NOT NULL)
    OR ("deductionMethod" = 'ADMIN_WAIVER' AND "recordedByAdminUserId" IS NOT NULL)
  )
);

CREATE INDEX "PartnerRecoveryDeduction_payoutRequestId_idx"
  ON "PartnerRecoveryDeduction"("payoutRequestId");

-- 3.17 PlatformRefundReserveLedger
CREATE TABLE "PlatformRefundReserveLedger" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "reserveAccountId" VARCHAR(40) NOT NULL DEFAULT 'DEFAULT_RESERVE',
  "entryType" "ReserveLedgerEntryType" NOT NULL,
  "amountPaise" INTEGER NOT NULL,
  "balanceAfterAvailablePaise" INTEGER NOT NULL,
  "balanceAfterLockedPaise" INTEGER NOT NULL,
  "referenceRefundRequestId" UUID,
  "referenceRecoveryDeductionId" UUID,
  "bankTreasuryReferenceUtr" VARCHAR(64),
  "initiatedByAdminUserId" TEXT NOT NULL,
  "approvedBySecondAdminUserId" TEXT,
  "reason" VARCHAR(500) NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "PlatformRefundReserveLedger_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PlatformRefundReserveLedger_referenceRecoveryDeductionId_key" UNIQUE ("referenceRecoveryDeductionId"),
  CONSTRAINT "PlatformRefundReserveLedger_bankTreasuryReferenceUtr_key" UNIQUE ("bankTreasuryReferenceUtr"),
  CONSTRAINT "PlatformRefundReserveLedger_reserveAccountId_fkey" FOREIGN KEY ("reserveAccountId") REFERENCES "PlatformRefundReserveAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PlatformRefundReserveLedger_referenceRefundRequestId_fkey" FOREIGN KEY ("referenceRefundRequestId") REFERENCES "RefundRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PlatformRefundReserveLedger_referenceRecoveryDeductionId_fkey" FOREIGN KEY ("referenceRecoveryDeductionId") REFERENCES "PartnerRecoveryDeduction"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PlatformRefundReserveLedger_initiatedByAdminUserId_fkey" FOREIGN KEY ("initiatedByAdminUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PlatformRefundReserveLedger_approvedBySecondAdminUserId_fkey" FOREIGN KEY ("approvedBySecondAdminUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PlatformRefundReserveLedger_balances_chk" CHECK (
    "amountPaise" > 0
    AND "balanceAfterAvailablePaise" >= 0
    AND "balanceAfterLockedPaise" >= 0
  ),
  CONSTRAINT "PlatformRefundReserveLedger_dual_control_topup_chk" CHECK (
    "entryType" <> 'TOP_UP_CREDIT'
    OR "amountPaise" < 10000000
    OR (
      "approvedBySecondAdminUserId" IS NOT NULL
      AND "approvedBySecondAdminUserId" <> "initiatedByAdminUserId"
    )
  )
);

CREATE INDEX "PlatformRefundReserveLedger_account_type_created_idx"
  ON "PlatformRefundReserveLedger"("reserveAccountId", "entryType", "createdAt");

-- 3.18 ServiceDisputeTicket
CREATE TABLE "ServiceDisputeTicket" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "bookingId" UUID NOT NULL,
  "raisedByUserId" TEXT NOT NULL,
  "category" VARCHAR(80) NOT NULL,
  "descriptionEncrypted" TEXT NOT NULL,
  "status" "DisputeTicketStatus" NOT NULL DEFAULT 'OPEN',
  "resolvedByAdminUserId" TEXT,
  "resolutionNotes" VARCHAR(800),
  "resolvedAt" TIMESTAMPTZ,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "ServiceDisputeTicket_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ServiceDisputeTicket_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "MarketplaceBooking"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ServiceDisputeTicket_raisedByUserId_fkey" FOREIGN KEY ("raisedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ServiceDisputeTicket_resolvedByAdminUserId_fkey" FOREIGN KEY ("resolvedByAdminUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "ServiceDisputeTicket_booking_status_idx"
  ON "ServiceDisputeTicket"("bookingId", "status");
