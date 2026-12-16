import { Prisma } from "@prisma/client";
import { INVOICE_C } from "../billing/fiscal-document";
import { cashTimestamp as timestamp, safeAmount } from "./cash-history";

export function emptyCashSessionPaymentTotals() {
  return {
    transfer: { amountCents: 0, unbilledAmountCents: 0 },
    credit: { amountCents: 0, unbilledAmountCents: 0 },
  };
}

type PaymentRow = {
  sessionId: string;
  methodId: string | null;
  name: string;
  cashHandling: boolean | null;
  supportsInstallments: boolean | null;
  amount: bigint;
  unbilled: bigint;
};

function paymentCategory({
  methodId,
  name,
  cashHandling,
  supportsInstallments,
}: PaymentRow) {
  const normalized = name
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
  if (methodId === "pm2") return "transfer";
  if (methodId === "pm6" || methodId === "pm7") return "credit";
  if (
    ["pm1", "pm4", "pm5"].includes(methodId ?? "") ||
    cashHandling ||
    /\b(efectivo|debito)\b/.test(normalized)
  )
    return null;
  if (supportsInstallments || /\b(tarjeta|credito)\b/.test(normalized))
    return "credit";
  if (/\btransfer(?:encia)?\b/.test(normalized)) return "transfer";
  return null;
}

export async function cashSessionPaymentTotals(
  tx: Prisma.TransactionClient,
  sessionIds?: string[],
  now = new Date(),
) {
  const totals = new Map<
    string,
    ReturnType<typeof emptyCashSessionPaymentTotals>
  >();
  if (sessionIds?.length === 0) return totals;
  const sessionFilter = sessionIds
    ? Prisma.sql`WHERE "id" IN (${Prisma.join(sessionIds)})`
    : Prisma.empty;

  // Las ventas combinadas se toman por cada cobro. En pedidos se toma cada
  // movimiento por su fecha para no volver a contar la seña al entregar.
  const rows = await tx.$queryRaw<PaymentRow[]>`
    WITH sessions AS (
      SELECT "id", ${timestamp(Prisma.sql`"openedAt"`)} AS "opened",
        COALESCE(${timestamp(Prisma.sql`"closedAt"`)}, ${BigInt(now.getTime())}) AS "ended"
      FROM "CashSession"
      ${sessionFilter}
    ), payments AS (
      SELECT sale."id" AS "saleId", sale."paymentMethodId" AS "methodId",
        sale."paymentMethodName" AS "name", sale."totalAmountCents" AS "amount",
        ${timestamp(Prisma.sql`sale."date"`)} AS "paidAt", NULL AS "reversedAt",
        0 AS "orderPayment"
      FROM "Sale" sale
      WHERE sale."status" IN ('Confirmada', 'Anulada')
        AND COALESCE(sale."paymentTerms", 'Immediate') <> 'DirectInstallments'
        AND NOT EXISTS (SELECT 1 FROM "SalesOrder" o WHERE o."saleId" = sale."id")
        AND NOT EXISTS (
          SELECT 1 FROM "Collection" c WHERE c."saleId" = sale."id"
            AND c."kind" IN ('Immediate', 'Upfront')
        )
      UNION ALL
      SELECT sale."id", c."paymentMethodId", c."paymentMethodName", c."amountCents",
        ${timestamp(Prisma.sql`sale."date"`)}, ${timestamp(Prisma.sql`c."reversedAt"`)}, 0
      FROM "Collection" c
      JOIN "Sale" sale ON sale."id" = c."saleId"
      WHERE c."kind" IN ('Immediate', 'Upfront')
        AND NOT EXISTS (SELECT 1 FROM "SalesOrder" o WHERE o."saleId" = sale."id")
      UNION ALL
      SELECT o."saleId", p."paymentMethodId", p."paymentMethodName",
        CASE WHEN p."kind" = 'OrderRefund' THEN -p."amountCents" ELSE p."amountCents" END,
        ${timestamp(Prisma.sql`p."createdAt"`)}, NULL, 1
      FROM "SalesOrderPayment" p
      JOIN "SalesOrder" o ON o."id" = p."orderId"
    )
    SELECT session."id" AS "sessionId", pay."methodId",
      COALESCE(NULLIF(TRIM(pay."name"), ''), method."name", '') AS "name",
      method."cashHandling", method."supportsInstallments",
      SUM(pay."amount") AS "amount",
      SUM(CASE WHEN sale."status" = 'Confirmada' AND invoice."id" IS NULL
        AND pay."amount" > 0 THEN pay."amount" ELSE 0 END) AS "unbilled"
    FROM sessions session
    JOIN payments pay ON pay."paidAt" BETWEEN session."opened" AND session."ended"
    LEFT JOIN "Sale" sale ON sale."id" = pay."saleId"
    LEFT JOIN "PaymentMethod" method ON method."id" = pay."methodId"
    LEFT JOIN "FiscalDocument" invoice ON invoice."saleId" = sale."id"
      AND invoice."type" = ${INVOICE_C} AND invoice."environment" = 'production'
      AND invoice."status" = 'authorized' AND invoice."cae" IS NOT NULL
      AND invoice."number" IS NOT NULL
    WHERE (pay."reversedAt" IS NULL OR pay."reversedAt" > session."ended")
      AND (pay."orderPayment" = 1 OR sale."status" = 'Confirmada'
        OR (sale."status" = 'Anulada'
          AND ${timestamp(Prisma.sql`sale."cancelledAt"`)} > session."ended"))
    GROUP BY session."id", pay."methodId", pay."name", method."name",
      method."cashHandling", method."supportsInstallments"
  `;

  for (const row of rows) {
    const category = paymentCategory(row);
    if (!category) continue;
    const session =
      totals.get(row.sessionId) ?? emptyCashSessionPaymentTotals();
    const method = session[category];
    method.amountCents = safeAmount(BigInt(method.amountCents) + row.amount);
    method.unbilledAmountCents = safeAmount(
      BigInt(method.unbilledAmountCents) + row.unbilled,
    );
    totals.set(row.sessionId, session);
  }
  return totals;
}
