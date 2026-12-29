import crypto from 'crypto';
import {
  AuditAction,
  BloodGroup,
  CareTaskStatus,
  ConsentPurpose,
  Gender,
  HomeCareAssignmentStatus,
  HomeCareBookingStatus,
  HomeCareServiceType,
  HomeCareShiftType,
  ShiftAttendanceStatus,
  StaffAvailabilityStatus,
} from '@prisma/client';
import type {
  AuditLogEntity,
  DatabaseClient,
  HomeCareAssignmentEntity,
  HomeCareAttendanceEntity,
  HomeCareBookingEntity,
  HomeCareCareTaskEntity,
  PatientConsentEntity,
  PatientEntity,
  RevokedTokenEntity,
  StaffAvailabilityEntity,
  UserEntity,
} from '../../src/database/prisma.js';

function createUniqueConstraintError(target: string[]): Error {
  const err: any = new Error(`Unique constraint failed on the fields: (${target.join(', ')})`);
  err.code = 'P2002';
  err.meta = { target };
  return err;
}

function createForeignKeyConstraintError(fieldName: string): Error {
  const err: any = new Error(`Foreign key constraint failed on the field: ${fieldName}`);
  err.code = 'P2003';
  err.meta = { field_name: fieldName };
  return err;
}

function createCheckConstraintError(constraintName: string): Error {
  const err: any = new Error(`Check constraint violation: ${constraintName}`);
  err.code = 'P2004';
  err.meta = { constraint: constraintName };
  return err;
}

function createNotFoundError(entityName: string): Error {
  const err: any = new Error(`${entityName} record not found`);
  err.code = 'P2025';
  return err;
}

type MarketplaceTableKey =
  | 'refreshToken'
  | 'partnerProfile'
  | 'partnerCredentialDocument'
  | 'partnerCredentialReview'
  | 'partnerPayoutAccount'
  | 'partnerServiceCatalog'
  | 'partnerLabTestSelection'
  | 'partnerServicePriceHistory'
  | 'partnerAvailabilitySlot'
  | 'platformCommissionConfig'
  | 'marketplaceBooking'
  | 'cashfreePaymentOrder'
  | 'bookingRescheduleReceipt'
  | 'paymentLedgerEntry'
  | 'paymentWebhookEventReceipt'
  | 'platformRefundReserveAccount'
  | 'platformRefundReserveLedger'
  | 'refundRequest'
  | 'partnerSettlementLedger'
  | 'partnerPayoutRequest'
  | 'serviceDisputeTicket'
  | 'partnerRecoveryLedger'
  | 'partnerRecoveryDeduction'
  | 'googleDriveStorageConfig'
  | 'googleDriveOAuthStateNonce'
  | 'medicalDocument'
  | 'medicalDocumentShare'
  | 'medicalDocumentAccessLog'
  | 'labSampleTracking';

const MARKETPLACE_TABLE_KEYS: MarketplaceTableKey[] = [
  'refreshToken',
  'partnerProfile',
  'partnerCredentialDocument',
  'partnerCredentialReview',
  'partnerPayoutAccount',
  'partnerServiceCatalog',
  'partnerLabTestSelection',
  'partnerServicePriceHistory',
  'partnerAvailabilitySlot',
  'platformCommissionConfig',
  'marketplaceBooking',
  'cashfreePaymentOrder',
  'bookingRescheduleReceipt',
  'paymentLedgerEntry',
  'paymentWebhookEventReceipt',
  'platformRefundReserveAccount',
  'platformRefundReserveLedger',
  'refundRequest',
  'partnerSettlementLedger',
  'partnerPayoutRequest',
  'serviceDisputeTicket',
  'partnerRecoveryLedger',
  'partnerRecoveryDeduction',
  'googleDriveStorageConfig',
  'googleDriveOAuthStateNonce',
  'medicalDocument',
  'medicalDocumentShare',
  'medicalDocumentAccessLog',
  'labSampleTracking',
];

function matchesWhereClause(item: Record<string, any>, where?: Record<string, any>): boolean {
  if (!where) return true;
  for (const [key, cond] of Object.entries(where)) {
    if (cond === undefined) continue;
    if (key === 'OR' && Array.isArray(cond)) {
      if (!cond.some((sub) => matchesWhereClause(item, sub))) return false;
      continue;
    }
    if (key === 'AND' && Array.isArray(cond)) {
      if (!cond.every((sub) => matchesWhereClause(item, sub))) return false;
      continue;
    }
    const val = item[key];
    if (cond !== null && typeof cond === 'object' && !(cond instanceof Date) && !Array.isArray(cond)) {
      if ('in' in cond && Array.isArray(cond.in)) {
        if (!cond.in.includes(val)) return false;
      }
      if ('notIn' in cond && Array.isArray(cond.notIn)) {
        if (cond.notIn.includes(val)) return false;
      }
      if ('not' in cond) {
        if (val === cond.not) return false;
      }
      if ('gt' in cond) {
        const a = val instanceof Date ? val.getTime() : val;
        const b = cond.gt instanceof Date ? cond.gt.getTime() : cond.gt;
        if (!(a > b)) return false;
      }
      if ('gte' in cond) {
        const a = val instanceof Date ? val.getTime() : val;
        const b = cond.gte instanceof Date ? cond.gte.getTime() : cond.gte;
        if (!(a >= b)) return false;
      }
      if ('lt' in cond) {
        const a = val instanceof Date ? val.getTime() : val;
        const b = cond.lt instanceof Date ? cond.lt.getTime() : cond.lt;
        if (!(a < b)) return false;
      }
      if ('lte' in cond) {
        const a = val instanceof Date ? val.getTime() : val;
        const b = cond.lte instanceof Date ? cond.lte.getTime() : cond.lte;
        if (!(a <= b)) return false;
      }
      continue;
    }
    if (val instanceof Date && cond instanceof Date) {
      if (val.getTime() !== cond.getTime()) return false;
    } else if (val !== cond) {
      return false;
    }
  }
  return true;
}

function sortItems(
  items: Record<string, any>[],
  orderBy?: Record<string, 'asc' | 'desc'> | Array<Record<string, 'asc' | 'desc'>>
): Record<string, any>[] {
  if (!orderBy) return items;
  const specs = Array.isArray(orderBy) ? orderBy : [orderBy];
  return [...items].sort((a, b) => {
    for (const spec of specs) {
      for (const [field, dir] of Object.entries(spec)) {
        const va = a[field] instanceof Date ? a[field].getTime() : a[field];
        const vb = b[field] instanceof Date ? b[field].getTime() : b[field];
        if (va === vb) continue;
        if (va === null || va === undefined) return dir === 'asc' ? -1 : 1;
        if (vb === null || vb === undefined) return dir === 'asc' ? 1 : -1;
        return dir === 'asc' ? (va < vb ? -1 : 1) : va > vb ? -1 : 1;
      }
    }
    return 0;
  });
}

/**
 * TEST-ONLY In-Memory Prisma Adapter.
 * Never used in production; explicitly injected by tests via injectTestDatabaseAdapter().
 * Supports full relational constraints, unique indexes, and atomic $transaction rollback.
 */
export class InMemoryPrismaAdapter implements DatabaseClient {
  private usersById = new Map<string, UserEntity>();
  private revokedTokensByJti = new Map<string, RevokedTokenEntity>();
  private patientsById = new Map<string, PatientEntity>();
  private consentsByKey = new Map<string, PatientConsentEntity>();
  private bookingsById = new Map<string, HomeCareBookingEntity>();
  private availabilitiesById = new Map<string, StaffAvailabilityEntity>();
  private assignmentsById = new Map<string, HomeCareAssignmentEntity>();
  private attendancesByAssignmentId = new Map<string, HomeCareAttendanceEntity>();
  private tasksById = new Map<string, HomeCareCareTaskEntity>();
  private auditLogs: AuditLogEntity[] = [];
  private googleDriveOAuthStates = new Map<string, Record<string, any>>();
  private googleDriveStorageConfigs = new Map<string, Record<string, any>>();

  private marketplaceStores: Record<MarketplaceTableKey, Map<string, Record<string, any>>> = {
    refreshToken: new Map(),
    partnerProfile: new Map(),
    partnerCredentialDocument: new Map(),
    partnerCredentialReview: new Map(),
    partnerPayoutAccount: new Map(),
    partnerServiceCatalog: new Map(),
    partnerLabTestSelection: new Map(),
    partnerServicePriceHistory: new Map(),
    partnerAvailabilitySlot: new Map(),
    platformCommissionConfig: new Map(),
    marketplaceBooking: new Map(),
    cashfreePaymentOrder: new Map(),
    bookingRescheduleReceipt: new Map(),
    paymentLedgerEntry: new Map(),
    paymentWebhookEventReceipt: new Map(),
    platformRefundReserveAccount: new Map(),
    platformRefundReserveLedger: new Map(),
    refundRequest: new Map(),
    partnerSettlementLedger: new Map(),
    partnerPayoutRequest: new Map(),
    serviceDisputeTicket: new Map(),
    partnerRecoveryLedger: new Map(),
    partnerRecoveryDeduction: new Map(),
    googleDriveStorageConfig: new Map(),
    googleDriveOAuthStateNonce: new Map(),
    medicalDocument: new Map(),
    medicalDocumentShare: new Map(),
    medicalDocumentAccessLog: new Map(),
    labSampleTracking: new Map(),
  };

