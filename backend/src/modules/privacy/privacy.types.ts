import { ConsentPurpose } from '@prisma/client';

export type AccountLifecycleRequestType = 'TEMPORARY_DEACTIVATION' | 'PERMANENT_DELETION';

export type AccountLifecycleRequestStatus =
  | 'SUBMITTED_PENDING_REVIEW'
  | 'HOLD_ACTIVE_BOOKINGS_OR_DISPUTES'
  | 'APPROVED_DEACTIVATED'
  | 'APPROVED_ANONYMIZED_WITH_RETENTION'
  | 'REJECTED'
  | 'CANCELLED_BY_PATIENT';

export type DataRightsRequestType =
  | 'DATA_PORTABILITY_COPY'
  | 'DATA_CORRECTION'
  | 'DATA_ERASURE';

export type DataRightsRequestStatus =
  | 'SUBMITTED'
  | 'COMPLETED'
  | 'PARTIALLY_COMPLETED_WITH_RETENTION'
  | 'UNDER_REVIEW'
  | 'REJECTED';

export type PrivacyGrievanceCategory =
  | 'CONSENT_AND_DATA_SHARING'
  | 'ACCOUNT_DELETION_OR_RETENTION'
  | 'INACCURATE_PERSONAL_OR_CLINICAL_DATA'
  | 'UNAUTHORIZED_ACCESS_CONCERN'
  | 'BILLING_OR_PAYMENT_PRIVACY'
  | 'OTHER_PRIVACY_GRIEVANCE';

export type PrivacyGrievanceStatus = 'OPEN' | 'IN_REVIEW' | 'RESOLVED';

export interface BilingualText {
  en: string;
  hi: string;
}

export interface PrivacyPolicySection {
  sectionId: string;
  title: BilingualText;
  body: BilingualText;
  requiresOwnerConfirmation?: boolean;
}

export interface LegalDocumentsPayload {
  privacyPolicy: {
    version: string;
    lastUpdatedDate: string;
    ownerConfirmationNotice: BilingualText;
    placeholdersRequiringOwnerConfirmation: string[];
    sections: PrivacyPolicySection[];
  };
  termsAndConditions: {
    version: string;
    lastUpdatedDate: string;
    nonEmergencyMedicalDisclaimer: BilingualText;
    sections: PrivacyPolicySection[];
  };
}

export interface ConsentPurposeDefinition {
  purpose: ConsentPurpose;
  title: BilingualText;
  description: BilingualText;
  dataShared: BilingualText;
  recipients: BilingualText;
  isOptional: boolean;
  workflowImpactOnWithdrawal: BilingualText;
  currentStatus: {
    isGranted: boolean;
    consentVersion: string;
    grantedAt: string | null;
    revokedAt: string | null;
    updatedAt: string | null;
  };
}

export interface ConsentHistoryEntry {
  eventId: string;
  purpose: ConsentPurpose | string;
  action: 'GRANTED' | 'REVOKED';
  isGranted: boolean;
  consentVersion: string;
  timestamp: string;
}

export interface AccountRetentionSummary {
  activeHomeCareBookingsCount: number;
  activeMarketplaceBookingsCount: number;
  openDisputesCount: number;
  pendingRefundsCount: number;
  completedClinicalVisitsRetainedCount: number;
  financialLedgerEntriesRetainedCount: number;
  hasActiveBlockers: boolean;
  activeBlockerReasons: string[];
  legalRetentionExceptions: string[];
}

export interface AccountLifecycleRequestRecord {
  requestId: string;
  referenceId: string;
  patientUserId: string;
  patientId: string | null;
  requestType: AccountLifecycleRequestType;
  status: AccountLifecycleRequestStatus;
  reason: string;
  confirmedConsequences: boolean;
  retentionSummary: AccountRetentionSummary;
  adminReviewNotes: string | null;
  reviewedByAdminId: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DataRightsRequestRecord {
  requestId: string;
  referenceId: string;
  patientUserId: string;
  requestType: DataRightsRequestType;
  status: DataRightsRequestStatus;
  targetFields: string[];
  details: string;
  resolutionNotes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PrivacyGrievanceRecord {
  grievanceId: string;
  referenceId: string;
  patientUserId: string;
  category: PrivacyGrievanceCategory;
  subject: string;
  description: string;
  preferredContactMobile: string | null;
  status: PrivacyGrievanceStatus;
  resolutionNotes: string | null;
  createdAt: string;
  updatedAt: string;
  /** Monotonic audit-history revision; optional for backwards-compatible parsing of older records. */
  revision?: number;
}
