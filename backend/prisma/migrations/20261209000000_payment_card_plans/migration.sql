CREATE TABLE "PaymentCard" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true
);

CREATE UNIQUE INDEX "PaymentCard_name_key" ON "PaymentCard"("name");

CREATE TABLE "PaymentCardPlan" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "cardId" TEXT NOT NULL,
    "installmentCount" INTEGER NOT NULL,
    "surchargeBasisPoints" INTEGER NOT NULL DEFAULT 0,
    "commissionBasisPoints" INTEGER NOT NULL DEFAULT 0,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "PaymentCardPlan_cardId_fkey" FOREIGN KEY ("cardId") REFERENCES "PaymentCard"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "PaymentCardPlan_cardId_installmentCount_key" ON "PaymentCardPlan"("cardId", "installmentCount");
