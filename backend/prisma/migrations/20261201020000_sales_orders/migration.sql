CREATE TABLE "SalesOrder" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "number" TEXT NOT NULL,
    "operationId" TEXT NOT NULL,
    "operationPayload" TEXT NOT NULL,
    "customerId" TEXT,
    "customerName" TEXT NOT NULL,
    "customerPhone" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Reserved',
    "totalAmountCents" INTEGER NOT NULL,
    "pricingSnapshot" TEXT NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "cancelReason" TEXT,
    "saleId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SalesOrder_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "SalesOrder_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "SalesOrderItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "orderId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "productName" TEXT NOT NULL,
    "barcode" TEXT NOT NULL,
    "qty" INTEGER NOT NULL CHECK ("qty" > 0),
    "unitPriceAmountCents" INTEGER NOT NULL CHECK ("unitPriceAmountCents" >= 0),
    CONSTRAINT "SalesOrderItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "SalesOrder" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SalesOrderItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "SalesOrderPayment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "orderId" TEXT NOT NULL,
    "kind" TEXT NOT NULL CHECK ("kind" IN ('OrderDeposit', 'OrderBalance', 'OrderRefund')),
    "amountCents" INTEGER NOT NULL CHECK ("amountCents" > 0),
    "paymentMethodId" TEXT NOT NULL,
    "paymentMethodName" TEXT NOT NULL,
    "cashSessionId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SalesOrderPayment_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "SalesOrder" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SalesOrderPayment_cashSessionId_fkey" FOREIGN KEY ("cashSessionId") REFERENCES "CashSession" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "SalesOrder_number_key" ON "SalesOrder"("number");
CREATE UNIQUE INDEX "SalesOrder_operationId_key" ON "SalesOrder"("operationId");
CREATE UNIQUE INDEX "SalesOrder_saleId_key" ON "SalesOrder"("saleId");
CREATE INDEX "SalesOrder_status_createdAt_idx" ON "SalesOrder"("status", "createdAt");
CREATE UNIQUE INDEX "SalesOrderItem_orderId_productId_key" ON "SalesOrderItem"("orderId", "productId");
CREATE INDEX "SalesOrderItem_productId_idx" ON "SalesOrderItem"("productId");
CREATE UNIQUE INDEX "SalesOrderPayment_orderId_kind_key" ON "SalesOrderPayment"("orderId", "kind");
CREATE INDEX "SalesOrderPayment_cashSessionId_createdAt_idx" ON "SalesOrderPayment"("cashSessionId", "createdAt");
