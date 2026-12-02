CREATE TABLE "FiscalDocument" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "saleId" TEXT NOT NULL,
    "environment" TEXT NOT NULL CHECK ("environment" IN ('homologation', 'production')),
    "type" INTEGER NOT NULL CHECK ("type" IN (11, 13)),
    "issuerCuit" TEXT NOT NULL,
    "pointOfSale" INTEGER NOT NULL CHECK ("pointOfSale" BETWEEN 1 AND 99999),
    "status" TEXT NOT NULL CHECK ("status" IN ('issuing', 'pending', 'rejected', 'authorized')),
    "snapshot" TEXT NOT NULL,
    "invoiceId" TEXT,
    "cancelReason" TEXT,
    "number" INTEGER CHECK ("number" BETWEEN 1 AND 99999999),
    "cae" TEXT,
    "caeExpiresAt" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "FiscalDocument_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "FiscalDocument_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "FiscalDocument" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CHECK (("type" = 11 AND "invoiceId" IS NULL) OR ("type" = 13 AND "invoiceId" IS NOT NULL)),
    CHECK (("status" = 'authorized' AND "number" IS NOT NULL AND "cae" IS NOT NULL AND "caeExpiresAt" IS NOT NULL)
        OR ("status" <> 'authorized' AND "number" IS NULL AND "cae" IS NULL AND "caeExpiresAt" IS NULL))
);

CREATE TABLE "FiscalAttempt" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "documentId" TEXT NOT NULL,
    "number" INTEGER NOT NULL CHECK ("number" BETWEEN 1 AND 99999999),
    "snapshot" TEXT NOT NULL,
    "outcome" TEXT NOT NULL CHECK ("outcome" IN ('issuing', 'pending', 'rejected', 'authorized')),
    "message" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FiscalAttempt_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "FiscalDocument" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "FiscalDocument_saleId_environment_type_key" ON "FiscalDocument"("saleId", "environment", "type");
CREATE UNIQUE INDEX "FiscalDocument_environment_issuerCuit_pointOfSale_type_number_key" ON "FiscalDocument"("environment", "issuerCuit", "pointOfSale", "type", "number");
CREATE INDEX "FiscalDocument_environment_issuerCuit_pointOfSale_status_idx" ON "FiscalDocument"("environment", "issuerCuit", "pointOfSale", "status");
CREATE UNIQUE INDEX "FiscalDocument_invoiceId_key" ON "FiscalDocument"("invoiceId");
CREATE INDEX "FiscalAttempt_documentId_createdAt_idx" ON "FiscalAttempt"("documentId", "createdAt");
