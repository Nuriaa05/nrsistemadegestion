ALTER TABLE "Subcategory" ADD COLUMN "filmBasePriceAmountCents" INTEGER;
ALTER TABLE "Product" ADD COLUMN "filmPackId" TEXT REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Product" ADD COLUMN "isFilmPack" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Product" ADD COLUMN "filmPriceOverrideAmountCents" INTEGER;
ALTER TABLE "SaleItem" ADD COLUMN "stockProductId" TEXT REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "Product_filmPackId_idx" ON "Product"("filmPackId");
CREATE INDEX "SaleItem_stockProductId_idx" ON "SaleItem"("stockProductId");
