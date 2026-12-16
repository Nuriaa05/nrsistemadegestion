import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { type CashSession, Prisma } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import {
  cashHistoryOffset,
  HISTORY_PAGE_SIZE,
  safeAmount,
} from "./cash-history";
import {
  cashSessionPaymentTotals,
  emptyCashSessionPaymentTotals,
} from "./cash-session-payments";

const administrativeTransfer = {
  administrativeTransfer: { select: { amountCents: true } },
} satisfies Prisma.CashSessionInclude;
type SessionWithTransfer = CashSession & {
  administrativeTransfer?: { amountCents: bigint } | null;
};

function cashSummary(
  session: SessionWithTransfer,
  cashSales = session.cashSalesAmountCents ?? 0n,
  transfer = session.administrativeTransfer?.amountCents,
  cashOrderNet = 0n,
  paymentTotals = emptyCashSessionPaymentTotals(),
) {
  const expectedAmountCents = safeAmount(
    session.openingAmountCents + cashSales + cashOrderNet,
  );
  const countedAmountCents =
    session.countedAmountCents === null
      ? null
      : safeAmount(session.countedAmountCents);
  const openingAmountCents = safeAmount(session.openingAmountCents);
  const transferredAmountCents =
    transfer !== undefined
      ? safeAmount(transfer)
      : countedAmountCents !== null && countedAmountCents <= openingAmountCents
        ? 0
        : null;
  const retainedAmountCents =
    countedAmountCents !== null && transferredAmountCents !== null
      ? countedAmountCents - transferredAmountCents
      : null;
  return {
    id: session.id,
    openedAt: session.openedAt,
    closedAt: session.closedAt,
    openingAmountCents,
    cashSalesAmountCents: safeAmount(cashSales),
    cashOrderNetAmountCents: safeAmount(cashOrderNet),
    paymentTotals,
    expectedAmountCents,
    countedAmountCents,
    differenceAmountCents:
      countedAmountCents === null
        ? null
        : countedAmountCents - expectedAmountCents,
    transferredAmountCents,
    retainedAmountCents,
    changeShortfallCents:
      retainedAmountCents === null
        ? null
        : Math.max(0, openingAmountCents - retainedAmountCents),
  };
}

@Injectable()
export class CashSessionsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(page: number | "all") {
    const paginated = page !== "all";
    const skip = paginated ? cashHistoryOffset(page) : undefined;
    return this.prisma.$transaction(async (tx) => {
      const active = await tx.cashSession.findFirst({
        where: { closedAt: null },
      });
      const history = await tx.cashSession.findMany({
        where: { closedAt: { not: null } },
        include: administrativeTransfer,
        orderBy: [{ closedAt: "desc" }, { id: "desc" }],
        skip,
        take: paginated ? HISTORY_PAGE_SIZE + 1 : undefined,
      });
      const closed = paginated ? history.slice(0, HISTORY_PAGE_SIZE) : history;
      const ids = [...(active ? [active.id] : []), ...closed.map(({ id }) => id)];
      const now = new Date();
      const orderTotals = await this.cashOrderTotals(tx, paginated ? ids : undefined);
      const paymentTotals = await cashSessionPaymentTotals(tx, paginated ? ids : undefined, now);
      return {
        active: active
          ? cashSummary(
              active,
              await this.cashSales(tx, active.openedAt, now),
              undefined,
              orderTotals.get(active.id),
              paymentTotals.get(active.id),
            )
          : null,
        history: closed.map((session) =>
          cashSummary(
            session,
            undefined,
            undefined,
            orderTotals.get(session.id),
            paymentTotals.get(session.id),
          ),
        ),
        hasMore: paginated && history.length > HISTORY_PAGE_SIZE,
      };
    });
  }

  async open(openingAmountCents: number) {
    try {
      const session = await this.prisma.cashSession.create({
        data: {
          openingAmountCents: BigInt(openingAmountCents),
          openedAt: new Date(),
        },
      });
      return cashSummary(session);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      )
        throw new ConflictException("Ya hay una caja abierta.");
      throw error;
    }
  }

  close(id: string, countedAmountCents: number) {
    return this.prisma.$transaction(async (tx) => {
      const closedAt = new Date();
      const counted = BigInt(countedAmountCents);
      const changed = await tx.cashSession.updateMany({
        where: { id, closedAt: null },
        data: {
          closedAt,
          countedAmountCents: counted,
          cashSalesAmountCents: 0n,
        },
      });
      const session = await tx.cashSession.findUnique({
        where: { id },
        include: administrativeTransfer,
      });
      if (!session) throw new NotFoundException("No se encontró la caja.");
      const orderTotal = (await this.cashOrderTotals(tx, [id])).get(id);
      const payments = (await cashSessionPaymentTotals(tx, [id], closedAt)).get(id);
      if (!changed.count) {
        if (session.countedAmountCents === counted)
          return cashSummary(session, undefined, undefined, orderTotal, payments);
        throw new ConflictException("La caja ya está cerrada.");
      }
      const cashSales = await this.cashSales(tx, session.openedAt, closedAt);
      const excess = counted - session.openingAmountCents;
      const transferred = excess > 0n ? excess : 0n;
      const summary = cashSummary(session, cashSales, transferred, orderTotal, payments);
      await tx.cashSession.update({
        where: { id },
        data: { cashSalesAmountCents: cashSales },
      });
      if (transferred > 0n) {
        await tx.administrativeCashMovement.create({
          data: {
            kind: "Transfer",
            description: "Cierre de caja diaria",
            amountCents: transferred,
            dailySessionId: id,
            createdAt: closedAt,
          },
        });
      }
      return summary;
    });
  }

  private async cashSales(tx: Prisma.TransactionClient, from: Date, to: Date) {
    const sales = await tx.sale.findMany({
      where: {
        status: "Confirmada",
        date: { gte: from, lte: to },
        cashReceivedAmountCents: { not: null },
      },
      select: {
        paymentMethodId: true,
        paymentMethodName: true,
        cashReceivedAmountCents: true,
        changeAmountCents: true,
        totalAmountCents: true,
      },
    });
    return sales.reduce((sum, sale) => {
      const cash = sale.paymentMethodId === null && sale.paymentMethodName === "Combinado"
        ? (sale.cashReceivedAmountCents ?? 0) - (sale.changeAmountCents ?? 0)
        : sale.totalAmountCents;
      return sum + BigInt(cash);
    }, 0n);
  }

  private async cashOrderTotals(tx: Prisma.TransactionClient, ids?: string[]) {
    if (ids?.length === 0) return new Map<string, bigint>();
    const sessionFilter = ids
      ? Prisma.sql`AND "cashSessionId" IN (${Prisma.join(ids)})`
      : Prisma.empty;
    const rows = await tx.$queryRaw<
      { cashSessionId: string; amount: bigint }[]
    >`
      SELECT "cashSessionId",
        SUM(CASE WHEN "kind" = 'OrderRefund' THEN -"amountCents" ELSE "amountCents" END) AS "amount"
      FROM "SalesOrderPayment"
      WHERE "cashSessionId" IS NOT NULL ${sessionFilter}
      GROUP BY "cashSessionId"
    `;
    return new Map(rows.map((row) => [row.cashSessionId, BigInt(row.amount)]));
  }
}
