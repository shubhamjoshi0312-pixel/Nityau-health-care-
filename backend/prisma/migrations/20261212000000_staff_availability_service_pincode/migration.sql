-- Add an explicit service PIN to each staff availability slot.
-- Existing rows remain NULL and are deliberately excluded from matching until
-- staff republish availability with a verified service PIN.
ALTER TABLE "StaffAvailability"
ADD COLUMN "servicePincode" VARCHAR(10);

CREATE INDEX "StaffAvailability_servicePincode_serviceDate_serviceType_shiftType_status_idx"
ON "StaffAvailability" ("servicePincode", "serviceDate", "serviceType", "shiftType", "status");
