ALTER TABLE "Product" ADD COLUMN "compatiblePhoneModel" TEXT;
CREATE INDEX "Sale_customerId_idx" ON "Sale"("customerId");
