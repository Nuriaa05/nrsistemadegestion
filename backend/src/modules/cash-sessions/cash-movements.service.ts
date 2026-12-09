import { BadRequestException, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import {
  cashHistoryOffset,
  HISTORY_PAGE_SIZE,
  safeAmount,
} from "./cash-history";
import type { ListCashMovementsDto } from "./cash-sessions.dto";

type MovementRow = {
  id: string;
  kind: NonNullable<ListCashMovementsDto["kind"]>;
  occurredAt: number | bigint;
  description: string;
  amountCents: number | bigint;
  saleStatus: "Voided" | "VoidedAfterClose" | null;
};

// SQLite stores current timestamps as epoch milliseconds. Older backups may
// contain ISO text, which needs the same representation for joins and sorting.
function timestamp(column: Prisma.Sql) {
  return Prisma.sql`CASE WHEN typeof(${column}) = 'integer' THEN ${column}
    ELSE CAST(ROUND((julianday(${column}) - 2440587.5) * 86400000) AS INTEGER) END`;
}

function cashDateFilter(date?: string) {
  if (!date) return Prisma.empty;
  const start = new Date(`${date}T03:00:00.000Z`);
  if (
    !Number.isFinite(start.getTime()) ||
    start.toISOString().slice(0, 10) !== date
  ) {
    throw new BadRequestException("La fecha de movimientos no es válida.");
  }
  return Prisma.sql`AND "occurredAt" >= ${BigInt(start.getTime())}
    AND "occurredAt" < ${BigInt(start.getTime() + 86_400_000)}`;
}

@Injectable()
export class CashMovementsService {
  constructor(private readonly prisma: PrismaService) {}

  async list({
    page = 0,
    kind,
    box,
    date,
  }: Omit<ListCashMovementsDto, "page"> & { page?: number | "all" }) {
    const paginated = page !== "all";
    const pagination = paginated
      ? Prisma.sql`LIMIT ${HISTORY_PAGE_SIZE + 1} OFFSET ${cashHistoryOffset(page)}`
      : Prisma.empty;
    const dateFilter = cashDateFilter(date);
    const kindFilter = kind ? Prisma.sql`AND "kind" = ${kind}` : Prisma.empty;
    const cashFilter =
      box === "Daily"
        ? Prisma.sql`AND "kind" <> 'Expense'`
        : box === "Administrative"
          ? Prisma.sql`AND "kind" IN ('Transfer', 'Expense')`
          : Prisma.empty;

    const rows = await this.prisma.$queryRaw<MovementRow[]>`
      WITH sessions AS (
        SELECT "id", "openingAmountCents", "countedAmountCents",
          ${timestamp(Prisma.sql`"openedAt"`)} AS "opened",
          ${timestamp(Prisma.sql`"closedAt"`)} AS "closed"
        FROM "CashSession"
      ),
      sales AS (
        SELECT "id", "number", "status",
          CASE WHEN "paymentMethodId" IS NULL AND "paymentMethodName" = 'Combinado'
            THEN "cashReceivedAmountCents" - COALESCE("changeAmountCents", 0)
            ELSE "totalAmountCents"
          END AS "cashAmountCents",
          ${timestamp(Prisma.sql`"date"`)} AS "sold",
          ${timestamp(Prisma.sql`"cancelledAt"`)} AS "cancelled"
        FROM "Sale"
        WHERE "cashReceivedAmountCents" IS NOT NULL
          AND "status" IN ('Confirmada', 'Anulada')
      ),
      movements AS (
        SELECT 'opening:' || "id" AS "id", 'Opening' AS "kind", "opened" AS "occurredAt",
          'Fondo de cambio' AS "description", "openingAmountCents" AS "amountCents",
          NULL AS "saleStatus"
        FROM sessions
        UNION ALL
        SELECT 'closing:' || "id", 'Closing', "closed",
          'Efectivo contado al cierre', "countedAmountCents", NULL
        FROM sessions
        WHERE "closed" IS NOT NULL
        UNION ALL
        SELECT 'administrative:' || "id", "kind",
          ${timestamp(Prisma.sql`"createdAt"`)}, "description", "amountCents", NULL
        FROM "AdministrativeCashMovement"
        UNION ALL
        SELECT 'order-payment:' || payment."id", payment."kind",
          ${timestamp(Prisma.sql`payment."createdAt"`)},
          'Pedido PED-' || saleOrder."number" || ' · ' || payment."paymentMethodName",
          payment."amountCents", NULL
        FROM "SalesOrderPayment" payment
        JOIN "SalesOrder" saleOrder ON saleOrder."id" = payment."orderId"
        WHERE payment."cashSessionId" IS NOT NULL
        UNION ALL
        SELECT 'sale:' || sale."id", 'CashSale', sale."sold", 'Venta ' || sale."number", sale."cashAmountCents",
          CASE
            WHEN sale."status" <> 'Anulada' THEN NULL
            WHEN session."closed" IS NOT NULL AND sale."cancelled" > session."closed" THEN 'VoidedAfterClose'
            ELSE 'Voided'
          END
        FROM sales sale
        JOIN sessions session ON session."id" = (
          SELECT candidate."id"
          FROM sessions candidate
          WHERE sale."sold" >= candidate."opened"
            AND sale."sold" <= COALESCE(candidate."closed", ${BigInt(Date.now())})
          ORDER BY candidate."opened" DESC, candidate."id" DESC
          LIMIT 1
        )
      )
      SELECT "id", "kind", "occurredAt", "description", "amountCents", "saleStatus"
      FROM movements
      WHERE "occurredAt" IS NOT NULL ${dateFilter} ${kindFilter} ${cashFilter}
      ORDER BY "occurredAt" DESC, "kind" DESC, "id" DESC
      ${pagination}
    `;
    return {
      history: (paginated ? rows.slice(0, HISTORY_PAGE_SIZE) : rows).map(
        (row) => ({
          ...row,
          occurredAt: new Date(Number(row.occurredAt)).toISOString(),
          amountCents: safeAmount(BigInt(row.amountCents)),
        }),
      ),
      hasMore: paginated && rows.length > HISTORY_PAGE_SIZE,
    };
  }
}
