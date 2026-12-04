import { retailPriceAmountCents } from "./money";
import type { PricingLine } from "./price-lists";
export function getResolvedItemPrice(
  lines: PricingLine[] | undefined,
  type: "Product" | "Combo",
  id: string,
  applyRetailPricing = false,
): { price: number; habitualPrice: number; retailBasePrice?: number } | null {
  const line = lines?.find(
    (item) => item.itemType === type && item.itemId === id,
  );
  if (!line) return null;
  const applied = applyRetailPricing
    ? retailPriceAmountCents(line.appliedPriceAmountCents)
    : line.appliedPriceAmountCents;
  const habitual = applyRetailPricing
    ? retailPriceAmountCents(line.basePriceAmountCents)
    : line.basePriceAmountCents;
  return {
    price: applied / 100,
    habitualPrice: habitual / 100,
    ...(line.retailBasePriceAmountCents !== undefined && {
      retailBasePrice: line.retailBasePriceAmountCents / 100,
    }),
  };
}
export function hasCurrentPricing(query: {
  data?: { fingerprint: string };
  isFetching: boolean;
  isPlaceholderData: boolean;
  isError: boolean;
}): boolean {
  return (
    Boolean(query.data?.fingerprint) &&
    !query.isFetching &&
    !query.isPlaceholderData &&
    !query.isError
  );
}
