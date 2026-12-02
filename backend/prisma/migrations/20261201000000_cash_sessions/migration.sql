CREATE TABLE "CashSession" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "openedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" DATETIME,
    "openingAmountCents" BIGINT NOT NULL CHECK ("openingAmountCents" >= 0),
    "cashSalesAmountCents" BIGINT CHECK ("cashSalesAmountCents" >= 0),
    "countedAmountCents" BIGINT CHECK ("countedAmountCents" >= 0),
    CHECK (
        ("closedAt" IS NULL AND "cashSalesAmountCents" IS NULL AND "countedAmountCents" IS NULL)
        OR
        ("closedAt" IS NOT NULL AND "cashSalesAmountCents" IS NOT NULL AND "countedAmountCents" IS NOT NULL)
    )
);

CREATE INDEX "CashSession_closedAt_id_idx" ON "CashSession"("closedAt", "id");
CREATE UNIQUE INDEX "CashSession_one_open_idx" ON "CashSession" ((1)) WHERE "closedAt" IS NULL;