  /**
   * Resets all in-memory test tables between test cases.
   */
  reset(): void {
    this.usersById.clear();
    this.revokedTokensByJti.clear();
    this.patientsById.clear();
    this.consentsByKey.clear();
    this.bookingsById.clear();
    this.availabilitiesById.clear();
    this.assignmentsById.clear();
    this.attendancesByAssignmentId.clear();
    this.tasksById.clear();
    this.auditLogs = [];
    this.googleDriveOAuthStates.clear();
    this.googleDriveStorageConfigs.clear();
    for (const key of MARKETPLACE_TABLE_KEYS) {
      this.marketplaceStores[key].clear();
    }
  }

  /**
   * Seeds an authenticated test actor into the test-only adapter.
   */
  seedTestUser(input: {
    id: string;
    mobile: string;
    role: string;
    fullName?: string;
    passwordHash?: string;
    passwordSalt?: string;
    isActive?: boolean;
  }): UserEntity {
    const now = new Date();
    const entity: UserEntity = {
      id: input.id,
      mobile: input.mobile,
      passwordHash: input.passwordHash ?? 'test-seeded-hash',
      passwordSalt: input.passwordSalt ?? 'test-seeded-salt',
      role: input.role,
      fullName: input.fullName ?? null,
      isActive: input.isActive ?? true,
      lastLoginAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.usersById.set(entity.id, entity);
    return entity;
  }

  // Minimal in-memory delegates for the Google Drive OAuth nonce and config tables.
  // OAuth nonce deletion is atomic within the synchronous Map operation, matching deleteMany semantics.
  googleDriveOAuthStateNonce = {
    create: async ({ data }: { data: Record<string, any> }) => {
      if (Array.from(this.googleDriveOAuthStates.values()).some((row) => row.nonceHash === data.nonceHash)) {
        throw createUniqueConstraintError(['nonceHash']);
      }
      const row = { id: crypto.randomUUID(), ...data };
      this.googleDriveOAuthStates.set(row.id, row);
      return { ...row };
    },
    deleteMany: async ({ where }: { where?: Record<string, any> } = {}) => {
      let count = 0;
      for (const [id, row] of this.googleDriveOAuthStates.entries()) {
        if (matchesWhereClause(row, where)) {
          this.googleDriveOAuthStates.delete(id);
          count++;
        }
      }
      return { count };
    },
  };

  googleDriveStorageConfig = {
    findUnique: async ({ where }: { where: Record<string, any> }) => {
      const row = where.id
        ? this.googleDriveStorageConfigs.get(where.id)
        : Array.from(this.googleDriveStorageConfigs.values()).find((item) =>
            Object.entries(where).every(([key, value]) => item[key] === value)
          );
      return row ? { ...row } : null;
    },
    create: async ({ data }: { data: Record<string, any> }) => {
      if (Array.from(this.googleDriveStorageConfigs.values()).some((row) => row.configKey === data.configKey)) {
        throw createUniqueConstraintError(['configKey']);
      }
      const now = new Date();
      const row = { id: crypto.randomUUID(), createdAt: now, updatedAt: now, ...data };
      this.googleDriveStorageConfigs.set(row.id, row);
      return { ...row };
    },
    update: async ({ where, data }: { where: Record<string, any>; data: Record<string, any> }) => {
      const existing = where.id
        ? this.googleDriveStorageConfigs.get(where.id)
        : Array.from(this.googleDriveStorageConfigs.values()).find((item) =>
            Object.entries(where).every(([key, value]) => item[key] === value)
          );
      if (!existing) throw createNotFoundError('GoogleDriveStorageConfig');
      const updated = { ...existing, ...data, updatedAt: new Date() };
      this.googleDriveStorageConfigs.set(updated.id, updated);
      return { ...updated };
    },
  };

  user: DatabaseClient['user'] = {
    findUnique: async ({ where }) => {
      if (where.id) {
        const found = this.usersById.get(where.id);
        return found ? { ...found } : null;
      }
      if (where.mobile) {
        for (const u of this.usersById.values()) {
          if (u.mobile === where.mobile) {
            return { ...u };
          }
        }
      }
      return null;
    },

    findMany: async (args) => {
      let items = Array.from(this.usersById.values());
      if (args?.where?.role !== undefined) {
        items = items.filter((u) => u.role === args.where!.role);
      }
      if (args?.where?.isActive !== undefined) {
        items = items.filter((u) => u.isActive === args.where!.isActive);
      }
      if (args?.orderBy?.createdAt === 'desc') {
        items.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      } else if (args?.orderBy?.createdAt === 'asc') {
        items.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
      }
      const start = args?.skip ?? 0;
      const end = args?.take !== undefined ? start + args.take : undefined;
      return items.slice(start, end).map((u) => ({ ...u }));
    },

    count: async (args) => {
      let items = Array.from(this.usersById.values());
      if (args?.where?.role !== undefined) {
        items = items.filter((u) => u.role === args.where!.role);
      }
      if (args?.where?.isActive !== undefined) {
        items = items.filter((u) => u.isActive === args.where!.isActive);
      }
      return items.length;
    },

    create: async ({ data }) => {
      for (const u of this.usersById.values()) {
        if (u.mobile === data.mobile) {
          throw createUniqueConstraintError(['mobile']);
        }
      }
      const id = data.id || crypto.randomUUID();
      if (this.usersById.has(id)) {
        throw createUniqueConstraintError(['id']);
      }
      const now = new Date();
      const record: UserEntity = {
        id,
        mobile: data.mobile,
        passwordHash: data.passwordHash,
        passwordSalt: data.passwordSalt,
        role: data.role,
        fullName: data.fullName ?? null,
        isActive: data.isActive ?? true,
        lastLoginAt: null,
        createdAt: now,
        updatedAt: now,
      };
      this.usersById.set(id, record);
      return { ...record };
    },

    update: async ({ where, data }) => {
      const existing = this.usersById.get(where.id);
      if (!existing) {
        throw createNotFoundError('User');
      }
      if (data.mobile !== undefined && data.mobile !== existing.mobile) {
        for (const u of this.usersById.values()) {
          if (u.id !== where.id && u.mobile === data.mobile) {
            throw createUniqueConstraintError(['mobile']);
          }
        }
      }
      const updated: UserEntity = {
        ...existing,
        ...(data.mobile !== undefined ? { mobile: data.mobile } : {}),
        ...(data.fullName !== undefined ? { fullName: data.fullName } : {}),
        ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
        ...(data.lastLoginAt !== undefined ? { lastLoginAt: data.lastLoginAt } : {}),
        ...(data.passwordHash !== undefined ? { passwordHash: data.passwordHash } : {}),
        ...(data.passwordSalt !== undefined ? { passwordSalt: data.passwordSalt } : {}),
        updatedAt: new Date(),
      };
      this.usersById.set(where.id, updated);
      return { ...updated };
    },
  };

  revokedToken: DatabaseClient['revokedToken'] = {
    findUnique: async ({ where }) => {
      const found = this.revokedTokensByJti.get(where.jti);
      return found ? { ...found } : null;
    },

    create: async ({ data }) => {
      if (this.revokedTokensByJti.has(data.jti)) {
        return { ...this.revokedTokensByJti.get(data.jti)! };
      }
      const record: RevokedTokenEntity = {
        id: crypto.randomUUID(),
        jti: data.jti,
        userId: data.userId,
        expiresAt: data.expiresAt,
        revokedAt: new Date(),
        reason: data.reason ?? null,
      };
      this.revokedTokensByJti.set(data.jti, record);
      return { ...record };
    },

    deleteMany: async (args) => {
      let count = 0;
      const ltDate = args?.where?.expiresAt?.lt;
      for (const [jti, rec] of this.revokedTokensByJti.entries()) {
        if (!ltDate || rec.expiresAt < ltDate) {
          this.revokedTokensByJti.delete(jti);
          count++;
        }
      }
      return { count };
    },
  };

  patient: DatabaseClient['patient'] = {
    findMany: async ({ where }) => {
      const ids = where.id.in;
      return Array.from(this.patientsById.values())
        .filter((patient) => ids.includes(patient.id))
        .map((patient) => ({ ...patient }));
    },
    findUnique: async ({ where }) => {
      let found: PatientEntity | undefined;
      if (where.id) {
        found = this.patientsById.get(where.id);
      } else if (where.userId) {
        for (const p of this.patientsById.values()) {
          if (p.userId === where.userId) {
            found = p;
            break;
          }
        }
      } else if (where.patientId) {
        for (const p of this.patientsById.values()) {
          if (p.patientId === where.patientId) {
            found = p;
            break;
          }
        }
      }
      if (!found) return null;
      const user = this.usersById.get(found.userId);
      if (!user) return null;
      return { ...found, user: { ...user } };
    },

    create: async ({ data }) => {
      for (const p of this.patientsById.values()) {
        if (p.userId === data.userId) {
          throw createUniqueConstraintError(['userId']);
        }
        if (p.patientId === data.patientId) {
          throw createUniqueConstraintError(['patientId']);
        }
      }
      const user = this.usersById.get(data.userId);
      if (!user) {
        throw createNotFoundError('User');
      }

      const now = new Date();
      const record: PatientEntity = {
        id: data.id || crypto.randomUUID(),
        patientId: data.patientId,
        userId: data.userId,
        firstName: data.firstName ?? null,
        middleName: data.middleName ?? null,
        lastName: data.lastName ?? null,
        fullName: data.fullName,
        dateOfBirth: data.dateOfBirth ?? null,
        gender: data.gender ?? Gender.NOT_SPECIFIED,
        bloodGroup: data.bloodGroup ?? BloodGroup.NOT_SPECIFIED,
        profilePhotoUrl: data.profilePhotoUrl ?? null,
        addressLine1: data.addressLine1 ?? null,
        addressLine2: data.addressLine2 ?? null,
        city: data.city ?? null,
        state: data.state ?? null,
        pincode: data.pincode ?? null,
        emergencyContactsJson: data.emergencyContactsJson ?? null,
        allergiesJson: data.allergiesJson ?? null,
        importantMedicalInfoJson: data.importantMedicalInfoJson ?? null,
        preferredLanguage: data.preferredLanguage ?? 'en',
        profileCompletionPercentage: data.profileCompletionPercentage ?? 0,
        abhaLinked: data.abhaLinked ?? false,
        createdAt: now,
        updatedAt: now,
      };
      this.patientsById.set(record.id, record);
      return { ...record, user: { ...user } };
    },

    update: async ({ where, data }) => {
      let existing: PatientEntity | undefined;
      for (const p of this.patientsById.values()) {
        if (p.userId === where.userId) {
          existing = p;
          break;
        }
      }
      if (!existing) {
        throw createNotFoundError('Patient');
      }
      const user = this.usersById.get(existing.userId);
      if (!user) {
        throw createNotFoundError('User');
      }

      const updated: PatientEntity = {
        ...existing,
        firstName: data.firstName !== undefined ? data.firstName : existing.firstName,
        middleName: data.middleName !== undefined ? data.middleName : existing.middleName,
        lastName: data.lastName !== undefined ? data.lastName : existing.lastName,
        fullName: data.fullName !== undefined ? data.fullName : existing.fullName,
        dateOfBirth: data.dateOfBirth !== undefined ? data.dateOfBirth : existing.dateOfBirth,
        gender: data.gender !== undefined ? data.gender : existing.gender,
        bloodGroup: data.bloodGroup !== undefined ? data.bloodGroup : existing.bloodGroup,
        profilePhotoUrl:
          data.profilePhotoUrl !== undefined ? data.profilePhotoUrl : existing.profilePhotoUrl,
        addressLine1: data.addressLine1 !== undefined ? data.addressLine1 : existing.addressLine1,
        addressLine2: data.addressLine2 !== undefined ? data.addressLine2 : existing.addressLine2,
        city: data.city !== undefined ? data.city : existing.city,
        state: data.state !== undefined ? data.state : existing.state,
        pincode: data.pincode !== undefined ? data.pincode : existing.pincode,
        emergencyContactsJson:
          data.emergencyContactsJson !== undefined
            ? data.emergencyContactsJson
            : existing.emergencyContactsJson,
        allergiesJson:
          data.allergiesJson !== undefined ? data.allergiesJson : existing.allergiesJson,
        importantMedicalInfoJson:
          data.importantMedicalInfoJson !== undefined
            ? data.importantMedicalInfoJson
            : existing.importantMedicalInfoJson,
        preferredLanguage:
          data.preferredLanguage !== undefined
            ? data.preferredLanguage
            : existing.preferredLanguage,
        profileCompletionPercentage:
          data.profileCompletionPercentage !== undefined
            ? data.profileCompletionPercentage
            : existing.profileCompletionPercentage,
        updatedAt: new Date(),
      };
      this.patientsById.set(updated.id, updated);
      return { ...updated, user: { ...user } };
    },
  };

  patientConsent: DatabaseClient['patientConsent'] = {
    findUnique: async ({ where }) => {
      const key = `${where.patientUserId_purpose.patientUserId}:${where.patientUserId_purpose.purpose}`;
      const found = this.consentsByKey.get(key);
      return found ? { ...found } : null;
    },

    findMany: async ({ where }) => {
      const results = Array.from(this.consentsByKey.values()).filter(
        (c) =>
          c.patientUserId === where.patientUserId &&
          (where.isGranted === undefined || c.isGranted === where.isGranted)
      );
      return results.map((r) => ({ ...r }));
    },

    create: async ({ data }) => {
      const key = `${data.patientUserId}:${data.purpose}`;
      const now = new Date();
      const created: PatientConsentEntity = {
        id: data.id || crypto.randomUUID(),
        patientUserId: data.patientUserId,
        patientProfileId: data.patientProfileId ?? null,
        purpose: data.purpose,
        isGranted: data.isGranted,
        consentVersion: data.consentVersion ?? '1.0',
        grantedAt: data.grantedAt ?? null,
        revokedAt: data.revokedAt ?? null,
        createdAt: now,
        updatedAt: now,
      };
      this.consentsByKey.set(key, created);
      return { ...created };
    },

    upsert: async ({ where, create, update }) => {
      const key = `${where.patientUserId_purpose.patientUserId}:${where.patientUserId_purpose.purpose}`;
      const existing = this.consentsByKey.get(key);
      const now = new Date();
      if (existing) {
        const updated: PatientConsentEntity = {
          ...existing,
          patientProfileId:
            update.patientProfileId !== undefined
              ? update.patientProfileId
              : existing.patientProfileId,
          isGranted: update.isGranted,
          consentVersion: update.consentVersion ?? existing.consentVersion,
          grantedAt: update.grantedAt !== undefined ? update.grantedAt : existing.grantedAt,
          revokedAt: update.revokedAt !== undefined ? update.revokedAt : existing.revokedAt,
          updatedAt: now,
        };
        this.consentsByKey.set(key, updated);
        return { ...updated };
      }

      const created: PatientConsentEntity = {
        id: crypto.randomUUID(),
        patientUserId: create.patientUserId,
        patientProfileId: create.patientProfileId ?? null,
        purpose: create.purpose,
        isGranted: create.isGranted,
        consentVersion: create.consentVersion ?? '1.0',
        grantedAt: create.grantedAt ?? null,
        revokedAt: create.revokedAt ?? null,
        createdAt: now,
        updatedAt: now,
      };
      this.consentsByKey.set(key, created);
      return { ...created };
    },
  };

  homeCareBooking: DatabaseClient['homeCareBooking'] = {
    findUnique: async ({ where }) => {
      if (where.id) {
        const found = this.bookingsById.get(where.id);
        return found ? { ...found } : null;
      }
      if (where.bookingReference) {
        for (const b of this.bookingsById.values()) {
          if (b.bookingReference === where.bookingReference) {
            return { ...b };
          }
        }
      }
      return null;
    },

    findMany: async ({ where, orderBy, take, skip }) => {
      let items = Array.from(this.bookingsById.values());
      if (where?.patientUserId) {
        items = items.filter((b) => b.patientUserId === where.patientUserId);
      }
      if (where?.status) {
        items = items.filter((b) => b.status === where.status);
      }
      if (where?.serviceType) {
        items = items.filter((b) => b.serviceType === where.serviceType);
      }
      if (where?.shiftType) {
        items = items.filter((b) => b.shiftType === where.shiftType);
      }
      if (where?.serviceDate) {
        items = items.filter((b) => b.serviceDate === where.serviceDate);
      }
      if (where?.pincode) {
        items = items.filter((b) => b.pincode === where.pincode);
      }
      if (orderBy?.createdAt === 'desc') {
        items.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      } else if (orderBy?.createdAt === 'asc') {
        items.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
      }
      const start = skip ?? 0;
      const end = take !== undefined ? start + take : undefined;
      return items.slice(start, end).map((b) => ({ ...b }));
    },

    count: async (args) => {
      let items = Array.from(this.bookingsById.values());
      if (args?.where?.patientUserId) {
        items = items.filter((b) => b.patientUserId === args.where!.patientUserId);
      }
      if (args?.where?.status) {
        items = items.filter((b) => b.status === args.where!.status);
      }
      if (args?.where?.serviceType) {
        items = items.filter((b) => b.serviceType === args.where!.serviceType);
      }
      if (args?.where?.shiftType) {
        items = items.filter((b) => b.shiftType === args.where!.shiftType);
      }
      if (args?.where?.serviceDate) {
        items = items.filter((b) => b.serviceDate === args.where!.serviceDate);
      }
      if (args?.where?.pincode) {
        items = items.filter((b) => b.pincode === args.where!.pincode);
      }
      return items.length;
    },

    create: async ({ data }) => {
      const targetStatus = data.status ?? HomeCareBookingStatus.PENDING_ASSIGNMENT;
      const isTargetActive =
        targetStatus === HomeCareBookingStatus.PENDING_ASSIGNMENT ||
        targetStatus === HomeCareBookingStatus.ASSIGNED ||
        targetStatus === HomeCareBookingStatus.IN_PROGRESS;

      for (const b of this.bookingsById.values()) {
        if (b.bookingReference === data.bookingReference) {
          throw createUniqueConstraintError(['bookingReference']);
        }
        if (isTargetActive) {
          const isExistingActive =
            b.status === HomeCareBookingStatus.PENDING_ASSIGNMENT ||
            b.status === HomeCareBookingStatus.ASSIGNED ||
            b.status === HomeCareBookingStatus.IN_PROGRESS;
          if (
            isExistingActive &&
            b.patientUserId === data.patientUserId &&
            b.serviceDate === data.serviceDate &&
            b.shiftType === data.shiftType &&
            b.serviceType === data.serviceType
          ) {
            throw createUniqueConstraintError([
              'patientUserId',
              'serviceDate',
              'shiftType',
              'serviceType',
            ]);
          }
        }
      }
      const now = new Date();
      const record: HomeCareBookingEntity = {
        id: data.id || crypto.randomUUID(),
        bookingReference: data.bookingReference,
        patientUserId: data.patientUserId,
        serviceType: data.serviceType,
        shiftType: data.shiftType,
        serviceDate: data.serviceDate,
        startDateTime: data.startDateTime,
        endDateTime: data.endDateTime,
        addressLine: data.addressLine,
        landmark: data.landmark ?? null,
        city: data.city,
        state: data.state,
        pincode: data.pincode,
        patientNotes: data.patientNotes ?? null,
        careRequirements: data.careRequirements ?? null,
        status: data.status ?? HomeCareBookingStatus.PENDING_ASSIGNMENT,
        cancellationReason: data.cancellationReason ?? null,
        cancelledAt: data.cancelledAt ?? null,
        createdAt: now,
        updatedAt: now,
      };
      this.bookingsById.set(record.id, record);
      return { ...record };
    },

    update: async ({ where, data }) => {
      const existing = this.bookingsById.get(where.id);
      if (!existing) {
        throw createNotFoundError('HomeCareBooking');
      }
      const updated: HomeCareBookingEntity = {
        ...existing,
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.cancellationReason !== undefined
          ? { cancellationReason: data.cancellationReason }
          : {}),
        ...(data.cancelledAt !== undefined ? { cancelledAt: data.cancelledAt } : {}),
        ...(data.patientNotes !== undefined ? { patientNotes: data.patientNotes } : {}),
        ...(data.careRequirements !== undefined
          ? { careRequirements: data.careRequirements }
          : {}),
        updatedAt: new Date(),
      };
      this.bookingsById.set(where.id, updated);
      return { ...updated };
    },
  };

