import { ConflictException } from "@nestjs/common";

export function isWholesaleEnabled(): boolean {
  return process.env.NR_WHOLESALE_ENABLED === "true";
}

export function assertWholesaleEnabled(): void {
  if (!isWholesaleEnabled())
    throw new ConflictException("La operatoria mayorista está desactivada.");
}
