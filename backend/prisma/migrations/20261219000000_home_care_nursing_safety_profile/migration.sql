-- Additive Home Care nurse credential and booking-safety foundation.
-- No existing partner is auto-verified. Existing bookings default to ANY preference.
CREATE TYPE "HomeCareGenderPreference" AS ENUM ('ANY', 'FEMALE', 'MALE');
CREATE TYPE "NursingQualification" AS ENUM ('ANM', 'GNM', 'BSC_NURSING', 'OTHER');
CREATE TYPE "NursingVerificationStatus" AS ENUM ('DRAFT', 'PENDING_REVIEW', 'VERIFIED', 'REJECTED', 'SUSPENDED');
CREATE TYPE "NursingDocumentVerificationStatus" AS ENUM ('PENDING', 'VERIFIED', 'REJECTED');

ALTER TABLE "HomeCareBooking"
  ADD COLUMN "genderPreference" "HomeCareGenderPreference" NOT NULL DEFAULT 'ANY',
  ADD COLUMN "familyMemberPresentAtNight" BOOLEAN,
  ADD COLUMN "familyPresenceConfirmedAt" TIMESTAMPTZ(3);

CREATE TABLE "NursingStaffProfile" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "gender" "Gender" NOT NULL DEFAULT 'NOT_SPECIFIED',
  "qualification" "NursingQualification" NOT NULL,
  "qualificationOther" TEXT,
  "registrationAuthority" TEXT NOT NULL,
  "registrationNumberHash" TEXT NOT NULL,
  "registrationNumberMasked" TEXT NOT NULL,
  "registrationExpiryDate" TIMESTAMPTZ(3),
  "governmentIdStatus" "NursingDocumentVerificationStatus" NOT NULL DEFAULT 'PENDING',
  "governmentIdReference" TEXT,
  "policeVerificationStatus" "NursingDocumentVerificationStatus" NOT NULL DEFAULT 'PENDING',
  "policeVerificationReference" TEXT,
  "verificationStatus" "NursingVerificationStatus" NOT NULL DEFAULT 'DRAFT',
  "reviewedByAdminUserId" TEXT,
  "reviewedAt" TIMESTAMPTZ(3),
  "rejectionReason" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "NursingStaffProfile_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "NursingStaffProfile_userId_key" ON "NursingStaffProfile"("userId");
CREATE UNIQUE INDEX "NursingStaffProfile_registrationNumberHash_key" ON "NursingStaffProfile"("registrationNumberHash");
CREATE INDEX "NursingStaffProfile_verificationStatus_governmentIdStatus_policeVerificationStatus_idx"
  ON "NursingStaffProfile"("verificationStatus", "governmentIdStatus", "policeVerificationStatus");
CREATE INDEX "NursingStaffProfile_gender_qualification_registrationExpiryDate_idx"
  ON "NursingStaffProfile"("gender", "qualification", "registrationExpiryDate");

ALTER TABLE "NursingStaffProfile"
  ADD CONSTRAINT "NursingStaffProfile_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "NursingStaffProfile_reviewedByAdminUserId_fkey"
    FOREIGN KEY ("reviewedByAdminUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Deliberately do not store full Aadhaar/government-ID numbers in this table.
-- Reference fields must contain encrypted vault/document references, never raw IDs.
