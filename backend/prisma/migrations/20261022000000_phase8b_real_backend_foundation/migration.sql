-- =============================================================================
-- NityaAyu Healthcare — Phase 8B Non-Destructive PostgreSQL Migration
-- =============================================================================
-- Creates or extends clinical identity, authentication, consent, home-care
-- booking, staff availability, assignment, attendance, care task, and audit
-- tables without dropping existing data.

-- 1. Enums
DO $$ BEGIN
    CREATE TYPE "Gender" AS ENUM ('MALE', 'FEMALE', 'OTHER', 'NOT_SPECIFIED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "BloodGroup" AS ENUM (
        'A_POSITIVE', 'A_NEGATIVE', 'B_POSITIVE', 'B_NEGATIVE',
        'AB_POSITIVE', 'AB_NEGATIVE', 'O_POSITIVE', 'O_NEGATIVE',
        'UNKNOWN', 'NOT_SPECIFIED'
    );
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "HomeCareServiceType" AS ENUM (
        'STAFF_NURSE', 'GDA', 'CRITICAL_CARE_NURSE', 'ICU_NURSE', 'PHYSIOTHERAPY'
    );
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "HomeCareShiftType" AS ENUM ('MORNING', 'AFTERNOON', 'NIGHT');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "HomeCareBookingStatus" AS ENUM (
        'PENDING_ASSIGNMENT', 'ASSIGNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'
    );
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "StaffAvailabilityStatus" AS ENUM ('AVAILABLE', 'ASSIGNED', 'CANCELLED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "HomeCareAssignmentStatus" AS ENUM (
        'OFFERED', 'ACCEPTED', 'REJECTED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'
    );
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "ShiftAttendanceStatus" AS ENUM ('PENDING_START', 'IN_PROGRESS', 'COMPLETED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "CareTaskStatus" AS ENUM ('PENDING', 'IN_PROGRESS', 'COMPLETED', 'SKIPPED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "ConsentPurpose" AS ENUM (
        'HOME_CARE_CLINICAL_DELIVERY',
        'EMERGENCY_CONTACT_DISCLOSURE',
        'CARE_RECORD_PROCESSING'
    );
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "AuditAction" AS ENUM (
        'USER_REGISTERED',
        'USER_LOGIN_SUCCESS',
        'USER_LOGIN_FAILED',
        'USER_LOGOUT',
        'PATIENT_PROFILE_CREATED',
        'PATIENT_PROFILE_UPDATED',
        'PATIENT_CONSENT_GRANTED',
        'PATIENT_CONSENT_REVOKED',
        'HOMECARE_BOOKING_CREATED',
        'HOMECARE_BOOKING_CANCELLED',
        'STAFF_AVAILABILITY_CREATED',
        'HOMECARE_MATCHING_QUERIED',
        'HOMECARE_ASSIGNMENT_CREATED',
        'HOMECARE_ASSIGNMENT_ACCEPTED',
        'HOMECARE_ASSIGNMENT_REJECTED',
        'HOMECARE_SHIFT_STARTED',
        'HOMECARE_SHIFT_COMPLETED',
        'HOMECARE_TASK_CREATED',
        'HOMECARE_TASK_MUTATED',
        'UNAUTHORIZED_ACCESS_BLOCKED'
    );
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- Ensure any newly added AuditAction values exist if enum was created earlier
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'USER_REGISTERED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'USER_LOGIN_SUCCESS';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'USER_LOGIN_FAILED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'USER_LOGOUT';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PATIENT_CONSENT_GRANTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PATIENT_CONSENT_REVOKED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'HOMECARE_BOOKING_CANCELLED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'STAFF_AVAILABILITY_CREATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'HOMECARE_MATCHING_QUERIED';

-- 2. User Table & Non-Destructive Auth Columns
CREATE TABLE IF NOT EXISTS "User" (
    "id" TEXT NOT NULL,
    "mobile" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL DEFAULT '',
    "passwordSalt" TEXT NOT NULL DEFAULT '',
    "role" TEXT NOT NULL,
    "fullName" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "passwordHash" TEXT NOT NULL DEFAULT '';
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "passwordSalt" TEXT NOT NULL DEFAULT '';
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "fullName" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "lastLoginAt" TIMESTAMP(3);

CREATE UNIQUE INDEX IF NOT EXISTS "User_mobile_key" ON "User"("mobile");
CREATE INDEX IF NOT EXISTS "User_role_isActive_idx" ON "User"("role", "isActive");

-- 3. RevokedToken Table
CREATE TABLE IF NOT EXISTS "RevokedToken" (
    "id" TEXT NOT NULL,
    "jti" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reason" TEXT,
    CONSTRAINT "RevokedToken_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "RevokedToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "RevokedToken_jti_key" ON "RevokedToken"("jti");
CREATE INDEX IF NOT EXISTS "RevokedToken_userId_idx" ON "RevokedToken"("userId");
CREATE INDEX IF NOT EXISTS "RevokedToken_expiresAt_idx" ON "RevokedToken"("expiresAt");

-- 4. Patient Table
CREATE TABLE IF NOT EXISTS "Patient" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "firstName" TEXT,
    "middleName" TEXT,
    "lastName" TEXT,
    "fullName" TEXT NOT NULL,
    "dateOfBirth" TIMESTAMP(3),
    "gender" "Gender" NOT NULL DEFAULT 'NOT_SPECIFIED',
    "bloodGroup" "BloodGroup" NOT NULL DEFAULT 'NOT_SPECIFIED',
    "profilePhotoUrl" TEXT,
    "addressLine1" TEXT,
    "addressLine2" TEXT,
    "city" TEXT,
    "state" TEXT,
    "pincode" TEXT,
    "emergencyContactsJson" TEXT,
    "allergiesJson" TEXT,
    "importantMedicalInfoJson" TEXT,
    "preferredLanguage" TEXT NOT NULL DEFAULT 'en',
    "profileCompletionPercentage" INTEGER NOT NULL DEFAULT 0,
    "abhaLinked" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Patient_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Patient_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "Patient_patientId_key" ON "Patient"("patientId");
CREATE UNIQUE INDEX IF NOT EXISTS "Patient_userId_key" ON "Patient"("userId");
CREATE INDEX IF NOT EXISTS "Patient_city_pincode_idx" ON "Patient"("city", "pincode");

-- 5. PatientConsent Table
CREATE TABLE IF NOT EXISTS "PatientConsent" (
    "id" TEXT NOT NULL,
    "patientUserId" TEXT NOT NULL,
    "patientProfileId" TEXT,
    "purpose" "ConsentPurpose" NOT NULL,
    "isGranted" BOOLEAN NOT NULL,
    "consentVersion" TEXT NOT NULL DEFAULT '1.0',
    "grantedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PatientConsent_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PatientConsent_patientUserId_fkey" FOREIGN KEY ("patientUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PatientConsent_patientProfileId_fkey" FOREIGN KEY ("patientProfileId") REFERENCES "Patient"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "PatientConsent_patientUserId_purpose_key" ON "PatientConsent"("patientUserId", "purpose");
CREATE INDEX IF NOT EXISTS "PatientConsent_patientUserId_isGranted_idx" ON "PatientConsent"("patientUserId", "isGranted");

-- 6. HomeCareBooking Table
CREATE TABLE IF NOT EXISTS "HomeCareBooking" (
    "id" TEXT NOT NULL,
    "bookingReference" TEXT NOT NULL,
    "patientUserId" TEXT NOT NULL,
    "serviceType" "HomeCareServiceType" NOT NULL,
    "shiftType" "HomeCareShiftType" NOT NULL,
    "serviceDate" TEXT NOT NULL,
    "startDateTime" TIMESTAMP(3) NOT NULL,
    "endDateTime" TIMESTAMP(3) NOT NULL,
    "addressLine" TEXT NOT NULL,
    "landmark" TEXT,
    "city" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "pincode" TEXT NOT NULL,
    "patientNotes" TEXT,
    "careRequirements" TEXT,
    "status" "HomeCareBookingStatus" NOT NULL DEFAULT 'PENDING_ASSIGNMENT',
    "cancellationReason" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "HomeCareBooking_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "HomeCareBooking_patientUserId_fkey" FOREIGN KEY ("patientUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "HomeCareBooking_bookingReference_key" ON "HomeCareBooking"("bookingReference");
CREATE INDEX IF NOT EXISTS "HomeCareBooking_patientUserId_status_idx" ON "HomeCareBooking"("patientUserId", "status");
CREATE INDEX IF NOT EXISTS "HomeCareBooking_serviceDate_serviceType_shiftType_status_idx" ON "HomeCareBooking"("serviceDate", "serviceType", "shiftType", "status");
CREATE INDEX IF NOT EXISTS "HomeCareBooking_pincode_idx" ON "HomeCareBooking"("pincode");

-- 7. StaffAvailability Table
CREATE TABLE IF NOT EXISTS "StaffAvailability" (
    "id" TEXT NOT NULL,
    "staffUserId" TEXT NOT NULL,
    "professionalId" TEXT NOT NULL,
    "serviceType" "HomeCareServiceType" NOT NULL,
    "shiftType" "HomeCareShiftType" NOT NULL,
    "serviceDate" TEXT NOT NULL,
    "startDateTime" TIMESTAMP(3) NOT NULL,
    "endDateTime" TIMESTAMP(3) NOT NULL,
    "status" "StaffAvailabilityStatus" NOT NULL DEFAULT 'AVAILABLE',
    "cancellationReason" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StaffAvailability_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "StaffAvailability_staffUserId_fkey" FOREIGN KEY ("staffUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "StaffAvailability_staffUserId_serviceDate_shiftType_key" ON "StaffAvailability"("staffUserId", "serviceDate", "shiftType");
CREATE INDEX IF NOT EXISTS "StaffAvailability_serviceDate_serviceType_shiftType_status_idx" ON "StaffAvailability"("serviceDate", "serviceType", "shiftType", "status");
CREATE INDEX IF NOT EXISTS "StaffAvailability_staffUserId_status_idx" ON "StaffAvailability"("staffUserId", "status");

-- 8. HomeCareAssignment Table
CREATE TABLE IF NOT EXISTS "HomeCareAssignment" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "staffUserId" TEXT NOT NULL,
    "availabilityId" TEXT NOT NULL,
    "assignedByUserId" TEXT,
    "status" "HomeCareAssignmentStatus" NOT NULL DEFAULT 'OFFERED',
    "rejectionReason" TEXT,
    "acceptedAt" TIMESTAMP(3),
    "rejectedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "HomeCareAssignment_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "HomeCareAssignment_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "HomeCareBooking"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "HomeCareAssignment_staffUserId_fkey" FOREIGN KEY ("staffUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "HomeCareAssignment_availabilityId_fkey" FOREIGN KEY ("availabilityId") REFERENCES "StaffAvailability"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "HomeCareAssignment_assignedByUserId_fkey" FOREIGN KEY ("assignedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "HomeCareAssignment_bookingId_staffUserId_key" ON "HomeCareAssignment"("bookingId", "staffUserId");
CREATE INDEX IF NOT EXISTS "HomeCareAssignment_staffUserId_status_idx" ON "HomeCareAssignment"("staffUserId", "status");
CREATE INDEX IF NOT EXISTS "HomeCareAssignment_bookingId_status_idx" ON "HomeCareAssignment"("bookingId", "status");

-- 9. HomeCareAttendance Table
CREATE TABLE IF NOT EXISTS "HomeCareAttendance" (
    "id" TEXT NOT NULL,
    "assignmentId" TEXT NOT NULL,
    "staffUserId" TEXT NOT NULL,
    "status" "ShiftAttendanceStatus" NOT NULL DEFAULT 'PENDING_START',
    "startOtpHash" TEXT,
    "startOtpExpiresAt" TIMESTAMP(3),
    "endOtpHash" TEXT,
    "endOtpExpiresAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "HomeCareAttendance_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "HomeCareAttendance_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "HomeCareAssignment"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "HomeCareAttendance_staffUserId_fkey" FOREIGN KEY ("staffUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "HomeCareAttendance_assignmentId_key" ON "HomeCareAttendance"("assignmentId");
CREATE INDEX IF NOT EXISTS "HomeCareAttendance_staffUserId_status_idx" ON "HomeCareAttendance"("staffUserId", "status");

-- 10. HomeCareCareTask Table
CREATE TABLE IF NOT EXISTS "HomeCareCareTask" (
    "id" TEXT NOT NULL,
    "assignmentId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT,
    "status" "CareTaskStatus" NOT NULL DEFAULT 'PENDING',
    "completionNotes" TEXT,
    "skippedReason" TEXT,
    "completedByUserId" TEXT,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "HomeCareCareTask_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "HomeCareCareTask_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "HomeCareAssignment"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "HomeCareCareTask_completedByUserId_fkey" FOREIGN KEY ("completedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "HomeCareCareTask_assignmentId_status_idx" ON "HomeCareCareTask"("assignmentId", "status");

-- 11. AuditLog Table
CREATE TABLE IF NOT EXISTS "AuditLog" (
    "id" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "action" "AuditAction" NOT NULL,
    "resourceType" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "detailsJson" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "AuditLog_actorId_createdAt_idx" ON "AuditLog"("actorId", "createdAt");
CREATE INDEX IF NOT EXISTS "AuditLog_resourceType_resourceId_idx" ON "AuditLog"("resourceType", "resourceId");
CREATE INDEX IF NOT EXISTS "AuditLog_action_createdAt_idx" ON "AuditLog"("action", "createdAt");
