import {
  MarketplaceBookingStatus,
  PartnerCategory,
  RefundAllocationMode,
} from '@prisma/client';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { UserRole } from '../../common/types/roles.enum.js';

/**
 * Global Lock Ordering Hierarchy (L1 -> L18)
 * Prevents deadlocks across all multi-row SERIALIZABLE / FOR UPDATE transactions.
 * Same-table multi-row acquisitions at the same level MUST be acquired in ascending UUID order.
 */
export enum LockLevel {
  L1_USER = 1,
  L2_PATIENT = 2,
  L3_PATIENT_CONSENT = 3,
  L4_PARTNER_PROFILE = 4,
  L5_PARTNER_PAYOUT_ACCOUNT = 5,
  L6_PARTNER_SERVICE_CATALOG = 6,
  L7_PARTNER_SERVICE_PRICE_HISTORY = 7,
  L8_PLATFORM_COMMISSION_CONFIG = 8,
  L9_PARTNER_AVAILABILITY_SLOT = 9,
  L10_MARKETPLACE_BOOKING = 10,
  L11_BOOKING_RESCHEDULE_RECEIPT = 11,
  L12_PAYMENT_LEDGER_ENTRY = 12,
  L13_PAYMENT_WEBHOOK_EVENT = 13,
  L13_PAYMENT_WEBHOOK_EVENT_RECEIPT = 13,
  L14_PLATFORM_REFUND_RESERVE_ACCOUNT = 14,
  L15_PLATFORM_REFUND_RESERVE_LEDGER = 15,
  L16_REFUND_REQUEST = 16,
  L17_PARTNER_SETTLEMENT_LEDGER = 17,
  L18_PARTNER_PAYOUT_AND_RECOVERY = 18,
}

export interface LockAcquisitionStep {
  level: LockLevel;
  entity: string;
  id: string;
}

/**
 * Runtime verifier that enforces the L1 -> L18 lock hierarchy and ascending UUID order
 * within the same lock level.
 */
export class LockOrderTracker {
  private readonly steps: LockAcquisitionStep[] = [];

  acquire(level: LockLevel, entity: string, id: string): void {
    const prev = this.steps[this.steps.length - 1];
    if (prev) {
      if (level < prev.level) {
        throw new AppError(
          `Lock order violation: cannot acquire L${level} (${entity}:${id}) after L${prev.level} (${prev.entity}:${prev.id})`,
          500,
          ErrorCodes.INTERNAL_ERROR
        );
      }
      if (level === prev.level && prev.entity === entity && id < prev.id) {
        throw new AppError(
          `Same-level UUID lock order violation on ${entity}: must lock in ascending UUID order (${prev.id} vs ${id})`,
          500,
          ErrorCodes.INTERNAL_ERROR
        );
      }
    }
    this.steps.push({ level, entity, id });
  }

  getTrace(): LockAcquisitionStep[] {
    return [...this.steps];
  }
}

export const PARTNER_USER_ROLES = new Set<UserRole>([
  UserRole.DOCTOR,
  UserRole.LAB,
  UserRole.STAFF_NURSE,
  UserRole.CRITICAL_CARE_NURSE,
  UserRole.ICU_NURSE,
  UserRole.GDA,
  UserRole.PHYSIOTHERAPIST,
  UserRole.PHLEBOTOMIST,
  UserRole.PHARMACY,
  UserRole.DELIVERY,
  UserRole.HOSPITAL,
]);

export const USER_ROLE_TO_PARTNER_CATEGORY: Record<string, PartnerCategory> = {
  [UserRole.DOCTOR]: PartnerCategory.DOCTOR,
  [UserRole.LAB]: PartnerCategory.LABORATORY,
  [UserRole.STAFF_NURSE]: PartnerCategory.STAFF_NURSE,
  [UserRole.CRITICAL_CARE_NURSE]: PartnerCategory.CRITICAL_CARE_NURSE,
  [UserRole.ICU_NURSE]: PartnerCategory.ICU_NURSE,
  [UserRole.GDA]: PartnerCategory.GDA_CAREGIVER,
  [UserRole.PHYSIOTHERAPIST]: PartnerCategory.PHYSIOTHERAPIST,
  [UserRole.PHLEBOTOMIST]: PartnerCategory.PHLEBOTOMIST,
  [UserRole.PHARMACY]: PartnerCategory.PHARMACY,
  [UserRole.DELIVERY]: PartnerCategory.DELIVERY_PARTNER,
  [UserRole.HOSPITAL]: PartnerCategory.HOSPITAL_PARTNER,
};

