ALTER TABLE "Customer" ADD COLUMN "duxId" TEXT;
ALTER TABLE "Customer" ADD COLUMN "taxCategory" TEXT;
ALTER TABLE "Customer" ADD COLUMN "documentType" TEXT;
ALTER TABLE "Customer" ADD COLUMN "documentNumber" TEXT;
ALTER TABLE "Customer" ADD COLUMN "taxId" TEXT;
ALTER TABLE "Customer" ADD COLUMN "province" TEXT;
ALTER TABLE "Customer" ADD COLUMN "locality" TEXT;

CREATE UNIQUE INDEX "Customer_duxId_key" ON "Customer"("duxId");
