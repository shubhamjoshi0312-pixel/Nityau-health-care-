import { PrismaClient } from '@prisma/client';
import type {
  AuditAction,
  BloodGroup,
  CareTaskStatus,
  ConsentPurpose,
  Gender,
  HomeCareAssignmentStatus,
  HomeCareBookingStatus,
  HomeCareGenderPreference,
  HomeCareServiceType,
  HomeCareShiftType,
  ShiftAttendanceStatus,
  StaffAvailabilityStatus,
} from '@prisma/client';
import {
  env,
  isStagingOrProductionEnv,
  isValidPostgresDatabaseUrl,
} from '../config/env.js';

export interface UserEntity {
  id: string;
  mobile: string;
  passwordHash: string;
  passwordSalt: string;
  role: string;
  fullName: string | null;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
export const UserEntity = {};

export interface RevokedTokenEntity {
  id: string;
  jti: string;
  userId: string;
  expiresAt: Date;
  revokedAt: Date;
  reason: string | null;
}
export const RevokedTokenEntity = {};

export interface PatientEntity {
  id: string;
  patientId: string;
  userId: string;
  firstName: string | null;
  middleName: string | null;
  lastName: string | null;
  fullName: string;
  dateOfBirth: Date | null;
  gender: Gender | null;
  bloodGroup: BloodGroup | null;
  profilePhotoUrl: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  emergencyContactsJson: string | null;
  allergiesJson: string | null;
  importantMedicalInfoJson: string | null;
  preferredLanguage: string;
  profileCompletionPercentage: number;
  abhaLinked: boolean;
  createdAt: Date;
  updatedAt: Date;
}
export const PatientEntity = {};

export interface PatientConsentEntity {
  id: string;
  patientUserId: string;
  patientProfileId: string | null;
  purpose: ConsentPurpose;
  isGranted: boolean;
  consentVersion: string;
  grantedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
export const PatientConsentEntity = {};

export interface HomeCareBookingEntity {
  id: string;
  bookingReference: string;
  patientUserId: string;
  serviceType: HomeCareServiceType;
  shiftType: HomeCareShiftType;
  genderPreference: HomeCareGenderPreference;
  familyMemberPresentAtNight: boolean | null;
  familyPresenceConfirmedAt: Date | null;
  serviceDate: string;
  startDateTime: Date;
  endDateTime: Date;
  addressLine: string;
  landmark: string | null;
  city: string;
  state: string;
  pincode: string;
  patientNotes: string | null;
  careRequirements: string | null;
  status: HomeCareBookingStatus;
  cancellationReason: string | null;
  cancelledAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
export interface NursingStaffProfileEntity {
  id: string;
  userId: string;
  gender: Gender;
  qualification: string;
  qualificationOther: string | null;
  registrationAuthority: string;
  registrationNumberHash: string;
  registrationNumberMasked: string;
  registrationExpiryDate: Date | null;
  governmentIdStatus: string;
  governmentIdReference: string | null;
  policeVerificationStatus: string;
  policeVerificationReference: string | null;
  verificationStatus: string;
  reviewedByAdminUserId: string | null;
  reviewedAt: Date | null;
  rejectionReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}
export const NursingStaffProfileEntity = {};

export const HomeCareBookingEntity = {};

export interface StaffAvailabilityEntity {
  id: string;
  staffUserId: string;
  professionalId: string;
  serviceType: HomeCareServiceType;
  shiftType: HomeCareShiftType;
  serviceDate: string;
  startDateTime: Date;
  endDateTime: Date;
  status: StaffAvailabilityStatus;
  cancellationReason: string | null;
  cancelledAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
export const StaffAvailabilityEntity = {};

export interface HomeCareAssignmentEntity {
  id: string;
  bookingId: string;
  staffUserId: string;
  availabilityId: string;
  assignedByUserId: string | null;
  status: HomeCareAssignmentStatus;
  rejectionReason: string | null;
  acceptedAt: Date | null;
  rejectedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
export const HomeCareAssignmentEntity = {};

export interface HomeCareAttendanceEntity {
  id: string;
  assignmentId: string;
  staffUserId: string;
  status: ShiftAttendanceStatus;
  startOtpHash: string | null;
  startOtpExpiresAt: Date | null;
  endOtpHash: string | null;
  endOtpExpiresAt: Date | null;
  startedAt: Date | null;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
export const HomeCareAttendanceEntity = {};

export interface HomeCareCareTaskEntity {
  id: string;
  assignmentId: string;
  title: string;
  category: string;
  description: string | null;
  status: CareTaskStatus;
  completionNotes: string | null;
  skippedReason: string | null;
  completedByUserId: string | null;
  startedAt: Date | null;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
export const HomeCareCareTaskEntity = {};

export interface AuditLogEntity {
  id: string;
  actorId: string;
  action: AuditAction;
  resourceType: string;
  resourceId: string;
  ipAddress: string | null;
  userAgent: string | null;
  detailsJson: string | null;
  createdAt: Date;
}
export const AuditLogEntity = {};

export interface DatabaseClient {
  user: {
    findUnique(args: { where: { id?: string; mobile?: string } }): Promise<UserEntity | null>;
    findMany(args?: {
      where?: {
        role?: string;
        isActive?: boolean;
      };
      orderBy?: { createdAt?: 'asc' | 'desc' };
      take?: number;
      skip?: number;
    }): Promise<UserEntity[]>;
    count(args?: {
      where?: {
        role?: string;
        isActive?: boolean;
      };
    }): Promise<number>;
    create(args: {
      data: {
        id?: string;
        mobile: string;
        passwordHash: string;
        passwordSalt: string;
        role: string;
        fullName?: string | null;
        isActive?: boolean;
      };
    }): Promise<UserEntity>;
    update(args: {
      where: { id: string };
      data: Partial<{
        mobile: string;
        fullName: string | null;
        isActive: boolean;
        lastLoginAt: Date | null;
        passwordHash: string;
        passwordSalt: string;
      }>;
    }): Promise<UserEntity>;
  };
  revokedToken: {
    findUnique(args: { where: { jti: string } }): Promise<RevokedTokenEntity | null>;
    create(args: {
      data: {
        jti: string;
        userId: string;
        expiresAt: Date;
        reason?: string | null;
      };
    }): Promise<RevokedTokenEntity>;
    deleteMany(args?: { where?: { expiresAt?: { lt: Date } } }): Promise<{ count: number }>;
  };
  patient: {
    findUnique(args: {
      where: { userId?: string; patientId?: string; id?: string };
      include?: { user?: boolean };
    }): Promise<(PatientEntity & { user: UserEntity }) | null>;
    findMany(args?: {
      where?: {
        id?: string | { in?: string[] };
        userId?: string | { in?: string[] };
        patientId?: string | { in?: string[] };
      };
    }): Promise<PatientEntity[]>;
    create(args: {
      data: Partial<PatientEntity> & { userId: string; patientId: string; fullName: string };
      include?: { user?: boolean };
    }): Promise<PatientEntity & { user: UserEntity }>;
    update(args: {
      where: { userId: string };
      data: Record<string, any>;
      include?: { user?: boolean };
    }): Promise<PatientEntity & { user: UserEntity }>;
  };
  patientConsent: {
    findUnique(args: {
      where: { patientUserId_purpose: { patientUserId: string; purpose: ConsentPurpose } };
    }): Promise<PatientConsentEntity | null>;
    findMany(args: {
      where: { patientUserId: string; isGranted?: boolean };
      orderBy?: { updatedAt?: 'asc' | 'desc' };
    }): Promise<PatientConsentEntity[]>;
    create?(args: {
      data: {
        id?: string;
        patientUserId: string;
        patientProfileId?: string | null;
        purpose: ConsentPurpose;
        isGranted: boolean;
        consentVersion?: string;
        grantedAt?: Date | null;
        revokedAt?: Date | null;
      };
    }): Promise<PatientConsentEntity>;
    upsert(args: {
      where: { patientUserId_purpose: { patientUserId: string; purpose: ConsentPurpose } };
      create: {
        patientUserId: string;
        patientProfileId?: string | null;
        purpose: ConsentPurpose;
        isGranted: boolean;
        consentVersion?: string;
        grantedAt?: Date | null;
        revokedAt?: Date | null;
      };
      update: {
        patientProfileId?: string | null;
        isGranted: boolean;
        consentVersion?: string;
        grantedAt?: Date | null;
        revokedAt?: Date | null;
      };
    }): Promise<PatientConsentEntity>;
  };
  nursingStaffProfile: {
    findUnique(args: { where: { userId?: string; id?: string; registrationNumberHash?: string } }): Promise<NursingStaffProfileEntity | null>;
    create(args: { data: Omit<NursingStaffProfileEntity, 'id' | 'createdAt' | 'updatedAt'> & { id?: string } }): Promise<NursingStaffProfileEntity>;
    findMany(args?: {
      where?: {
        verificationStatus?: string;
        governmentIdStatus?: string;
        policeVerificationStatus?: string;
      };
      orderBy?: { createdAt?: 'asc' | 'desc' };
      take?: number;
      skip?: number;
    }): Promise<NursingStaffProfileEntity[]>;
    count(args?: { where?: { verificationStatus?: string } }): Promise<number>;
    update(args: {
      where: { userId?: string; id?: string; registrationNumberHash?: string };
      data: Partial<Pick<NursingStaffProfileEntity,
        'governmentIdStatus' | 'policeVerificationStatus' | 'verificationStatus' |
        'reviewedByAdminUserId' | 'reviewedAt' | 'rejectionReason'
      >>;
    }): Promise<NursingStaffProfileEntity>;
  };
  homeCareBooking: {
    findUnique(args: {
      where: { id?: string; bookingReference?: string };
    }): Promise<HomeCareBookingEntity | null>;
    findMany(args: {
      where?: {
        patientUserId?: string;
        status?: HomeCareBookingStatus;
        serviceType?: HomeCareServiceType;
        shiftType?: HomeCareShiftType;
        serviceDate?: string;
        pincode?: string;
      };
      orderBy?: { createdAt?: 'asc' | 'desc' };
      take?: number;
      skip?: number;
    }): Promise<HomeCareBookingEntity[]>;
    count(args?: {
      where?: {
        patientUserId?: string;
        status?: HomeCareBookingStatus;
        serviceType?: HomeCareServiceType;
        shiftType?: HomeCareShiftType;
        serviceDate?: string;
        pincode?: string;
      };
    }): Promise<number>;
    create(args: {
      data: Omit<HomeCareBookingEntity, 'id' | 'createdAt' | 'updatedAt' | 'genderPreference' | 'familyMemberPresentAtNight' | 'familyPresenceConfirmedAt'> & Partial<Pick<HomeCareBookingEntity, 'genderPreference' | 'familyMemberPresentAtNight' | 'familyPresenceConfirmedAt'>> & { id?: string };
    }): Promise<HomeCareBookingEntity>;
    update(args: {
      where: { id: string };
      data: Partial<
        Pick<
          HomeCareBookingEntity,
          'status' | 'cancellationReason' | 'cancelledAt' | 'patientNotes' | 'careRequirements' | 'genderPreference' | 'familyMemberPresentAtNight' | 'familyPresenceConfirmedAt'
        >
      >;
    }): Promise<HomeCareBookingEntity>;
  };
  staffAvailability: {
    findUnique(args: {
      where: {
        id?: string;
        staffUserId_serviceDate_shiftType?: {
          staffUserId: string;
          serviceDate: string;
          shiftType: HomeCareShiftType;
        };
      };
    }): Promise<StaffAvailabilityEntity | null>;
    findMany(args: {
      where?: {
        staffUserId?: string;
        serviceType?: HomeCareServiceType;
        shiftType?: HomeCareShiftType;
        serviceDate?: string;
        status?: StaffAvailabilityStatus;
      };
      orderBy?: { createdAt?: 'asc' | 'desc' };
      take?: number;
      skip?: number;
    }): Promise<StaffAvailabilityEntity[]>;
    create(args: {
      data: Omit<StaffAvailabilityEntity, 'id' | 'createdAt' | 'updatedAt'> & { id?: string };
    }): Promise<StaffAvailabilityEntity>;
    update(args: {
      where: { id: string };
      data: Partial<Pick<StaffAvailabilityEntity, 'status' | 'cancellationReason' | 'cancelledAt'>>;
    }): Promise<StaffAvailabilityEntity>;
  };
  homeCareAssignment: {
    findUnique(args: {
      where: {
        id?: string;
        bookingId_staffUserId?: { bookingId: string; staffUserId: string };
      };
    }): Promise<HomeCareAssignmentEntity | null>;
    findMany(args: {
      where?: {
        staffUserId?: string;
        bookingId?: string;
        availabilityId?: string;
        status?: HomeCareAssignmentStatus;
      };
      orderBy?: { createdAt?: 'asc' | 'desc' };
      take?: number;
      skip?: number;
    }): Promise<HomeCareAssignmentEntity[]>;
    create(args: {
      data: Omit<HomeCareAssignmentEntity, 'id' | 'createdAt' | 'updatedAt'> & { id?: string };
    }): Promise<HomeCareAssignmentEntity>;
    update(args: {
      where: { id: string };
      data: Partial<
        Pick<
          HomeCareAssignmentEntity,
          'status' | 'rejectionReason' | 'acceptedAt' | 'rejectedAt'
        >
      >;
    }): Promise<HomeCareAssignmentEntity>;
  };
  homeCareAttendance: {
    findUnique(args: {
      where: { id?: string; assignmentId?: string };
    }): Promise<HomeCareAttendanceEntity | null>;
    create(args: {
      data: Omit<HomeCareAttendanceEntity, 'id' | 'createdAt' | 'updatedAt'> & { id?: string };
    }): Promise<HomeCareAttendanceEntity>;
    update(args: {
      where: { assignmentId?: string; id?: string };
      data: Partial<
        Pick<
          HomeCareAttendanceEntity,
          | 'status'
          | 'startOtpHash'
          | 'startOtpExpiresAt'
          | 'endOtpHash'
          | 'endOtpExpiresAt'
          | 'startedAt'
          | 'completedAt'
        >
      >;
    }): Promise<HomeCareAttendanceEntity>;
  };
  homeCareCareTask: {
    findUnique(args: { where: { id: string } }): Promise<HomeCareCareTaskEntity | null>;
    findMany(args: {
      where?: { assignmentId?: string; status?: CareTaskStatus };
      orderBy?: { createdAt?: 'asc' | 'desc' };
      take?: number;
      skip?: number;
    }): Promise<HomeCareCareTaskEntity[]>;
    create(args: {
      data: Omit<HomeCareCareTaskEntity, 'id' | 'createdAt' | 'updatedAt'> & { id?: string };
    }): Promise<HomeCareCareTaskEntity>;
    update(args: {
      where: { id: string };
      data: Partial<
        Pick<
          HomeCareCareTaskEntity,
          | 'status'
          | 'completionNotes'
          | 'skippedReason'
          | 'completedByUserId'
          | 'startedAt'
          | 'completedAt'
        >
      >;
    }): Promise<HomeCareCareTaskEntity>;
  };
  auditLog: {
    create(args: {
      data: Omit<AuditLogEntity, 'id' | 'createdAt'> & { id?: string };
    }): Promise<AuditLogEntity>;
    findMany(args?: {
      where?: {
        id?: string;
        actorId?: string;
        resourceType?: string;
        resourceId?: string;
        action?: AuditAction;
      };
      orderBy?: { createdAt?: 'asc' | 'desc' };
      take?: number;
      skip?: number;
    }): Promise<AuditLogEntity[]>;
    count(args?: {
      where?: {
        id?: string;
        actorId?: string;
        resourceType?: string;
        resourceId?: string;
        action?: AuditAction;
      };
    }): Promise<number>;
  };
  partnerProfile: MarketplaceModelDelegate;
  partnerPayoutAccount: MarketplaceModelDelegate;
  partnerServiceCatalog: MarketplaceModelDelegate;
  partnerServicePriceHistory: MarketplaceModelDelegate;
  partnerAvailabilitySlot: MarketplaceModelDelegate;
  platformCommissionConfig: MarketplaceModelDelegate;
  marketplaceBooking: MarketplaceModelDelegate;
  bookingRescheduleReceipt: MarketplaceModelDelegate;
  paymentLedgerEntry: MarketplaceModelDelegate;
  paymentWebhookEventReceipt: MarketplaceModelDelegate;
  platformRefundReserveAccount: MarketplaceModelDelegate;
  platformRefundReserveLedger: MarketplaceModelDelegate;
  refundRequest: MarketplaceModelDelegate;
  partnerSettlementLedger: MarketplaceModelDelegate;
  partnerPayoutRequest: MarketplaceModelDelegate;
  serviceDisputeTicket: MarketplaceModelDelegate;
  partnerRecoveryLedger: MarketplaceModelDelegate;
  partnerRecoveryDeduction: MarketplaceModelDelegate;
  medicalDocument: MarketplaceModelDelegate;
  medicalDocumentShare: MarketplaceModelDelegate;
  medicalDocumentAccessLog: MarketplaceModelDelegate;
  googleDriveStorageConfig: MarketplaceModelDelegate;
  googleDriveOAuthStateNonce: MarketplaceModelDelegate;
  labSampleTracking: MarketplaceModelDelegate;
  labClinicalReview: MarketplaceModelDelegate;
  patientNotification: MarketplaceModelDelegate;
  $transaction<T>(
    fn: (tx: DatabaseClient) => Promise<T>,
    options?: TransactionOptions
  ): Promise<T>;
}
export const DatabaseClient = {};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface MarketplaceModelDelegate<T = any> {
  findUnique(args: { where: Record<string, unknown> }): Promise<T | null>;
  findFirst(args?: {
    where?: Record<string, unknown>;
    orderBy?: Record<string, 'asc' | 'desc'> | Array<Record<string, 'asc' | 'desc'>>;
  }): Promise<T | null>;
  findMany(args?: {
    where?: Record<string, unknown>;
    orderBy?: Record<string, 'asc' | 'desc'> | Array<Record<string, 'asc' | 'desc'>>;
    take?: number;
    skip?: number;
  }): Promise<T[]>;
  create(args: { data: Record<string, unknown> }): Promise<T>;
  update(args: { where: Record<string, unknown>; data: Record<string, unknown> }): Promise<T>;
  updateMany(args: {
    where?: Record<string, unknown>;
    data: Record<string, unknown>;
  }): Promise<{ count: number }>;
  delete(args: { where: Record<string, unknown> }): Promise<T>;
  count(args?: { where?: Record<string, unknown> }): Promise<number>;
  deleteMany(args?: { where?: Record<string, unknown> }): Promise<{ count: number }>;
  upsert(args: { where: Record<string, unknown>; create: Record<string, unknown>; update: Record<string, unknown> }): Promise<T>;
}
export const MarketplaceModelDelegate = {};

export interface TransactionOptions {
  isolationLevel?: 'ReadCommitted' | 'RepeatableRead' | 'Serializable';
  maxWait?: number;
  timeout?: number;
}
export const TransactionOptions = {};

export function isPrismaUniqueConstraintError(err: unknown): boolean {
  return (
    Boolean(err) &&
    typeof err === 'object' &&
    'code' in (err as Record<string, unknown>) &&
    (err as { code?: unknown }).code === 'P2002'
  );
}

export function isPrismaForeignKeyConstraintError(err: unknown): boolean {
  return (
    Boolean(err) &&
    typeof err === 'object' &&
    'code' in (err as Record<string, unknown>) &&
    (err as { code?: unknown }).code === 'P2003'
  );
}

export function isPrismaSerializationError(err: unknown): boolean {
  return (
    Boolean(err) &&
    typeof err === 'object' &&
    'code' in (err as Record<string, unknown>) &&
    (err as { code?: unknown }).code === 'P2034'
  );
}

let realPrismaInstance: (DatabaseClient & { $disconnect?: () => Promise<void> }) | null = null;
let injectedTestAdapter: DatabaseClient | null = null;

function buildPooledPostgresUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'postgresql:' && parsed.protocol !== 'postgres:') {
      return rawUrl;
    }
    if (!parsed.searchParams.has('connection_limit')) {
      parsed.searchParams.set('connection_limit', '10');
    }
    if (!parsed.searchParams.has('pool_timeout')) {
      parsed.searchParams.set('pool_timeout', '20');
    }
    if (!parsed.searchParams.has('connect_timeout')) {
      parsed.searchParams.set('connect_timeout', '10');
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

function getOrCreateRealPrismaClient(): DatabaseClient {
  if (!realPrismaInstance) {
    if (!isValidPostgresDatabaseUrl(env.DATABASE_URL) && isStagingOrProductionEnv(env.NODE_ENV)) {
      throw new Error(
        `DATABASE_URL must be configured with a valid PostgreSQL URI in ${env.NODE_ENV} for PrismaClient`
      );
    }
    const client = new PrismaClient(
      env.DATABASE_URL
        ? {
            datasources: {
              db: { url: buildPooledPostgresUrl(env.DATABASE_URL) },
            },
          }
        : undefined
    );
    realPrismaInstance = client as unknown as DatabaseClient & {
      $disconnect?: () => Promise<void>;
    };
  }
  return realPrismaInstance;
}

/**
 * Explicitly injects a test-only database adapter during unit/integration tests.
 * Strictly prohibited in staging and production environments.
 */
export function injectTestDatabaseAdapter(adapter: DatabaseClient | null): void {
  if (isStagingOrProductionEnv(env.NODE_ENV) && adapter !== null) {
    throw new Error(
      `Cannot inject test database adapter in production environment (current NODE_ENV=${env.NODE_ENV})`
    );
  }
  injectedTestAdapter = adapter;
}

export function isUsingTestAdapter(): boolean {
  return injectedTestAdapter !== null;
}

export function isDatabaseConnected(): boolean {
  return injectedTestAdapter !== null || isValidPostgresDatabaseUrl(env.DATABASE_URL);
}

/**
 * Executes a lightweight, non-destructive database connectivity probe for /api/v1/health/ready.
 * Never logs or exposes SQL errors, hostnames, or credentials.
 */
export async function checkDatabaseReadiness(): Promise<boolean> {
  if (!isDatabaseConnected()) {
    return false;
  }
  try {
    await getActiveClient().user.findUnique({
      where: { id: '__health_readiness_probe__' },
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Safely pre-warms the Prisma database connection pool at server startup
 * so the first user request does not pay cold TCP/TLS handshake latency.
 */
export async function prewarmDatabaseConnection(): Promise<boolean> {
  if (!isDatabaseConnected()) {
    return false;
  }
  try {
    return await checkDatabaseReadiness();
  } catch {
    return false;
  }
}

/**
 * Gracefully disconnects the active PrismaClient instance during server shutdown.
 */
export async function disconnectDatabase(): Promise<void> {
  const instance = realPrismaInstance;
  realPrismaInstance = null;
  if (instance && typeof instance.$disconnect === 'function') {
    try {
      await instance.$disconnect();
    } catch {
      // Suppress disconnect errors during shutdown
    }
  }
}

function getActiveClient(): DatabaseClient {
  if (injectedTestAdapter) {
    return injectedTestAdapter;
  }
  return getOrCreateRealPrismaClient();
}

export const prisma: DatabaseClient = {
  get user() {
    return getActiveClient().user;
  },
  get revokedToken() {
    return getActiveClient().revokedToken;
  },
  get patient() {
    return getActiveClient().patient;
  },
  get patientConsent() {
    return getActiveClient().patientConsent;
  },
  get nursingStaffProfile() {
    return getActiveClient().nursingStaffProfile;
  },
  get homeCareBooking() {
    return getActiveClient().homeCareBooking;
  },
  get staffAvailability() {
    return getActiveClient().staffAvailability;
  },
  get homeCareAssignment() {
    return getActiveClient().homeCareAssignment;
  },
  get homeCareAttendance() {
    return getActiveClient().homeCareAttendance;
  },
  get homeCareCareTask() {
    return getActiveClient().homeCareCareTask;
  },
  get auditLog() {
    return getActiveClient().auditLog;
  },
  get partnerProfile() {
    return getActiveClient().partnerProfile;
  },
  get partnerPayoutAccount() {
    return getActiveClient().partnerPayoutAccount;
  },
  get partnerServiceCatalog() {
    return getActiveClient().partnerServiceCatalog;
  },
  get partnerServicePriceHistory() {
    return getActiveClient().partnerServicePriceHistory;
  },
  get partnerAvailabilitySlot() {
    return getActiveClient().partnerAvailabilitySlot;
  },
  get platformCommissionConfig() {
    return getActiveClient().platformCommissionConfig;
  },
  get marketplaceBooking() {
    return getActiveClient().marketplaceBooking;
  },
  get bookingRescheduleReceipt() {
    return getActiveClient().bookingRescheduleReceipt;
  },
  get paymentLedgerEntry() {
    return getActiveClient().paymentLedgerEntry;
  },
  get paymentWebhookEventReceipt() {
    return getActiveClient().paymentWebhookEventReceipt;
  },
  get platformRefundReserveAccount() {
    return getActiveClient().platformRefundReserveAccount;
  },
  get platformRefundReserveLedger() {
    return getActiveClient().platformRefundReserveLedger;
  },
  get refundRequest() {
    return getActiveClient().refundRequest;
  },
  get partnerSettlementLedger() {
    return getActiveClient().partnerSettlementLedger;
  },
  get partnerPayoutRequest() {
    return getActiveClient().partnerPayoutRequest;
  },
  get serviceDisputeTicket() {
    return getActiveClient().serviceDisputeTicket;
  },
  get partnerRecoveryLedger() {
    return getActiveClient().partnerRecoveryLedger;
  },
  get partnerRecoveryDeduction() {
    return getActiveClient().partnerRecoveryDeduction;
  },
  get medicalDocument() {
    return getActiveClient().medicalDocument;
  },
  get medicalDocumentShare() {
    return getActiveClient().medicalDocumentShare;
  },
  get medicalDocumentAccessLog() {
    return getActiveClient().medicalDocumentAccessLog;
  },
  get googleDriveStorageConfig() {
    return getActiveClient().googleDriveStorageConfig;
  },
  get googleDriveOAuthStateNonce() {
    return getActiveClient().googleDriveOAuthStateNonce;
  },
  get labSampleTracking() {
    return getActiveClient().labSampleTracking;
  },
  get labClinicalReview() {
    return getActiveClient().labClinicalReview;
  },
  get patientNotification() {
    return getActiveClient().patientNotification;
  },
  $transaction<T>(
    fn: (tx: DatabaseClient) => Promise<T>,
    options?: TransactionOptions
  ): Promise<T> {
    return getActiveClient().$transaction(fn, options);
  },
};

/**
 * Executes an interactive transaction under PostgreSQL `Serializable` isolation with
 * bounded retries on Prisma `P2034` (SQLSTATE 40001 serialization failure).
 *
 * Only use for side-effect-free DB transactions where a rolled-back conflict can safely
 * re-evaluate committed state.
 */
export async function runSerializableTransaction<T>(
  fn: (tx: DatabaseClient) => Promise<T>,
  options?: { maxRetries?: number }
): Promise<T> {
  const rawRetries =
    typeof options?.maxRetries === 'number' && Number.isFinite(options.maxRetries)
      ? Math.trunc(options.maxRetries)
      : 2;
  const maxRetries = Math.min(Math.max(rawRetries, 0), 3);
  let attempt = 0;

  while (true) {
    try {
      return await prisma.$transaction(fn, { isolationLevel: 'Serializable' });
    } catch (err: unknown) {
      if (isPrismaSerializationError(err) && attempt < maxRetries) {
        attempt += 1;
        continue;
      }
      throw err;
    }
  }
}

