import { parsePesosToAmountCents } from "@/lib/money";

export function parseOptionalFilmPrice(input: string): number | null {
  if (!input.trim()) return null;
  const amount = parsePesosToAmountCents(input);
  if (amount < 1 || amount > 2_147_483_647) {
    throw new Error("El precio debe estar entre $0,01 y $21.474.836,47.");
  }
  return amount;
}

export function calculateSalePriceFromMargin(
  cost: number,
  marginPct: number,
): number {
  if (!Number.isFinite(cost) || !Number.isFinite(marginPct) || cost <= 0) {
    return 0;
  }

  return Math.round((cost * (1 + marginPct / 100)) / 10) * 10;
}

export function calculateMarginPctFromSalePrice(
  cost: number,
  salePrice: number,
): number {
  if (!Number.isFinite(cost) || !Number.isFinite(salePrice) || cost <= 0) {
    return 0;
  }

  return Math.round(((salePrice - cost) / cost) * 100);
}
