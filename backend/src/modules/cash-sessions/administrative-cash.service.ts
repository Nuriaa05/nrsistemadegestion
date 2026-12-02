import {
  BadRequestException,
  ConflictException,
  Injectable,
} from "@nestjs/common";
import { type AdministrativeCashMovement, Prisma } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import type { CreateAdministrativeExpenseDto } from "./administrative-cash.dto";
import {
  cashHistoryOffset,
  HISTORY_PAGE_SIZE,
  safeAmount,
} from "./cash-history";

function movementResponse(movement: AdministrativeCashMovement) {
  return { ...movement, amountCents: safeAmount(movement.amountCents) };
}

@Injectable()
export class AdministrativeCashService {
  constructor(private readonly prisma: PrismaService) {}

  async list(page: number) {
    const skip = cashHistoryOffset(page);
    return this.prisma.$transaction(async (tx) => {
      const totals = await this.totals(tx);
      const history = await tx.administrativeCashMovement.findMany({
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip,
        take: HISTORY_PAGE_SIZE + 1,
      });
      return {
        balanceAmountCents: safeAmount(totals.income - totals.expense),
        incomeAmountCents: safeAmount(totals.income),
        expenseAmountCents: safeAmount(totals.expense),
        history: history.slice(0, HISTORY_PAGE_SIZE).map(movementResponse),
        hasMore: history.length > HISTORY_PAGE_SIZE,
      };
    });
  }

  async expense(dto: CreateAdministrativeExpenseDto) {
    const description = dto.description.trim();
    if (!description)
      throw new BadRequestException("Ingresá el concepto del egreso.");
    const amountCents = BigInt(dto.amountCents);
    try {
      return await this.prisma.$transaction(async (tx) => {
        // Acquire the write lock before checking the balance so concurrent expenses
        // cannot spend the same cash.
        const movement = await tx.administrativeCashMovement.create({
          data: {
            id: dto.operationId,
            kind: "Expense",
            description,
            amountCents,
            createdAt: new Date(),
          },
        });
        const totals = await this.totals(tx);
        if (totals.expense > totals.income)
          throw new ConflictException("El egreso supera el saldo disponible.");
        return movementResponse(movement);
      });
    } catch (error) {
      if (
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== "P2002"
      )
        throw error;
      const previous = await this.prisma.administrativeCashMovement.findUnique({
        where: { id: dto.operationId },
      });
      if (
        previous?.kind === "Expense" &&
        previous.description === description &&
        previous.amountCents === amountCents
      )
        return movementResponse(previous);
      throw new ConflictException(
        "Ese identificador ya se usó en otro egreso.",
      );
    }
  }

  private async totals(tx: Prisma.TransactionClient) {
    const groups = await tx.administrativeCashMovement.groupBy({
      by: ["kind"],
      _sum: { amountCents: true },
    });
    return {
      income:
        groups.find(({ kind }) => kind === "Transfer")?._sum.amountCents ?? 0n,
      expense:
        groups.find(({ kind }) => kind === "Expense")?._sum.amountCents ?? 0n,
    };
  }
}
