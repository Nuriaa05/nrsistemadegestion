ALTER TABLE "Customer" ADD COLUMN "address" TEXT;
ALTER TABLE "Customer" ADD COLUMN "postalCode" TEXT;

ALTER TABLE "SalesOrder" ADD COLUMN "shippingAddress" TEXT;
ALTER TABLE "SalesOrder" ADD COLUMN "shippingPostalCode" TEXT;
ALTER TABLE "SalesOrder" ADD COLUMN "shippingProvince" TEXT;
