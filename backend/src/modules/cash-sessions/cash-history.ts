import { BadRequestException } from "@nestjs/common";
import { Prisma } from "@prisma/client";

export const HISTORY_PAGE_SIZE = 15;

// Las bases anteriores pueden guardar fechas ISO en lugar de milisegundos.
export function cashTimestamp(column: Prisma.Sql) {
  return Prisma.sql`CASE WHEN typeof(${column}) = 'integer' THEN ${column}
    ELSE CAST(ROUND((julianday(${column}) - 2440587.5) * 86400000) AS INTEGER) END`;
}

export function cashHistoryOffset(page: number): number {
  const offset = page * HISTORY_PAGE_SIZE;
  if (!Number.isInteger(page) || page < 0 || offset > 2_147_483_647)
    throw new BadRequestException("La página solicitada no es válida.");
  return offset;
}

export function safeAmount(amount: bigint): number {
  const value = Number(amount);
  if (!Number.isSafeInteger(value))
    throw new BadRequestException("El importe supera el máximo admitido.");
  return value;
}
