CREATE TABLE "AdministrativeCashMovement" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "kind" TEXT NOT NULL,
    "description" TEXT NOT NULL CHECK (length(trim("description")) BETWEEN 1 AND 200),
    "amountCents" BIGINT NOT NULL CHECK ("amountCents" BETWEEN 1 AND 9007199254740991),
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dailySessionId" TEXT,
    CHECK (
        ("kind" = 'Transfer' AND "dailySessionId" IS NOT NULL)
        OR
        ("kind" = 'Expense' AND "dailySessionId" IS NULL)
    ),
    CONSTRAINT "AdministrativeCashMovement_dailySessionId_fkey"
        FOREIGN KEY ("dailySessionId") REFERENCES "CashSession" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "AdministrativeCashMovement_dailySessionId_key" ON "AdministrativeCashMovement"("dailySessionId");
CREATE INDEX "AdministrativeCashMovement_createdAt_id_idx" ON "AdministrativeCashMovement"("createdAt", "id");
