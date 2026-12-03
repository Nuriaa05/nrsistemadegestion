ALTER TABLE "SalesOrder" ADD COLUMN "pickupDate" TEXT;

CREATE INDEX "SalesOrder_status_pickupDate_idx" ON "SalesOrder"("status", "pickupDate");