  staffAvailability: DatabaseClient['staffAvailability'] = {
    findUnique: async ({ where }) => {
      if (where.id) {
        const found = this.availabilitiesById.get(where.id);
        return found ? { ...found } : null;
      }
      if (where.staffUserId_serviceDate_shiftType) {
        const { staffUserId, serviceDate, shiftType } = where.staffUserId_serviceDate_shiftType;
        for (const a of this.availabilitiesById.values()) {
          if (
            a.staffUserId === staffUserId &&
            a.serviceDate === serviceDate &&
            a.shiftType === shiftType
          ) {
            return { ...a };
          }
        }
      }
      return null;
    },

    findMany: async ({ where, orderBy, take, skip }) => {
      let items = Array.from(this.availabilitiesById.values());
      if (where?.staffUserId) {
        items = items.filter((a) => a.staffUserId === where.staffUserId);
      }
      if (where?.serviceType) {
        items = items.filter((a) => a.serviceType === where.serviceType);
      }
      if (where?.shiftType) {
        items = items.filter((a) => a.shiftType === where.shiftType);
      }
      if (where?.serviceDate) {
        items = items.filter((a) => a.serviceDate === where.serviceDate);
      }
      if (where?.status) {
        items = items.filter((a) => a.status === where.status);
      }
      if (orderBy?.createdAt === 'desc') {
        items.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      }
      const start = skip ?? 0;
      const end = take !== undefined ? start + take : undefined;
      return items.slice(start, end).map((a) => ({ ...a }));
    },

    create: async ({ data }) => {
      for (const a of this.availabilitiesById.values()) {
        if (
          a.staffUserId === data.staffUserId &&
          a.serviceDate === data.serviceDate &&
          a.shiftType === data.shiftType
        ) {
          throw createUniqueConstraintError(['staffUserId', 'serviceDate', 'shiftType']);
        }
      }
      const now = new Date();
      const record: StaffAvailabilityEntity = {
        id: data.id || crypto.randomUUID(),
        staffUserId: data.staffUserId,
        professionalId: data.professionalId,
        serviceType: data.serviceType,
        shiftType: data.shiftType,
        serviceDate: data.serviceDate,
        startDateTime: data.startDateTime,
        endDateTime: data.endDateTime,
        status: data.status ?? StaffAvailabilityStatus.AVAILABLE,
        cancellationReason: data.cancellationReason ?? null,
        cancelledAt: data.cancelledAt ?? null,
        createdAt: now,
        updatedAt: now,
      };
      this.availabilitiesById.set(record.id, record);
      return { ...record };
    },

    update: async ({ where, data }) => {
      const existing = this.availabilitiesById.get(where.id);
      if (!existing) {
        throw createNotFoundError('StaffAvailability');
      }
      const updated: StaffAvailabilityEntity = {
        ...existing,
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.cancellationReason !== undefined
          ? { cancellationReason: data.cancellationReason }
          : {}),
        ...(data.cancelledAt !== undefined ? { cancelledAt: data.cancelledAt } : {}),
        updatedAt: new Date(),
      };
      this.availabilitiesById.set(where.id, updated);
      return { ...updated };
    },
  };

  homeCareAssignment: DatabaseClient['homeCareAssignment'] = {
    findUnique: async ({ where }) => {
      if (where.id) {
        const found = this.assignmentsById.get(where.id);
        return found ? { ...found } : null;
      }
      if (where.bookingId_staffUserId) {
        const { bookingId, staffUserId } = where.bookingId_staffUserId;
        for (const a of this.assignmentsById.values()) {
          if (a.bookingId === bookingId && a.staffUserId === staffUserId) {
            return { ...a };
          }
        }
      }
      return null;
    },

    findMany: async ({ where, orderBy, take, skip }) => {
      let items = Array.from(this.assignmentsById.values());
      if (where?.staffUserId) {
        items = items.filter((a) => a.staffUserId === where.staffUserId);
      }
      if (where?.bookingId) {
        items = items.filter((a) => a.bookingId === where.bookingId);
      }
      if (where?.availabilityId) {
        items = items.filter((a) => a.availabilityId === where.availabilityId);
      }
      if (where?.status) {
        items = items.filter((a) => a.status === where.status);
      }
      if (orderBy?.createdAt === 'desc') {
        items.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      }
      const start = skip ?? 0;
      const end = take !== undefined ? start + take : undefined;
      return items.slice(start, end).map((a) => ({ ...a }));
    },

    create: async ({ data }) => {
      const newStatus = data.status ?? HomeCareAssignmentStatus.OFFERED;
      const isNewActive =
        newStatus === HomeCareAssignmentStatus.OFFERED ||
        newStatus === HomeCareAssignmentStatus.ACCEPTED ||
        newStatus === HomeCareAssignmentStatus.IN_PROGRESS;

      for (const a of this.assignmentsById.values()) {
        if (a.bookingId === data.bookingId && a.staffUserId === data.staffUserId) {
          throw createUniqueConstraintError(['bookingId', 'staffUserId']);
        }
        if (isNewActive) {
          const isExistingActive =
            a.status === HomeCareAssignmentStatus.OFFERED ||
            a.status === HomeCareAssignmentStatus.ACCEPTED ||
            a.status === HomeCareAssignmentStatus.IN_PROGRESS;
          if (isExistingActive) {
            if (a.bookingId === data.bookingId) {
              throw createUniqueConstraintError(['bookingId']);
            }
            if (a.availabilityId === data.availabilityId) {
              throw createUniqueConstraintError(['availabilityId']);
            }
          }
        }
      }
      const now = new Date();
      const record: HomeCareAssignmentEntity = {
        id: data.id || crypto.randomUUID(),
        bookingId: data.bookingId,
        staffUserId: data.staffUserId,
        availabilityId: data.availabilityId,
        assignedByUserId: data.assignedByUserId ?? null,
        status: newStatus,
        rejectionReason: data.rejectionReason ?? null,
        acceptedAt: data.acceptedAt ?? null,
        rejectedAt: data.rejectedAt ?? null,
        createdAt: now,
        updatedAt: now,
      };
      this.assignmentsById.set(record.id, record);
      return { ...record };
    },

    update: async ({ where, data }) => {
      const existing = this.assignmentsById.get(where.id);
      if (!existing) {
        throw createNotFoundError('HomeCareAssignment');
      }
      const nextStatus = data.status !== undefined ? data.status : existing.status;
      const isNextActive =
        nextStatus === HomeCareAssignmentStatus.OFFERED ||
        nextStatus === HomeCareAssignmentStatus.ACCEPTED ||
        nextStatus === HomeCareAssignmentStatus.IN_PROGRESS;

      if (isNextActive) {
        for (const a of this.assignmentsById.values()) {
          if (a.id === existing.id) continue;
          const isExistingActive =
            a.status === HomeCareAssignmentStatus.OFFERED ||
            a.status === HomeCareAssignmentStatus.ACCEPTED ||
            a.status === HomeCareAssignmentStatus.IN_PROGRESS;
          if (isExistingActive) {
            if (a.bookingId === existing.bookingId) {
              throw createUniqueConstraintError(['bookingId']);
            }
            if (a.availabilityId === existing.availabilityId) {
              throw createUniqueConstraintError(['availabilityId']);
            }
          }
        }
      }

      const updated: HomeCareAssignmentEntity = {
        ...existing,
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.rejectionReason !== undefined ? { rejectionReason: data.rejectionReason } : {}),
        ...(data.acceptedAt !== undefined ? { acceptedAt: data.acceptedAt } : {}),
        ...(data.rejectedAt !== undefined ? { rejectedAt: data.rejectedAt } : {}),
        updatedAt: new Date(),
      };
      this.assignmentsById.set(where.id, updated);
      return { ...updated };
    },
  };

  homeCareAttendance: DatabaseClient['homeCareAttendance'] = {
    findUnique: async ({ where }) => {
      if (where.assignmentId) {
        const found = this.attendancesByAssignmentId.get(where.assignmentId);
        return found ? { ...found } : null;
      }
      if (where.id) {
        for (const att of this.attendancesByAssignmentId.values()) {
          if (att.id === where.id) {
            return { ...att };
          }
        }
      }
      return null;
    },

    create: async ({ data }) => {
      if (this.attendancesByAssignmentId.has(data.assignmentId)) {
        throw createUniqueConstraintError(['assignmentId']);
      }
      const now = new Date();
      const record: HomeCareAttendanceEntity = {
        id: data.id || crypto.randomUUID(),
        assignmentId: data.assignmentId,
        staffUserId: data.staffUserId,
        status: data.status ?? ShiftAttendanceStatus.PENDING_START,
        startOtpHash: data.startOtpHash ?? null,
        startOtpExpiresAt: data.startOtpExpiresAt ?? null,
        endOtpHash: data.endOtpHash ?? null,
        endOtpExpiresAt: data.endOtpExpiresAt ?? null,
        startedAt: data.startedAt ?? null,
        completedAt: data.completedAt ?? null,
        createdAt: now,
        updatedAt: now,
      };
      this.attendancesByAssignmentId.set(record.assignmentId, record);
      return { ...record };
    },

    update: async ({ where, data }) => {
      let existing: HomeCareAttendanceEntity | undefined;
      if (where.assignmentId) {
        existing = this.attendancesByAssignmentId.get(where.assignmentId);
      } else if (where.id) {
        for (const att of this.attendancesByAssignmentId.values()) {
          if (att.id === where.id) {
            existing = att;
            break;
          }
        }
      }
      if (!existing) {
        throw createNotFoundError('HomeCareAttendance');
      }
      const updated: HomeCareAttendanceEntity = {
        ...existing,
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.startOtpHash !== undefined ? { startOtpHash: data.startOtpHash } : {}),
        ...(data.startOtpExpiresAt !== undefined
          ? { startOtpExpiresAt: data.startOtpExpiresAt }
          : {}),
        ...(data.endOtpHash !== undefined ? { endOtpHash: data.endOtpHash } : {}),
        ...(data.endOtpExpiresAt !== undefined ? { endOtpExpiresAt: data.endOtpExpiresAt } : {}),
        ...(data.startedAt !== undefined ? { startedAt: data.startedAt } : {}),
        ...(data.completedAt !== undefined ? { completedAt: data.completedAt } : {}),
        updatedAt: new Date(),
      };
      this.attendancesByAssignmentId.set(updated.assignmentId, updated);
      return { ...updated };
    },
  };

  homeCareCareTask: DatabaseClient['homeCareCareTask'] = {
    findUnique: async ({ where }) => {
      const found = this.tasksById.get(where.id);
      return found ? { ...found } : null;
    },

    findMany: async ({ where, orderBy, take, skip }) => {
      let items = Array.from(this.tasksById.values());
      if (where?.assignmentId) {
        items = items.filter((t) => t.assignmentId === where.assignmentId);
      }
      if (where?.status) {
        items = items.filter((t) => t.status === where.status);
      }
      if (orderBy?.createdAt === 'desc') {
        items.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      } else {
        items.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
      }
      const start = skip ?? 0;
      const end = take !== undefined ? start + take : undefined;
      return items.slice(start, end).map((t) => ({ ...t }));
    },

    create: async ({ data }) => {
      const now = new Date();
      const record: HomeCareCareTaskEntity = {
        id: data.id || crypto.randomUUID(),
        assignmentId: data.assignmentId,
        title: data.title,
        category: data.category,
        description: data.description ?? null,
        status: data.status ?? CareTaskStatus.PENDING,
        completionNotes: data.completionNotes ?? null,
        skippedReason: data.skippedReason ?? null,
        completedByUserId: data.completedByUserId ?? null,
        startedAt: data.startedAt ?? null,
        completedAt: data.completedAt ?? null,
        createdAt: now,
        updatedAt: now,
      };
      this.tasksById.set(record.id, record);
      return { ...record };
    },

    update: async ({ where, data }) => {
      const existing = this.tasksById.get(where.id);
      if (!existing) {
        throw createNotFoundError('HomeCareCareTask');
      }
      const updated: HomeCareCareTaskEntity = {
        ...existing,
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.completionNotes !== undefined ? { completionNotes: data.completionNotes } : {}),
        ...(data.skippedReason !== undefined ? { skippedReason: data.skippedReason } : {}),
        ...(data.completedByUserId !== undefined
          ? { completedByUserId: data.completedByUserId }
          : {}),
        ...(data.startedAt !== undefined ? { startedAt: data.startedAt } : {}),
        ...(data.completedAt !== undefined ? { completedAt: data.completedAt } : {}),
        updatedAt: new Date(),
      };
      this.tasksById.set(where.id, updated);
      return { ...updated };
    },
  };

  auditLog: DatabaseClient['auditLog'] = {
    create: async ({ data }) => {
      const record: AuditLogEntity = {
        id: data.id || crypto.randomUUID(),
        actorId: data.actorId,
        action: data.action,
        resourceType: data.resourceType,
        resourceId: data.resourceId,
        ipAddress: data.ipAddress ?? null,
        userAgent: data.userAgent ?? null,
        detailsJson: data.detailsJson ?? null,
        createdAt: new Date(),
      };
      this.auditLogs.push(record);
      return { ...record };
    },

    findMany: async (args) => {
      let items = [...this.auditLogs];
      if (args?.where?.id) {
        items = items.filter((a) => a.id === args.where!.id);
      }
      if (args?.where?.actorId) {
        items = items.filter((a) => a.actorId === args.where!.actorId);
      }
      if (args?.where?.resourceType) {
        items = items.filter((a) => a.resourceType === args.where!.resourceType);
      }
      if (args?.where?.resourceId) {
        items = items.filter((a) => a.resourceId === args.where!.resourceId);
      }
      if (args?.where?.action) {
        items = items.filter((a) => a.action === args.where!.action);
      }
      if (args?.orderBy?.createdAt === 'desc') {
        items.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      }
      const start = args?.skip ?? 0;
      const end = args?.take !== undefined ? start + args.take : undefined;
      return items.slice(start, end).map((a) => ({ ...a }));
    },

    count: async (args) => {
      let items = [...this.auditLogs];
      if (args?.where?.id) {
        items = items.filter((a) => a.id === args.where!.id);
      }
      if (args?.where?.actorId) {
        items = items.filter((a) => a.actorId === args.where!.actorId);
      }
      if (args?.where?.resourceType) {
        items = items.filter((a) => a.resourceType === args.where!.resourceType);
      }
      if (args?.where?.resourceId) {
        items = items.filter((a) => a.resourceId === args.where!.resourceId);
      }
      if (args?.where?.action) {
        items = items.filter((a) => a.action === args.where!.action);
      }
      return items.length;
    },
  };

  private enforceMarketplaceConstraints(
    table: MarketplaceTableKey,
    candidate: Record<string, any>,
    existingId?: string
  ): void {
    const store = this.marketplaceStores[table];
    if (table === 'refreshToken' && !this.usersById.has(String(candidate.userId))) {
      throw createForeignKeyConstraintError('RefreshToken.userId');
    }
    // Row-independent CHECK/FK constraints must run even when this is the first row.
    if (table === 'cashfreePaymentOrder') {
      if (!this.marketplaceStores.marketplaceBooking.has(String(candidate.bookingId))) {
        throw createForeignKeyConstraintError('CashfreePaymentOrder.bookingId');
      }
      if (!Number.isSafeInteger(candidate.amountPaise) || candidate.amountPaise <= 0) {
        throw createCheckConstraintError('CashfreePaymentOrder_amountPaise_check');
      }
      if (candidate.currency !== 'INR') {
        throw createCheckConstraintError('CashfreePaymentOrder_currency_check');
      }
      if (!['test', 'production'].includes(String(candidate.environment))) {
        throw createCheckConstraintError('CashfreePaymentOrder_environment_check');
      }
      if (!['CREATED', 'PENDING', 'PAID', 'FAILED', 'EXPIRED', 'CANCELLED', 'REQUIRES_REVIEW'].includes(String(candidate.status))) {
        throw createCheckConstraintError('CashfreePaymentOrder_status_check');
      }
    }
    for (const [id, row] of store.entries()) {
      if (existingId && id === existingId) continue;

      if (table === 'labSampleTracking') {
        if (row.marketplaceBookingId === candidate.marketplaceBookingId) {
          throw createUniqueConstraintError(['marketplaceBookingId']);
        }
        if (row.sampleBarcode === candidate.sampleBarcode) {
          throw createUniqueConstraintError(['sampleBarcode']);
        }
      } else if (table === 'refreshToken') {
        if (row.tokenHash === candidate.tokenHash) {
          throw createUniqueConstraintError(['tokenHash']);
        }
      } else if (table === 'partnerProfile') {
        if (row.userId === candidate.userId) {
          throw createUniqueConstraintError(['userId']);
        }
        if (row.licenseNumberHash === candidate.licenseNumberHash) {
          throw createUniqueConstraintError(['licenseNumberHash']);
        }
      } else if (table === 'partnerPayoutAccount') {
        if (
          row.partnerProfileId === candidate.partnerProfileId &&
          row.accountDestinationHash === candidate.accountDestinationHash
        ) {
          throw createUniqueConstraintError(['partnerProfileId', 'accountDestinationHash']);
        }
      } else if (table === 'partnerLabTestSelection') {
        if (
          row.partnerProfileId === candidate.partnerProfileId &&
          row.serviceCode === candidate.serviceCode &&
          row.deliveryMode === candidate.deliveryMode
        ) {
          throw createUniqueConstraintError(['partnerProfileId', 'serviceCode', 'deliveryMode']);
        }
      } else if (table === 'partnerServiceCatalog') {
        if (
          row.partnerProfileId === candidate.partnerProfileId &&
          row.serviceCode === candidate.serviceCode
        ) {
          throw createUniqueConstraintError(['partnerProfileId', 'serviceCode']);
        }
      } else if (table === 'partnerAvailabilitySlot') {
        const sA =
          row.slotStartTime instanceof Date
            ? row.slotStartTime.getTime()
            : new Date(row.slotStartTime).getTime();
        const eA =
          row.slotEndTime instanceof Date
            ? row.slotEndTime.getTime()
            : new Date(row.slotEndTime).getTime();
        const sB =
          candidate.slotStartTime instanceof Date
            ? candidate.slotStartTime.getTime()
            : new Date(candidate.slotStartTime).getTime();
        const eB =
          candidate.slotEndTime instanceof Date
            ? candidate.slotEndTime.getTime()
            : new Date(candidate.slotEndTime).getTime();
        if (row.partnerProfileId === candidate.partnerProfileId && sA === sB && eA === eB) {
          throw createUniqueConstraintError([
            'partnerProfileId',
            'slotStartTime',
            'slotEndTime',
          ]);
        }
      } else if (table === 'platformCommissionConfig') {
        if (candidate.isActive && row.isActive && row.scopeType === candidate.scopeType) {
          if (candidate.scopeType === 'GLOBAL_DEFAULT') {
            throw createUniqueConstraintError(['PlatformCommissionConfig_one_active_global_default_key']);
          }
          if (
            candidate.scopeType === 'CATEGORY_OVERRIDE' &&
            row.partnerCategory === candidate.partnerCategory
          ) {
            throw createUniqueConstraintError(['PlatformCommissionConfig_one_active_category_override_key']);
          }
          if (
            candidate.scopeType === 'PARTNER_OVERRIDE' &&
            row.partnerProfileId === candidate.partnerProfileId
          ) {
            throw createUniqueConstraintError(['PlatformCommissionConfig_one_active_partner_override_key']);
          }
          if (
            candidate.scopeType === 'SERVICE_OVERRIDE' &&
            row.serviceCatalogId === candidate.serviceCatalogId
          ) {
            throw createUniqueConstraintError(['PlatformCommissionConfig_one_active_service_override_key']);
          }
        }
      } else if (table === 'marketplaceBooking') {
        if (row.idempotencyKey === candidate.idempotencyKey) {
          throw createUniqueConstraintError(['idempotencyKey']);
        }
        // Enforce GiST individual practitioner non-overlap exclusion constraint
        const activeStatuses = new Set([
          'PENDING_PAYMENT',
          'PAYMENT_SUBMITTED_AWAITING_VERIFICATION',
          'CONFIRMED',
          'PARTNER_ACCEPTED',
          'IN_PROGRESS',
          'SERVICE_COMPLETED_PENDING_PATIENT_CONFIRMATION',
          'UNRESPONSIVE_ESCALATED_ADMIN_REVIEW',
          'COMPLETED',
          'DISPUTED',
        ]);
        const facilityCategories = new Set([
          'LAB',
          'LABORATORY',
          'PHARMACY',
          'HOSPITAL',
          'HOSPITAL_PARTNER',
        ]);
        if (
          row.partnerProfileId === candidate.partnerProfileId &&
          !facilityCategories.has(candidate.partnerCategorySnapshot) &&
          !facilityCategories.has(row.partnerCategorySnapshot) &&
          activeStatuses.has(row.bookingStatus) &&
          activeStatuses.has(candidate.bookingStatus)
        ) {
          const sA = new Date(row.startDateTime).getTime();
          const eA = new Date(row.endDateTime).getTime();
          const sB = new Date(candidate.startDateTime).getTime();
          const eB = new Date(candidate.endDateTime).getTime();
          if (Math.max(sA, sB) < Math.min(eA, eB)) {
            throw createUniqueConstraintError([
              'MarketplaceBooking_individual_partner_no_time_overlap_excl',
            ]);
          }
        }
      } else if (table === 'cashfreePaymentOrder') {
        if (row.idempotencyKey === candidate.idempotencyKey) {
          throw createUniqueConstraintError(['idempotencyKey']);
        }
        if (row.cfOrderId === candidate.cfOrderId) {
          throw createUniqueConstraintError(['cfOrderId']);
        }
        if (row.paymentSessionId === candidate.paymentSessionId) {
          throw createUniqueConstraintError(['paymentSessionId']);
        }
        if (candidate.cfPaymentId && row.cfPaymentId === candidate.cfPaymentId) {
          throw createUniqueConstraintError(['cfPaymentId']);
        }
        if (
          row.bookingId === candidate.bookingId &&
          ['CREATED', 'PENDING'].includes(String(row.status)) &&
          ['CREATED', 'PENDING'].includes(String(candidate.status))
        ) {
          throw createUniqueConstraintError(['CashfreePaymentOrder_one_active_per_booking_key']);
        }
      } else if (table === 'bookingRescheduleReceipt') {
        if (row.rescheduleIdempotencyKey === candidate.rescheduleIdempotencyKey) {
          throw createUniqueConstraintError(['rescheduleIdempotencyKey']);
        }
      } else if (table === 'paymentLedgerEntry') {
        if (row.idempotencyKey === candidate.idempotencyKey) {
          throw createUniqueConstraintError(['idempotencyKey']);
        }
        if (
          candidate.externalReferenceUtr &&
          row.externalReferenceUtr &&
          row.externalReferenceUtr === candidate.externalReferenceUtr
        ) {
          throw createUniqueConstraintError(['externalReferenceUtr']);
        }
        if (
          candidate.gatewayReference &&
          row.gatewayReference &&
          row.gatewayReference === candidate.gatewayReference
        ) {
          throw createUniqueConstraintError(['gatewayReference']);
        }
        if (
          candidate.gatewayEventId &&
          row.gatewayEventId &&
          row.gatewayEventId === candidate.gatewayEventId
        ) {
          throw createUniqueConstraintError(['gatewayEventId']);
        }
        if (
          candidate.entryType === 'COLLECTION_CREDIT' &&
          candidate.verificationStatus === 'VERIFIED' &&
          row.bookingId === candidate.bookingId &&
          row.entryType === 'COLLECTION_CREDIT' &&
          row.verificationStatus === 'VERIFIED'
        ) {
          throw createUniqueConstraintError([
            'PaymentLedgerEntry_one_verified_collection_per_booking_key',
          ]);
        }
      } else if (table === 'paymentWebhookEventReceipt') {
        if (
          candidate.paymentLedgerEntryId &&
          row.paymentLedgerEntryId &&
          row.paymentLedgerEntryId === candidate.paymentLedgerEntryId
        ) {
          throw createUniqueConstraintError(['paymentLedgerEntryId']);
        }
        if (
          row.providerCode === candidate.providerCode &&
          row.providerEventId === candidate.providerEventId
        ) {
          throw createUniqueConstraintError(['providerCode', 'providerEventId']);
        }
        if (
          row.providerCode === candidate.providerCode &&
          row.payloadSha256 === candidate.payloadSha256
        ) {
          throw createUniqueConstraintError(['providerCode', 'payloadSha256']);
        }
      } else if (table === 'platformRefundReserveLedger') {
        if (
          candidate.referenceRecoveryDeductionId &&
          row.referenceRecoveryDeductionId &&
          row.referenceRecoveryDeductionId === candidate.referenceRecoveryDeductionId
        ) {
          throw createUniqueConstraintError(['referenceRecoveryDeductionId']);
        }
        if (
          candidate.bankTreasuryReferenceUtr &&
          row.bankTreasuryReferenceUtr &&
          row.bankTreasuryReferenceUtr === candidate.bankTreasuryReferenceUtr
        ) {
          throw createUniqueConstraintError(['bankTreasuryReferenceUtr']);
        }
      } else if (table === 'refundRequest') {
        if (row.idempotencyKey === candidate.idempotencyKey) {
          throw createUniqueConstraintError(['idempotencyKey']);
        }
        if (
          candidate.disbursementReferenceUtr &&
          row.disbursementReferenceUtr &&
          row.disbursementReferenceUtr === candidate.disbursementReferenceUtr
        ) {
          throw createUniqueConstraintError(['disbursementReferenceUtr']);
        }
        if (
          candidate.paymentLedgerEntryId &&
          row.paymentLedgerEntryId &&
          row.paymentLedgerEntryId === candidate.paymentLedgerEntryId
        ) {
          throw createUniqueConstraintError(['paymentLedgerEntryId']);
        }
        const activePendingStatuses = new Set([
          'REFUND_REQUESTED',
          'REFUND_PROCESSING',
          'REFUND_GATEWAY_RECONCILIATION_REQUIRED',
        ]);
        const rowIsActive = activePendingStatuses.has(row.refundStatus) || row.reserveLocked === true;
        const candIsActive =
          activePendingStatuses.has(candidate.refundStatus) || candidate.reserveLocked === true;
        if (row.bookingId === candidate.bookingId && rowIsActive && candIsActive) {
          throw createUniqueConstraintError(['RefundRequest_one_active_pending_per_booking_key']);
        }
      } else if (table === 'partnerSettlementLedger') {
        if (row.bookingId === candidate.bookingId) {
          throw createUniqueConstraintError(['bookingId']);
        }
      } else if (table === 'partnerPayoutRequest') {
        if (row.idempotencyKey === candidate.idempotencyKey) {
          throw createUniqueConstraintError(['idempotencyKey']);
        }
        if (
          candidate.bankReferenceUtr &&
          row.bankReferenceUtr &&
          row.bankReferenceUtr === candidate.bankReferenceUtr
        ) {
          throw createUniqueConstraintError(['bankReferenceUtr']);
        }
      } else if (table === 'partnerRecoveryLedger') {
        if (row.refundRequestId === candidate.refundRequestId) {
          throw createUniqueConstraintError(['refundRequestId']);
        }
      } else if (table === 'partnerRecoveryDeduction') {
        if (
          candidate.directRepaymentUtr &&
          row.directRepaymentUtr &&
          row.directRepaymentUtr === candidate.directRepaymentUtr
        ) {
          throw createUniqueConstraintError(['directRepaymentUtr']);
        }
        if (
          candidate.payoutRequestId &&
          row.payoutRequestId &&
          row.recoveryLedgerId === candidate.recoveryLedgerId &&
          row.payoutRequestId === candidate.payoutRequestId
        ) {
          throw createUniqueConstraintError(['recoveryLedgerId', 'payoutRequestId']);
        }
      }
    }

    // Enforce CHECK constraints matching migration.sql
    if (table === 'partnerAvailabilitySlot') {
      if (
        candidate.bookedCount < 0 ||
        candidate.bookedCount > candidate.maxConcurrentCapacity ||
        candidate.maxConcurrentCapacity < 1 ||
        candidate.maxConcurrentCapacity > 50
      ) {
        throw createCheckConstraintError('PartnerAvailabilitySlot_capacity_chk');
      }
    }
    if (table === 'marketplaceBooking') {
      if (
        candidate.quotedBasePricePaise + candidate.quotedHomeVisitFeePaise !==
          candidate.grossTotalAmountPaise ||
        candidate.platformCommissionPaise + candidate.partnerNetPayablePaise !==
          candidate.grossTotalAmountPaise
      ) {
        throw createCheckConstraintError('MarketplaceBooking_total_conservation_chk');
      }
    }
  }

  private enforceMarketplaceDeleteRestrict(table: MarketplaceTableKey, id: string): void {
    const checkRef = (childTable: MarketplaceTableKey, field: string) => {
      for (const row of this.marketplaceStores[childTable].values()) {
        if (row[field] === id) {
          throw createForeignKeyConstraintError(`${childTable}.${field}`);
        }
      }
    };

    if (table === 'partnerProfile') {
      checkRef('partnerPayoutAccount', 'partnerProfileId');
      checkRef('partnerServiceCatalog', 'partnerProfileId');
      checkRef('partnerAvailabilitySlot', 'partnerProfileId');
      checkRef('platformCommissionConfig', 'partnerProfileId');
      checkRef('marketplaceBooking', 'partnerProfileId');
      checkRef('partnerSettlementLedger', 'partnerProfileId');
      checkRef('partnerPayoutRequest', 'partnerProfileId');
      checkRef('partnerRecoveryLedger', 'partnerProfileId');
    } else if (table === 'partnerPayoutAccount') {
      checkRef('partnerPayoutRequest', 'payoutAccountId');
    } else if (table === 'partnerServiceCatalog') {
      checkRef('partnerServicePriceHistory', 'serviceCatalogId');
      checkRef('partnerAvailabilitySlot', 'serviceCatalogId');
      checkRef('platformCommissionConfig', 'serviceCatalogId');
      checkRef('marketplaceBooking', 'serviceCatalogId');
    } else if (table === 'partnerAvailabilitySlot') {
      checkRef('marketplaceBooking', 'availabilitySlotId');
      checkRef('bookingRescheduleReceipt', 'oldAvailabilitySlotId');
      checkRef('bookingRescheduleReceipt', 'newAvailabilitySlotId');
    } else if (table === 'platformCommissionConfig') {
      checkRef('marketplaceBooking', 'appliedCommissionConfigId');
    } else if (table === 'marketplaceBooking') {
      checkRef('cashfreePaymentOrder', 'bookingId');
      checkRef('bookingRescheduleReceipt', 'bookingId');
      checkRef('paymentLedgerEntry', 'bookingId');
      checkRef('paymentWebhookEventReceipt', 'bookingId');
      checkRef('refundRequest', 'bookingId');
      checkRef('partnerSettlementLedger', 'bookingId');
      checkRef('serviceDisputeTicket', 'bookingId');
      checkRef('partnerRecoveryLedger', 'bookingId');
    } else if (table === 'paymentLedgerEntry') {
      checkRef('paymentWebhookEventReceipt', 'paymentLedgerEntryId');
      checkRef('refundRequest', 'paymentLedgerEntryId');
    } else if (table === 'platformRefundReserveAccount') {
      checkRef('platformRefundReserveLedger', 'reserveAccountId');
    } else if (table === 'refundRequest') {
      checkRef('platformRefundReserveLedger', 'referenceRefundRequestId');
      checkRef('partnerRecoveryLedger', 'refundRequestId');
    } else if (table === 'partnerPayoutRequest') {
      checkRef('partnerSettlementLedger', 'payoutRequestId');
      checkRef('partnerRecoveryLedger', 'originalPayoutRequestId');
      checkRef('partnerRecoveryDeduction', 'payoutRequestId');
    } else if (table === 'partnerRecoveryLedger') {
      checkRef('partnerRecoveryDeduction', 'recoveryLedgerId');
    } else if (table === 'partnerRecoveryDeduction') {
      checkRef('platformRefundReserveLedger', 'referenceRecoveryDeductionId');
    }
  }

  private createMarketplaceDelegate(table: MarketplaceTableKey) {
    return {
      findUnique: async ({ where }: { where: Record<string, unknown> }) => {
        const store = this.marketplaceStores[table];
        if (typeof where.id === 'string') {
          const found = store.get(where.id);
          return found ? { ...found } : null;
        }
        for (const item of store.values()) {
          let match = true;
          for (const [k, v] of Object.entries(where)) {
            if (v && typeof v === 'object' && !(v instanceof Date)) {
              for (const [subK, subV] of Object.entries(v as Record<string, unknown>)) {
                if (item[subK] !== subV) {
                  match = false;
                  break;
                }
              }
            } else if (item[k] !== v) {
              match = false;
              break;
            }
          }
          if (match) return { ...item };
        }
        return null;
      },

      findFirst: async (args?: {
        where?: Record<string, unknown>;
        orderBy?: Record<string, 'asc' | 'desc'> | Array<Record<string, 'asc' | 'desc'>>;
      }) => {
        const store = this.marketplaceStores[table];
        let items = Array.from(store.values()).filter((item) =>
          matchesWhereClause(item, args?.where)
        );
        items = sortItems(items, args?.orderBy);
        return items.length > 0 ? { ...items[0] } : null;
      },

      findMany: async (args?: {
        where?: Record<string, unknown>;
        orderBy?: Record<string, 'asc' | 'desc'> | Array<Record<string, 'asc' | 'desc'>>;
        take?: number;
        skip?: number;
      }) => {
        const store = this.marketplaceStores[table];
        let items = Array.from(store.values()).filter((item) =>
          matchesWhereClause(item, args?.where)
        );
        items = sortItems(items, args?.orderBy);
        const start = args?.skip ?? 0;
        const end = args?.take !== undefined ? start + args.take : undefined;
        return items.slice(start, end).map((item) => ({ ...item }));
      },

      create: async ({ data }: { data: Record<string, unknown> }) => {
        const store = this.marketplaceStores[table];
        const now = new Date();
        const id = (data.id as string) || crypto.randomUUID();
        if (store.has(id)) {
          throw createUniqueConstraintError(['id']);
        }
        const tableDefaults: Record<string, any> =
          table === 'platformCommissionConfig'
            ? {
                isActive: true,
                effectiveFrom: now,
                effectiveTo: null,
              }
            : table === 'refreshToken'
              ? { lastUsedAt: null, consumedAt: null, revokedAt: null, replacedByTokenId: null }
              : table === 'marketplaceBooking'
            ? {
                refundedGrossAmountPaise: 0,
                refundedServiceGrossPaise: 0,
                refundedHomeVisitGrossPaise: 0,
                refundedCommissionPaise: 0,
                refundedPartnerAmountPaise: 0,
                otpFailedAttempts: 0,
                continuityHandoverRequired: false,
                version: 1,
              }
            : table === 'partnerAvailabilitySlot'
              ? {
                  bookedCount: 0,
                  maxConcurrentCapacity: 1,
                  isBlocked: false,
                  version: 1,
                }
              : table === 'refundRequest'
                ? {
                    approvedAmountPaise: 0,
                    serviceGrossRefundedPaise: 0,
                    homeVisitGrossRefundedPaise: 0,
                    commissionReversedPaise: 0,
                    partnerPayableReducedPaise: 0,
                    reserveLockedPaise: 0,
                    reserveLocked: false,
                    version: 1,
                  }
                : table === 'partnerSettlementLedger'
                  ? {
                      refundDeductionPaise: 0,
                      version: 1,
                    }
                  : table === 'partnerRecoveryLedger'
                    ? {
                        recoveredAmountPaise: 0,
                        version: 1,
                      }
                    : {};
        const record: Record<string, any> = {
          ...tableDefaults,
          ...data,
          id,
          createdAt: (data.createdAt as Date) ?? now,
          updatedAt: (data.updatedAt as Date) ?? now,
        };
        this.enforceMarketplaceConstraints(table, record);
        store.set(id, record);
        return { ...record };
      },

      update: async ({
        where,
        data,
      }: {
        where: Record<string, unknown>;
        data: Record<string, unknown>;
      }) => {
        const store = this.marketplaceStores[table];
        let existing: Record<string, any> | undefined;
        if (typeof where.id === 'string') {
          existing = store.get(where.id);
        } else {
          for (const item of store.values()) {
            if (matchesWhereClause(item, where)) {
              existing = item;
              break;
            }
          }
        }
        if (!existing) {
          throw createNotFoundError(table);
        }
        const resolvedPatch: Record<string, any> = {};
        for (const [k, v] of Object.entries(data)) {
          if (v === undefined) continue;
          if (
            v &&
            typeof v === 'object' &&
            !(v instanceof Date) &&
            ('increment' in (v as Record<string, unknown>) ||
              'decrement' in (v as Record<string, unknown>))
          ) {
            const op = v as { increment?: number; decrement?: number };
            const currentVal = typeof existing[k] === 'number' ? existing[k] : 0;
            if (typeof op.increment === 'number') {
              resolvedPatch[k] = currentVal + op.increment;
            } else if (typeof op.decrement === 'number') {
              resolvedPatch[k] = currentVal - op.decrement;
            }
          } else {
            resolvedPatch[k] = v;
          }
        }
        const updated: Record<string, any> = {
          ...existing,
          ...resolvedPatch,
          updatedAt: new Date(),
        };
        this.enforceMarketplaceConstraints(table, updated, existing.id);
        store.set(existing.id, updated);
        return { ...updated };
      },

      updateMany: async ({
        where,
        data,
      }: {
        where?: Record<string, unknown>;
        data: Record<string, unknown>;
      }) => {
        const store = this.marketplaceStores[table];
        let count = 0;
        for (const [id, item] of store.entries()) {
          if (matchesWhereClause(item, where)) {
            const resolvedPatch: Record<string, any> = {};
            for (const [k, v] of Object.entries(data)) {
              if (v === undefined) continue;
              if (
                v &&
                typeof v === 'object' &&
                !(v instanceof Date) &&
                ('increment' in (v as Record<string, unknown>) ||
                  'decrement' in (v as Record<string, unknown>))
              ) {
                const op = v as { increment?: number; decrement?: number };
                const currentVal = typeof item[k] === 'number' ? item[k] : 0;
                if (typeof op.increment === 'number') {
                  resolvedPatch[k] = currentVal + op.increment;
                } else if (typeof op.decrement === 'number') {
                  resolvedPatch[k] = currentVal - op.decrement;
                }
              } else {
                resolvedPatch[k] = v;
              }
            }
            const updated: Record<string, any> = {
              ...item,
              ...resolvedPatch,
              updatedAt: new Date(),
            };
            this.enforceMarketplaceConstraints(table, updated, id);
            store.set(id, updated);
            count++;
          }
        }
        return { count };
      },

      delete: async ({ where }: { where: Record<string, unknown> }) => {
        const store = this.marketplaceStores[table];
        const id = where.id as string;
        const existing = store.get(id);
        if (!existing) {
          throw createNotFoundError(table);
        }
        this.enforceMarketplaceDeleteRestrict(table, id);
        store.delete(id);
        return { ...existing };
      },

      deleteMany: async (args?: { where?: Record<string, unknown> }) => {
        const store = this.marketplaceStores[table];
        const matchingRows = Array.from(store.entries()).filter(([, item]) =>
          matchesWhereClause(item, args?.where)
        );
        // Preflight every FK restriction before mutating, matching Prisma's atomic deleteMany behavior.
        for (const [id] of matchingRows) {
          this.enforceMarketplaceDeleteRestrict(table, id);
        }
        for (const [id] of matchingRows) {
          store.delete(id);
        }
        return { count: matchingRows.length };
      },

      count: async (args?: { where?: Record<string, unknown> }) => {
        const store = this.marketplaceStores[table];
        return Array.from(store.values()).filter((item) =>
          matchesWhereClause(item, args?.where)
        ).length;
      },
    };
  }

  refreshToken = this.createMarketplaceDelegate('refreshToken');
  partnerProfile = this.createMarketplaceDelegate('partnerProfile');
  partnerCredentialDocument = this.createMarketplaceDelegate('partnerCredentialDocument');
  partnerCredentialReview = this.createMarketplaceDelegate('partnerCredentialReview');
  partnerPayoutAccount = this.createMarketplaceDelegate('partnerPayoutAccount');
  partnerServiceCatalog = this.createMarketplaceDelegate('partnerServiceCatalog');
  partnerLabTestSelection = this.createMarketplaceDelegate('partnerLabTestSelection');
  partnerServicePriceHistory = this.createMarketplaceDelegate('partnerServicePriceHistory');
  partnerAvailabilitySlot = this.createMarketplaceDelegate('partnerAvailabilitySlot');
  platformCommissionConfig = this.createMarketplaceDelegate('platformCommissionConfig');
  marketplaceBooking = this.createMarketplaceDelegate('marketplaceBooking');
  cashfreePaymentOrder = this.createMarketplaceDelegate('cashfreePaymentOrder');
  bookingRescheduleReceipt = this.createMarketplaceDelegate('bookingRescheduleReceipt');
  paymentLedgerEntry = this.createMarketplaceDelegate('paymentLedgerEntry');
  paymentWebhookEventReceipt = this.createMarketplaceDelegate('paymentWebhookEventReceipt');
  platformRefundReserveAccount = this.createMarketplaceDelegate('platformRefundReserveAccount');
  platformRefundReserveLedger = this.createMarketplaceDelegate('platformRefundReserveLedger');
  refundRequest = this.createMarketplaceDelegate('refundRequest');
  partnerSettlementLedger = this.createMarketplaceDelegate('partnerSettlementLedger');
  partnerPayoutRequest = this.createMarketplaceDelegate('partnerPayoutRequest');
  serviceDisputeTicket = this.createMarketplaceDelegate('serviceDisputeTicket');
  partnerRecoveryLedger = this.createMarketplaceDelegate('partnerRecoveryLedger');
  partnerRecoveryDeduction = this.createMarketplaceDelegate('partnerRecoveryDeduction');
  googleDriveStorageConfig = this.createMarketplaceDelegate('googleDriveStorageConfig');
  googleDriveOAuthStateNonce = this.createMarketplaceDelegate('googleDriveOAuthStateNonce');
  medicalDocument = this.createMarketplaceDelegate('medicalDocument');
  medicalDocumentShare = this.createMarketplaceDelegate('medicalDocumentShare');
  medicalDocumentAccessLog = this.createMarketplaceDelegate('medicalDocumentAccessLog');
  labSampleTracking = this.createMarketplaceDelegate('labSampleTracking');

  private txQueue: Promise<unknown> = Promise.resolve();

  async $transaction<T>(fn: (tx: DatabaseClient) => Promise<T>): Promise<T> {
    const runAtomic = async (): Promise<T> => {
      // Take shallow snapshots of all maps/arrays for atomic rollback on failure
      const snapUsers = new Map(this.usersById);
      const snapRevoked = new Map(this.revokedTokensByJti);
      const snapPatients = new Map(this.patientsById);
      const snapConsents = new Map(this.consentsByKey);
      const snapBookings = new Map(this.bookingsById);
      const snapAvailabilities = new Map(this.availabilitiesById);
      const snapAssignments = new Map(this.assignmentsById);
      const snapAttendances = new Map(this.attendancesByAssignmentId);
      const snapTasks = new Map(this.tasksById);
      const snapAudits = [...this.auditLogs];
      const snapGoogleDriveOAuthStates = new Map(this.googleDriveOAuthStates);
      const snapGoogleDriveStorageConfigs = new Map(this.googleDriveStorageConfigs);
      const snapMarketplace: Partial<Record<MarketplaceTableKey, Map<string, Record<string, any>>>> =
        {};
      for (const key of MARKETPLACE_TABLE_KEYS) {
        snapMarketplace[key] = new Map(this.marketplaceStores[key]);
      }

      try {
        return await fn(this);
      } catch (err) {
        this.usersById = snapUsers;
        this.revokedTokensByJti = snapRevoked;
        this.patientsById = snapPatients;
        this.consentsByKey = snapConsents;
        this.bookingsById = snapBookings;
        this.availabilitiesById = snapAvailabilities;
        this.assignmentsById = snapAssignments;
        this.attendancesByAssignmentId = snapAttendances;
        this.tasksById = snapTasks;
        this.auditLogs = snapAudits;
        this.googleDriveOAuthStates = snapGoogleDriveOAuthStates;
        this.googleDriveStorageConfigs = snapGoogleDriveStorageConfigs;
        for (const key of MARKETPLACE_TABLE_KEYS) {
          this.marketplaceStores[key] = snapMarketplace[key]!;
        }
        throw err;
      }
    };

    const nextTx = this.txQueue.then(runAtomic, runAtomic);
    this.txQueue = nextTx.then(
      () => undefined,
      () => undefined
    );
    return nextTx;
  }
}

export const testPrismaAdapter = new InMemoryPrismaAdapter();

