import { Type } from "class-transformer";
import { IsIn, IsInt, IsOptional, Matches, Max, Min } from "class-validator";

export class OpenCashSessionDto {
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  openingAmountCents!: number;
}

export class CloseCashSessionDto {
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  countedAmountCents!: number;
}

const movementKinds = [
  "Opening",
  "CashSale",
  "OrderDeposit",
  "OrderBalance",
  "OrderRefund",
  "Closing",
  "Transfer",
  "Expense",
] as const;
const movementBoxes = ["Daily", "Administrative"] as const;

export class ListCashMovementsDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  page?: number;

  @IsOptional()
  @IsIn(movementKinds)
  kind?: (typeof movementKinds)[number];

  @IsOptional()
  @IsIn(movementBoxes)
  box?: (typeof movementBoxes)[number];

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date?: string;
}