/**
 * Individual Practitioners (Cap = 1, non-overlapping time windows enforced).
 */
export const INDIVIDUAL_PRACTITIONER_CATEGORIES = new Set<PartnerCategory>([
  PartnerCategory.DOCTOR,
  PartnerCategory.STAFF_NURSE,
  PartnerCategory.CRITICAL_CARE_NURSE,
  PartnerCategory.ICU_NURSE,
  PartnerCategory.GDA_CAREGIVER,
  PartnerCategory.PHYSIOTHERAPIST,
  PartnerCategory.PHLEBOTOMIST,
  PartnerCategory.DELIVERY_PARTNER,
]);

/**
 * Facility Partners (Multi-capacity up to 50 concurrent bookings per slot, Sweep-Line peak concurrency <= maxConcurrentCapacity).
 */
export const FACILITY_PARTNER_CATEGORIES = new Set<PartnerCategory>([
  PartnerCategory.LABORATORY,
  PartnerCategory.PHARMACY,
  PartnerCategory.HOSPITAL_PARTNER,
]);

/**
 * Booking statuses that actively consume slot/time capacity.
 */
export const ACTIVE_CAPACITY_BOOKING_STATUSES = new Set<MarketplaceBookingStatus>([
  MarketplaceBookingStatus.PENDING_PAYMENT,
  MarketplaceBookingStatus.PAYMENT_SUBMITTED_AWAITING_VERIFICATION,
  MarketplaceBookingStatus.CONFIRMED,
  MarketplaceBookingStatus.PARTNER_ACCEPTED,
  MarketplaceBookingStatus.IN_PROGRESS,
  MarketplaceBookingStatus.SERVICE_COMPLETED_PENDING_PATIENT_CONFIRMATION,
  MarketplaceBookingStatus.UNRESPONSIVE_ESCALATED_ADMIN_REVIEW,
  MarketplaceBookingStatus.COMPLETED,
  MarketplaceBookingStatus.DISPUTED,
]);

/**
 * Terminal cancellation/expiry statuses that release slot capacity (`bookedCount` decremented by 1).
 */
export const SLOT_RELEASE_TERMINAL_STATUSES = new Set<MarketplaceBookingStatus>([
  MarketplaceBookingStatus.EXPIRED_UNPAID,
  MarketplaceBookingStatus.PARTNER_REJECTED,
  MarketplaceBookingStatus.CANCELLED_BY_PATIENT,
  MarketplaceBookingStatus.CANCELLED_BY_PARTNER,
  MarketplaceBookingStatus.CANCELLED_BY_ADMIN,
]);

export interface CommissionBreakdown {
  appliedCommissionConfigId: string;
  scopeType?: string;
  appliedCommissionBps: number;
  appliedHomeVisitCommissionBps: number;
  quotedBasePricePaise: number;
  quotedHomeVisitFeePaise: number;
  grossTotalAmountPaise: number;
  platformServiceCommissionPaise: number;
  platformHomeVisitCommissionPaise: number;
  platformCommissionPaise: number;
  partnerServiceSharePaise: number;
  partnerHomeVisitSharePaise: number;
  partnerNetPayablePaise: number;
}

export interface RefundSplitComputation {
  allocationMode: RefundAllocationMode;
  approvedAmountPaise: number;
  serviceGrossRefundedPaise: number;
  homeVisitGrossRefundedPaise: number;
  serviceCommissionReversedPaise?: number;
  homeVisitCommissionReversedPaise?: number;
  commissionReversedPaise: number;
  partnerPayableReducedPaise: number;
  newTotalRefundedGrossPaise: number;
  newTotalRefundedServiceGrossPaise: number;
  newTotalRefundedHomeVisitGrossPaise: number;
  newTotalRefundedCommissionPaise: number;
  newTotalRefundedPartnerPaise: number;
  isFullRefund: boolean;
}
