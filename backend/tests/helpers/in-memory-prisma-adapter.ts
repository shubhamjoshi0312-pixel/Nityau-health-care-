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

function createNotFoundError(entityName: string): Error {
  const err: any = new Error(`${entityName} record not found`);
  err.code = 'P2025';
  return err;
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
      const updated: UserEntity = {
        ...existing,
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
        (c) => c.patientUserId === where.patientUserId
      );
      return results.map((r) => ({ ...r }));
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
