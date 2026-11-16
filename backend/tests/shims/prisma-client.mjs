import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendRequire = createRequire(new URL('../../package.json', import.meta.url));
const generatedPrismaIndex = path.resolve(
  __dirname,
  '..',
  '..',
  'node_modules',
  '.prisma',
  'client',
  'index.js'
);

const realPrismaModule = fs.existsSync(generatedPrismaIndex)
  ? backendRequire('@prisma/client')
  : null;

export const Gender = realPrismaModule?.Gender ?? {
  MALE: 'MALE',
  FEMALE: 'FEMALE',
  OTHER: 'OTHER',
  NOT_SPECIFIED: 'NOT_SPECIFIED',
};

export const BloodGroup = realPrismaModule?.BloodGroup ?? {
  A_POSITIVE: 'A_POSITIVE',
  A_NEGATIVE: 'A_NEGATIVE',
  B_POSITIVE: 'B_POSITIVE',
  B_NEGATIVE: 'B_NEGATIVE',
  AB_POSITIVE: 'AB_POSITIVE',
  AB_NEGATIVE: 'AB_NEGATIVE',
  O_POSITIVE: 'O_POSITIVE',
  O_NEGATIVE: 'O_NEGATIVE',
  UNKNOWN: 'UNKNOWN',
  NOT_SPECIFIED: 'NOT_SPECIFIED',
};

export const HomeCareServiceType = realPrismaModule?.HomeCareServiceType ?? {
  STAFF_NURSE: 'STAFF_NURSE',
  GDA: 'GDA',
  CRITICAL_CARE_NURSE: 'CRITICAL_CARE_NURSE',
  ICU_NURSE: 'ICU_NURSE',
  PHYSIOTHERAPY: 'PHYSIOTHERAPY',
};

export const HomeCareShiftType = realPrismaModule?.HomeCareShiftType ?? {
  MORNING: 'MORNING',
  AFTERNOON: 'AFTERNOON',
  NIGHT: 'NIGHT',
};

export const HomeCareBookingStatus = realPrismaModule?.HomeCareBookingStatus ?? {
  PENDING_ASSIGNMENT: 'PENDING_ASSIGNMENT',
  ASSIGNED: 'ASSIGNED',
  IN_PROGRESS: 'IN_PROGRESS',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
};

export const StaffAvailabilityStatus = realPrismaModule?.StaffAvailabilityStatus ?? {
  AVAILABLE: 'AVAILABLE',
  ASSIGNED: 'ASSIGNED',
  CANCELLED: 'CANCELLED',
};

export const HomeCareAssignmentStatus = realPrismaModule?.HomeCareAssignmentStatus ?? {
  OFFERED: 'OFFERED',
  ACCEPTED: 'ACCEPTED',
  REJECTED: 'REJECTED',
  IN_PROGRESS: 'IN_PROGRESS',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
};

export const ShiftAttendanceStatus = realPrismaModule?.ShiftAttendanceStatus ?? {
  PENDING_START: 'PENDING_START',
  IN_PROGRESS: 'IN_PROGRESS',
  COMPLETED: 'COMPLETED',
};

export const CareTaskStatus = realPrismaModule?.CareTaskStatus ?? {
  PENDING: 'PENDING',
  IN_PROGRESS: 'IN_PROGRESS',
  COMPLETED: 'COMPLETED',
  SKIPPED: 'SKIPPED',
};

export const ConsentPurpose = realPrismaModule?.ConsentPurpose ?? {
  HOME_CARE_CLINICAL_DELIVERY: 'HOME_CARE_CLINICAL_DELIVERY',
  EMERGENCY_CONTACT_DISCLOSURE: 'EMERGENCY_CONTACT_DISCLOSURE',
  CARE_RECORD_PROCESSING: 'CARE_RECORD_PROCESSING',
};

export const AuditAction = realPrismaModule?.AuditAction ?? {
  USER_REGISTERED: 'USER_REGISTERED',
  USER_LOGIN_SUCCESS: 'USER_LOGIN_SUCCESS',
  USER_LOGIN_FAILED: 'USER_LOGIN_FAILED',
  USER_LOGOUT: 'USER_LOGOUT',
  PATIENT_PROFILE_CREATED: 'PATIENT_PROFILE_CREATED',
  PATIENT_PROFILE_UPDATED: 'PATIENT_PROFILE_UPDATED',
  PATIENT_CONSENT_GRANTED: 'PATIENT_CONSENT_GRANTED',
  PATIENT_CONSENT_REVOKED: 'PATIENT_CONSENT_REVOKED',
  HOMECARE_BOOKING_CREATED: 'HOMECARE_BOOKING_CREATED',
  HOMECARE_BOOKING_CANCELLED: 'HOMECARE_BOOKING_CANCELLED',
  STAFF_AVAILABILITY_CREATED: 'STAFF_AVAILABILITY_CREATED',
  HOMECARE_MATCHING_QUERIED: 'HOMECARE_MATCHING_QUERIED',
  HOMECARE_ASSIGNMENT_CREATED: 'HOMECARE_ASSIGNMENT_CREATED',
  HOMECARE_ASSIGNMENT_ACCEPTED: 'HOMECARE_ASSIGNMENT_ACCEPTED',
  HOMECARE_ASSIGNMENT_REJECTED: 'HOMECARE_ASSIGNMENT_REJECTED',
  HOMECARE_SHIFT_STARTED: 'HOMECARE_SHIFT_STARTED',
  HOMECARE_SHIFT_COMPLETED: 'HOMECARE_SHIFT_COMPLETED',
  HOMECARE_TASK_CREATED: 'HOMECARE_TASK_CREATED',
  HOMECARE_TASK_MUTATED: 'HOMECARE_TASK_MUTATED',
  UNAUTHORIZED_ACCESS_BLOCKED: 'UNAUTHORIZED_ACCESS_BLOCKED',
};

class FallbackPrismaClient {
  constructor(options = {}) {
    this._options = options;
  }
  async $connect() {
    throw new Error(
      'PrismaClient cannot connect to PostgreSQL: no live PostgreSQL instance is configured in this test environment. Inject a test database adapter or configure DATABASE_URL with generated Prisma query engine.'
    );
  }
  async $disconnect() {}
}

export const PrismaClient = realPrismaModule?.PrismaClient ?? FallbackPrismaClient;
export const Prisma = realPrismaModule?.Prisma ?? {};

