import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";

const RECEIPT_COUNTER_KEY = "saleReceiptNumber";

@Injectable()
export class ReceiptNumberService {
  async nextSaleNumber(tx: Prisma.TransactionClient): Promise<string> {
    return this.nextNumber(tx, RECEIPT_COUNTER_KEY);
  }

  async nextOrderNumber(tx: Prisma.TransactionClient): Promise<string> {
    return this.nextNumber(tx, "salesOrderNumber");
  }

  private async nextNumber(
    tx: Prisma.TransactionClient,
    key: string,
  ): Promise<string> {
    const counter = await tx.counter.upsert({
      where: { key },
      update: { value: { increment: 1 } },
      create: { key, value: 1 },
    });

    return this.format(counter.value);
  }

  private format(value: number): string {
    return String(value).padStart(6, "0");
  }
}
