-- Per-vial specimen records for multi-tube home sample collection.
CREATE TYPE "LabSpecimenType" AS ENUM ('EDTA', 'SERUM', 'FLUORIDE', 'URINE', 'OTHER');
CREATE TYPE "LabSpecimenStatus" AS ENUM ('COLLECTED', 'RECEIVED_AT_LAB', 'IN_PROCESS', 'REPORT_READY', 'REJECTED');

CREATE TABLE "LabSampleSpecimen" (
  "id" TEXT NOT NULL,
  "bookingId" TEXT NOT NULL,
  "partnerProfileId" TEXT NOT NULL,
  "patientId" TEXT NOT NULL,
  "collectedByUserId" TEXT NOT NULL,
  "testServiceCatalogId" TEXT,
  "barcode" TEXT NOT NULL,
  "specimenType" "LabSpecimenType" NOT NULL,
  "status" "LabSpecimenStatus" NOT NULL DEFAULT 'COLLECTED',
  "collectedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "receivedAtLabAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "LabSampleSpecimen_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LabSampleSpecimen_bookingId_fkey"
    FOREIGN KEY ("bookingId") REFERENCES "MarketplaceBooking"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "LabSampleSpecimen_collectedByUserId_fkey"
    FOREIGN KEY ("collectedByUserId") REFERENCES "User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "LabSampleSpecimen_barcode_key" ON "LabSampleSpecimen"("barcode");
CREATE INDEX "LabSampleSpecimen_bookingId_status_idx" ON "LabSampleSpecimen"("bookingId", "status");
CREATE INDEX "LabSampleSpecimen_partnerProfileId_createdAt_idx" ON "LabSampleSpecimen"("partnerProfileId", "createdAt");
