CREATE TABLE "PartnerLabTestSelection" (
    "id" TEXT NOT NULL,
    "partnerProfileId" TEXT NOT NULL,
    "serviceCode" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "titleHindi" TEXT NOT NULL,
    "specimen" TEXT NOT NULL,
    "fastingRequired" BOOLEAN NOT NULL DEFAULT false,
    "pricePaise" INTEGER,
    "serviceCatalogId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "PartnerLabTestSelection_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PartnerLabTestSelection_partnerProfileId_serviceCode_key"
ON "PartnerLabTestSelection"("partnerProfileId", "serviceCode");
CREATE UNIQUE INDEX "PartnerLabTestSelection_serviceCatalogId_key"
ON "PartnerLabTestSelection"("serviceCatalogId");
CREATE INDEX "PartnerLabTestSelection_partnerProfileId_updatedAt_idx"
ON "PartnerLabTestSelection"("partnerProfileId", "updatedAt");
ALTER TABLE "PartnerLabTestSelection"
ADD CONSTRAINT "PartnerLabTestSelection_partnerProfileId_fkey"
FOREIGN KEY ("partnerProfileId") REFERENCES "PartnerProfile"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PartnerLabTestSelection"
ADD CONSTRAINT "PartnerLabTestSelection_serviceCatalogId_fkey"
FOREIGN KEY ("serviceCatalogId") REFERENCES "PartnerServiceCatalog"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
