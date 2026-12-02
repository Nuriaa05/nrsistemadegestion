CREATE TABLE "Subcategory" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    CONSTRAINT "Subcategory_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "Subcategory_categoryId_name_key" ON "Subcategory"("categoryId", "name");

ALTER TABLE "Product" ADD COLUMN "subcategoryId" TEXT CONSTRAINT "Product_subcategoryId_fkey" REFERENCES "Subcategory" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "Product_subcategoryId_idx" ON "Product"("subcategoryId");
