-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('PATIENT', 'STAFF_NURSE', 'GDA', 'CRITICAL_CARE_NURSE', 'ICU_NURSE', 'DOCTOR', 'PHLEBOTOMIST', 'LAB', 'PHARMACY', 'DELIVERY', 'HOSPITAL', 'SUPER_ADMIN', 'FINANCE_ADMIN', 'OPERATIONS_ADMIN', 'SUPPORT_ADMIN', 'CLINICAL_ADMIN');

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'DEACTIVATED');

-- CreateEnum
CREATE TYPE "ProfessionalType" AS ENUM ('STAFF_NURSE', 'GDA', 'CRITICAL_CARE_NURSE', 'ICU_NURSE', 'DOCTOR', 'PHLEBOTOMIST');

-- CreateEnum
CREATE TYPE "VerificationStatus" AS ENUM ('PENDING', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "ServiceType" AS ENUM ('STAFF_NURSE', 'GDA', 'CRITICAL_CARE');

-- CreateEnum
CREATE TYPE "ShiftType" AS ENUM ('MORNING_6H', 'EVENING_6H', 'NIGHT_12H');

-- CreateEnum
CREATE TYPE "BookingStatus" AS ENUM ('PAYMENT_PENDING', 'PAID', 'ASSIGNING', 'ASSIGNED', 'ACCEPTED', 'ARRIVING', 'START_OTP_VERIFIED', 'IN_PROGRESS', 'COMPLETED', 'SETTLEMENT_PENDING', 'SETTLED', 'CANCELLED', 'REFUNDED', 'DISPUTED');

-- CreateEnum
CREATE TYPE "Gender" AS ENUM ('MALE', 'FEMALE', 'OTHER', 'PREFER_NOT_TO_SAY', 'NOT_SPECIFIED');

-- CreateEnum
CREATE TYPE "BloodGroup" AS ENUM ('A_POSITIVE', 'A_NEGATIVE', 'B_POSITIVE', 'B_NEGATIVE', 'AB_POSITIVE', 'AB_NEGATIVE', 'O_POSITIVE', 'O_NEGATIVE', 'UNKNOWN', 'NOT_SPECIFIED');

-- CreateEnum
CREATE TYPE "ConsentType" AS ENUM ('TERMS_OF_SERVICE', 'PRIVACY_POLICY', 'DATA_PROCESSING', 'TELEMEDICINE_CONSENT', 'EMERGENCY_CONTACT_SHARE');

-- CreateEnum
CREATE TYPE "AuditAction" AS ENUM ('LOGIN', 'LOGOUT', 'OTP_REQUESTED', 'OTP_VERIFIED', 'PATIENT_PROFILE_CREATED', 'PATIENT_PROFILE_UPDATED', 'HOME_CARE_BOOKING_CREATED', 'HOME_CARE_BOOKING_VIEWED', 'HOME_CARE_BOOKING_CANCELLED', 'STAFF_AVAILABILITY_CREATED', 'STAFF_AVAILABILITY_VIEWED', 'STAFF_AVAILABILITY_CANCELLED', 'HOME_CARE_MATCHING_PERFORMED', 'HOME_CARE_ASSIGNMENT_CREATED', 'HOME_CARE_ASSIGNMENT_ACCEPTED', 'HOME_CARE_ASSIGNMENT_REJECTED', 'HOME_CARE_START_OTP_REQUESTED', 'HOME_CARE_START_OTP_VERIFIED', 'HOME_CARE_START_OTP_FAILED', 'HOME_CARE_END_OTP_REQUESTED', 'HOME_CARE_END_OTP_VERIFIED', 'HOME_CARE_END_OTP_FAILED', 'HOME_CARE_SHIFT_STARTED', 'HOME_CARE_SHIFT_COMPLETED', 'HOME_CARE_TASK_CREATED', 'HOME_CARE_TASK_UPDATED', 'HOME_CARE_TASK_COMPLETED', 'HOME_CARE_TASK_SKIPPED', 'BOOKING_CREATED', 'BOOKING_STATUS_CHANGED', 'START_OTP_VERIFIED', 'VITALS_RECORDED', 'RECORD_ACCESSED', 'RECORD_SHARED', 'ADMIN_ACTION');

-- CreateEnum
CREATE TYPE "StaffAvailabilityStatus" AS ENUM ('AVAILABLE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "HomeCareAssignmentStatus" AS ENUM ('OFFERED', 'ACCEPTED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "HomeCareOtpPurpose" AS ENUM ('START', 'END');

-- CreateEnum
CREATE TYPE "HomeCareAttendanceStatus" AS ENUM ('PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "HomeCareServiceType" AS ENUM ('STAFF_NURSE', 'GDA_CAREGIVER', 'CRITICAL_CARE_NURSE');

-- CreateEnum
CREATE TYPE "HomeCareShiftType" AS ENUM ('MORNING', 'EVENING', 'NIGHT');

-- CreateEnum
CREATE TYPE "HomeCareBookingStatus" AS ENUM ('REQUESTED', 'PAYMENT_PENDING', 'PAID', 'ASSIGNING', 'ASSIGNED', 'ACCEPTED', 'ARRIVING', 'START_OTP_VERIFIED', 'IN_PROGRESS', 'COMPLETED', 'SETTLEMENT_PENDING', 'SETTLED', 'CANCELLED', 'REFUNDED', 'DISPUTED');

-- CreateEnum
CREATE TYPE "HomeCareTaskStatus" AS ENUM ('PENDING', 'IN_PROGRESS', 'COMPLETED', 'SKIPPED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "HomeCareTaskPriority" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "HomeCareTaskCategory" AS ENUM ('VITAL_SIGNS', 'MEDICATION', 'HYGIENE_CARE', 'MOBILITY', 'NUTRITION', 'WOUND_CARE', 'CATHETER_CARE', 'EXERCISE', 'OBSERVATION', 'OTHER');

-- CreateEnum
CREATE TYPE "HomeCareShiftSummaryStatus" AS ENUM ('SUBMITTED', 'FINALIZED');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "mobile" VARCHAR(15) NOT NULL,
    "email" VARCHAR(255),
    "role" "UserRole" NOT NULL DEFAULT 'PATIENT',
    "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patients" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "patient_id" VARCHAR(30) NOT NULL,
    "first_name" VARCHAR(50),
    "middle_name" VARCHAR(50),
    "last_name" VARCHAR(50),
    "full_name" VARCHAR(100) NOT NULL,
    "date_of_birth" DATE,
    "gender" "Gender" NOT NULL DEFAULT 'NOT_SPECIFIED',
    "blood_group" "BloodGroup" NOT NULL DEFAULT 'NOT_SPECIFIED',
    "profile_photo_url" VARCHAR(500),
    "address_line1" VARCHAR(255),
    "address_line2" VARCHAR(255),
    "city" VARCHAR(100),
    "state" VARCHAR(100),
    "pincode" VARCHAR(10),
    "emergency_contact_name" VARCHAR(100),
    "emergency_contact_phone" VARCHAR(15),
    "emergency_contact_relation" VARCHAR(50),
    "emergency_contacts_json" TEXT,
    "allergies_json" TEXT,
    "important_medical_info_json" TEXT,
    "preferred_language" VARCHAR(10) NOT NULL DEFAULT 'en',
    "profile_completion_percentage" INTEGER NOT NULL DEFAULT 0,
    "abha_linked" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "patients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "professionals" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" "ProfessionalType" NOT NULL,
    "full_name" VARCHAR(100) NOT NULL,
    "council_name" VARCHAR(100),
    "registration_number" VARCHAR(50),
    "registration_expiry" DATE,
    "experience_years" INTEGER DEFAULT 0,
    "verification_status" "VerificationStatus" NOT NULL DEFAULT 'PENDING',
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "professionals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consent_records" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "consent_type" "ConsentType" NOT NULL,
    "granted" BOOLEAN NOT NULL DEFAULT true,
    "granted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMP(3),
    "version" VARCHAR(20) NOT NULL DEFAULT '1.0',
    "source" VARCHAR(50) NOT NULL DEFAULT 'PATIENT_APP',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consent_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bookings" (
    "id" UUID NOT NULL,
    "booking_number" VARCHAR(30) NOT NULL,
    "patient_id" UUID NOT NULL,
    "service_type" "ServiceType" NOT NULL,
    "shift_type" "ShiftType" NOT NULL,
    "scheduled_date" DATE NOT NULL,
    "start_time" VARCHAR(10) NOT NULL,
    "end_time" VARCHAR(10) NOT NULL,
    "assigned_professional_id" UUID,
    "status" "BookingStatus" NOT NULL DEFAULT 'PAYMENT_PENDING',
    "start_otp_hashed" VARCHAR(255),
    "start_otp_verified_at" TIMESTAMP(3),
    "total_amount_paisa" BIGINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bookings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "home_care_bookings" (
    "id" UUID NOT NULL,
    "booking_reference" VARCHAR(30) NOT NULL,
    "patient_id" UUID NOT NULL,
    "service_type" "HomeCareServiceType" NOT NULL,
    "shift_type" "HomeCareShiftType" NOT NULL,
    "service_date" DATE NOT NULL,
    "start_date_time" TIMESTAMP(3) NOT NULL,
    "end_date_time" TIMESTAMP(3) NOT NULL,
    "address" VARCHAR(255) NOT NULL,
    "landmark" VARCHAR(150),
    "city" VARCHAR(100) NOT NULL,
    "state" VARCHAR(100) NOT NULL,
    "pincode" VARCHAR(10) NOT NULL,
    "patient_notes" VARCHAR(500),
    "care_requirements" VARCHAR(500),
    "status" "HomeCareBookingStatus" NOT NULL DEFAULT 'REQUESTED',
    "cancellation_reason" VARCHAR(300),
    "cancelled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "home_care_bookings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_availabilities" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "professional_id" UUID,
    "service_type" "HomeCareServiceType" NOT NULL,
    "shift_type" "HomeCareShiftType" NOT NULL,
    "service_date" DATE NOT NULL,
    "start_date_time" TIMESTAMP(3) NOT NULL,
    "end_date_time" TIMESTAMP(3) NOT NULL,
    "status" "StaffAvailabilityStatus" NOT NULL DEFAULT 'AVAILABLE',
    "cancellation_reason" VARCHAR(300),
    "cancelled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "staff_availabilities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "home_care_assignments" (
    "id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "staff_user_id" UUID NOT NULL,
    "availability_id" UUID,
    "status" "HomeCareAssignmentStatus" NOT NULL DEFAULT 'OFFERED',
    "assigned_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "accepted_at" TIMESTAMP(3),
    "rejected_at" TIMESTAMP(3),
    "rejection_reason" VARCHAR(300),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "home_care_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "home_care_shift_otps" (
    "id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "assignment_id" UUID NOT NULL,
    "purpose" "HomeCareOtpPurpose" NOT NULL,
    "otp_hashed" VARCHAR(255) NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 5,
    "consumed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "home_care_shift_otps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "home_care_attendances" (
    "id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "assignment_id" UUID NOT NULL,
    "staff_user_id" UUID NOT NULL,
    "scheduled_start_at" TIMESTAMP(3) NOT NULL,
    "scheduled_end_at" TIMESTAMP(3) NOT NULL,
    "actual_start_at" TIMESTAMP(3),
    "actual_end_at" TIMESTAMP(3),
    "status" "HomeCareAttendanceStatus" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "home_care_attendances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "home_care_care_tasks" (
    "id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "assignment_id" UUID,
    "attendance_id" UUID,
    "title" VARCHAR(150) NOT NULL,
    "description" TEXT,
    "category" "HomeCareTaskCategory" NOT NULL DEFAULT 'OTHER',
    "priority" "HomeCareTaskPriority" NOT NULL DEFAULT 'MEDIUM',
    "status" "HomeCareTaskStatus" NOT NULL DEFAULT 'PENDING',
    "requires_nurse" BOOLEAN NOT NULL DEFAULT false,
    "scheduled_time" VARCHAR(20),
    "started_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "completed_by_user_id" UUID,
    "completion_notes" TEXT,
    "skipped_reason" VARCHAR(300),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "home_care_care_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vital_records" (
    "id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "booking_id" UUID,
    "recorded_by_id" UUID NOT NULL,
    "systolic_bp" INTEGER,
    "diastolic_bp" INTEGER,
    "pulse_rate" INTEGER,
    "spo2_percent" INTEGER,
    "temperature_f" DECIMAL(4,1),
    "blood_glucose_mg_dl" INTEGER,
    "respiratory_rate" INTEGER,
    "notes" TEXT,
    "recorded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vital_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "actor_id" UUID,
    "action" "AuditAction" NOT NULL,
    "resource_type" VARCHAR(50) NOT NULL,
    "resource_id" VARCHAR(100),
    "ip_address" VARCHAR(45),
    "user_agent" TEXT,
    "details_json" TEXT,
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "home_care_shift_summaries" (
    "id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "assignment_id" UUID NOT NULL,
    "attendance_id" UUID NOT NULL,
    "submitted_by_user_id" UUID NOT NULL,
    "summary" TEXT NOT NULL,
    "handover_notes" TEXT,
    "service_highlights" TEXT,
    "pending_items" TEXT,
    "status" "HomeCareShiftSummaryStatus" NOT NULL DEFAULT 'SUBMITTED',
    "submitted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finalized_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "home_care_shift_summaries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_mobile_key" ON "users"("mobile");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_mobile_idx" ON "users"("mobile");

-- CreateIndex
CREATE INDEX "users_role_idx" ON "users"("role");

-- CreateIndex
CREATE INDEX "users_status_idx" ON "users"("status");

-- CreateIndex
CREATE UNIQUE INDEX "patients_user_id_key" ON "patients"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "patients_patient_id_key" ON "patients"("patient_id");

-- CreateIndex
CREATE INDEX "patients_patient_id_idx" ON "patients"("patient_id");

-- CreateIndex
CREATE INDEX "patients_pincode_idx" ON "patients"("pincode");

-- CreateIndex
CREATE UNIQUE INDEX "professionals_user_id_key" ON "professionals"("user_id");

-- CreateIndex
CREATE INDEX "professionals_type_idx" ON "professionals"("type");

-- CreateIndex
CREATE INDEX "professionals_verification_status_idx" ON "professionals"("verification_status");

-- CreateIndex
CREATE INDEX "professionals_registration_number_idx" ON "professionals"("registration_number");

-- CreateIndex
CREATE INDEX "consent_records_user_id_consent_type_idx" ON "consent_records"("user_id", "consent_type");

-- CreateIndex
CREATE UNIQUE INDEX "bookings_booking_number_key" ON "bookings"("booking_number");

-- CreateIndex
CREATE INDEX "bookings_patient_id_idx" ON "bookings"("patient_id");

-- CreateIndex
CREATE INDEX "bookings_assigned_professional_id_idx" ON "bookings"("assigned_professional_id");

-- CreateIndex
CREATE INDEX "bookings_status_idx" ON "bookings"("status");

-- CreateIndex
CREATE INDEX "bookings_scheduled_date_idx" ON "bookings"("scheduled_date");

-- CreateIndex
CREATE UNIQUE INDEX "home_care_bookings_booking_reference_key" ON "home_care_bookings"("booking_reference");

-- CreateIndex
CREATE INDEX "home_care_bookings_patient_id_idx" ON "home_care_bookings"("patient_id");

-- CreateIndex
CREATE INDEX "home_care_bookings_status_idx" ON "home_care_bookings"("status");

-- CreateIndex
CREATE INDEX "home_care_bookings_service_date_idx" ON "home_care_bookings"("service_date");

-- CreateIndex
CREATE INDEX "home_care_bookings_booking_reference_idx" ON "home_care_bookings"("booking_reference");

-- CreateIndex
CREATE INDEX "staff_availabilities_user_id_idx" ON "staff_availabilities"("user_id");

-- CreateIndex
CREATE INDEX "staff_availabilities_professional_id_idx" ON "staff_availabilities"("professional_id");

-- CreateIndex
CREATE INDEX "staff_availabilities_status_idx" ON "staff_availabilities"("status");

-- CreateIndex
CREATE INDEX "staff_availabilities_service_date_idx" ON "staff_availabilities"("service_date");

-- CreateIndex
CREATE INDEX "staff_availabilities_start_date_time_end_date_time_idx" ON "staff_availabilities"("start_date_time", "end_date_time");

-- CreateIndex
CREATE INDEX "home_care_assignments_booking_id_idx" ON "home_care_assignments"("booking_id");

-- CreateIndex
CREATE INDEX "home_care_assignments_staff_user_id_idx" ON "home_care_assignments"("staff_user_id");

-- CreateIndex
CREATE INDEX "home_care_assignments_availability_id_idx" ON "home_care_assignments"("availability_id");

-- CreateIndex
CREATE INDEX "home_care_assignments_status_idx" ON "home_care_assignments"("status");

-- CreateIndex
CREATE INDEX "home_care_assignments_assigned_at_idx" ON "home_care_assignments"("assigned_at");

-- CreateIndex
CREATE INDEX "home_care_shift_otps_booking_id_idx" ON "home_care_shift_otps"("booking_id");

-- CreateIndex
CREATE INDEX "home_care_shift_otps_assignment_id_idx" ON "home_care_shift_otps"("assignment_id");

-- CreateIndex
CREATE INDEX "home_care_shift_otps_purpose_idx" ON "home_care_shift_otps"("purpose");

-- CreateIndex
CREATE INDEX "home_care_shift_otps_expires_at_idx" ON "home_care_shift_otps"("expires_at");

-- CreateIndex
CREATE INDEX "home_care_attendances_booking_id_idx" ON "home_care_attendances"("booking_id");

-- CreateIndex
CREATE INDEX "home_care_attendances_assignment_id_idx" ON "home_care_attendances"("assignment_id");

-- CreateIndex
CREATE INDEX "home_care_attendances_staff_user_id_idx" ON "home_care_attendances"("staff_user_id");

-- CreateIndex
CREATE INDEX "home_care_attendances_status_idx" ON "home_care_attendances"("status");

-- CreateIndex
CREATE INDEX "home_care_care_tasks_booking_id_idx" ON "home_care_care_tasks"("booking_id");

-- CreateIndex
CREATE INDEX "home_care_care_tasks_assignment_id_idx" ON "home_care_care_tasks"("assignment_id");

-- CreateIndex
CREATE INDEX "home_care_care_tasks_attendance_id_idx" ON "home_care_care_tasks"("attendance_id");

-- CreateIndex
CREATE INDEX "home_care_care_tasks_status_idx" ON "home_care_care_tasks"("status");

-- CreateIndex
CREATE INDEX "home_care_care_tasks_category_idx" ON "home_care_care_tasks"("category");

-- CreateIndex
CREATE INDEX "vital_records_patient_id_idx" ON "vital_records"("patient_id");

-- CreateIndex
CREATE INDEX "vital_records_booking_id_idx" ON "vital_records"("booking_id");

-- CreateIndex
CREATE INDEX "vital_records_recorded_at_idx" ON "vital_records"("recorded_at");

-- CreateIndex
CREATE INDEX "audit_logs_actor_id_idx" ON "audit_logs"("actor_id");

-- CreateIndex
CREATE INDEX "audit_logs_action_idx" ON "audit_logs"("action");

-- CreateIndex
CREATE INDEX "audit_logs_timestamp_idx" ON "audit_logs"("timestamp");

-- CreateIndex
CREATE UNIQUE INDEX "home_care_shift_summaries_attendance_id_key" ON "home_care_shift_summaries"("attendance_id");

-- CreateIndex
CREATE INDEX "home_care_shift_summaries_booking_id_idx" ON "home_care_shift_summaries"("booking_id");

-- CreateIndex
CREATE INDEX "home_care_shift_summaries_assignment_id_idx" ON "home_care_shift_summaries"("assignment_id");

-- CreateIndex
CREATE INDEX "home_care_shift_summaries_submitted_by_user_id_idx" ON "home_care_shift_summaries"("submitted_by_user_id");

-- CreateIndex
CREATE INDEX "home_care_shift_summaries_status_idx" ON "home_care_shift_summaries"("status");

-- AddForeignKey
ALTER TABLE "patients" ADD CONSTRAINT "patients_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "professionals" ADD CONSTRAINT "professionals_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent_records" ADD CONSTRAINT "consent_records_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_assigned_professional_id_fkey" FOREIGN KEY ("assigned_professional_id") REFERENCES "professionals"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "home_care_bookings" ADD CONSTRAINT "home_care_bookings_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_availabilities" ADD CONSTRAINT "staff_availabilities_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_availabilities" ADD CONSTRAINT "staff_availabilities_professional_id_fkey" FOREIGN KEY ("professional_id") REFERENCES "professionals"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "home_care_assignments" ADD CONSTRAINT "home_care_assignments_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "home_care_bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "home_care_assignments" ADD CONSTRAINT "home_care_assignments_staff_user_id_fkey" FOREIGN KEY ("staff_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "home_care_assignments" ADD CONSTRAINT "home_care_assignments_availability_id_fkey" FOREIGN KEY ("availability_id") REFERENCES "staff_availabilities"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "home_care_shift_otps" ADD CONSTRAINT "home_care_shift_otps_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "home_care_bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "home_care_shift_otps" ADD CONSTRAINT "home_care_shift_otps_assignment_id_fkey" FOREIGN KEY ("assignment_id") REFERENCES "home_care_assignments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "home_care_attendances" ADD CONSTRAINT "home_care_attendances_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "home_care_bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "home_care_attendances" ADD CONSTRAINT "home_care_attendances_assignment_id_fkey" FOREIGN KEY ("assignment_id") REFERENCES "home_care_assignments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "home_care_attendances" ADD CONSTRAINT "home_care_attendances_staff_user_id_fkey" FOREIGN KEY ("staff_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "home_care_care_tasks" ADD CONSTRAINT "home_care_care_tasks_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "home_care_bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "home_care_care_tasks" ADD CONSTRAINT "home_care_care_tasks_assignment_id_fkey" FOREIGN KEY ("assignment_id") REFERENCES "home_care_assignments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "home_care_care_tasks" ADD CONSTRAINT "home_care_care_tasks_attendance_id_fkey" FOREIGN KEY ("attendance_id") REFERENCES "home_care_attendances"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "home_care_care_tasks" ADD CONSTRAINT "home_care_care_tasks_completed_by_user_id_fkey" FOREIGN KEY ("completed_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vital_records" ADD CONSTRAINT "vital_records_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vital_records" ADD CONSTRAINT "vital_records_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vital_records" ADD CONSTRAINT "vital_records_recorded_by_id_fkey" FOREIGN KEY ("recorded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "home_care_shift_summaries" ADD CONSTRAINT "home_care_shift_summaries_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "home_care_bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "home_care_shift_summaries" ADD CONSTRAINT "home_care_shift_summaries_assignment_id_fkey" FOREIGN KEY ("assignment_id") REFERENCES "home_care_assignments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "home_care_shift_summaries" ADD CONSTRAINT "home_care_shift_summaries_attendance_id_fkey" FOREIGN KEY ("attendance_id") REFERENCES "home_care_attendances"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "home_care_shift_summaries" ADD CONSTRAINT "home_care_shift_summaries_submitted_by_user_id_fkey" FOREIGN KEY ("submitted_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
