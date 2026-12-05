import {
  safeAmount,
  saleItemStockQuantities,
  type ProfitSale,
  type SaleStockCosts,
} from "./sales-profit";

type SaleItem = ProfitSale["items"][number];

function proportionalAmount(amount: number, part: number, total: number) {
  return Number((BigInt(amount) * BigInt(part)) / BigInt(total));
}

function itemCost(
  item: SaleItem | undefined,
  stockCosts: SaleStockCosts | null,
  consumed: Map<string, number>,
) {
  if (!item || !stockCosts) return null;
  const quantities = saleItemStockQuantities(item);
  if (!quantities) return null;

  let total = 0;
  // The historical lot cost is tracked for the whole sale per stock product.
  for (const { productId, qty } of quantities) {
    const stock = stockCosts.get(productId);
    if (!stock) return null;
    const previousQty = consumed.get(productId) ?? 0;
    const currentQty = previousQty + qty;
    consumed.set(productId, currentQty);
    const share =
      proportionalAmount(stock.amountCents, currentQty, stock.qty) -
      proportionalAmount(stock.amountCents, previousQty, stock.qty);
    total = safeAmount(total + share);
  }
  return total;
}

export function allocateSaleLines(
  sale: ProfitSale,
  stockCosts: SaleStockCosts | null,
) {
  const items = [...sale.items].sort((a, b) => a.id.localeCompare(b.id));
  const lines = items.length ? items : [undefined];
  const weights = lines.map((line) =>
    Math.max(0, line?.lineTotalAmountCents ?? 0),
  );
  const weightTotal = weights.reduce(
    (sum, weight) => safeAmount(sum + weight),
    0,
  );
  const consumed = new Map<string, number>();
  let previousRevenue = 0;
  let cumulativeWeight = 0;

  // Allocate the total of the full sale, including discounts and rounding.
  return lines.map((item, index) => {
    cumulativeWeight += weightTotal ? weights[index] : 1;
    const cumulativeRevenue = proportionalAmount(
      sale.totalAmountCents,
      cumulativeWeight,
      weightTotal || lines.length,
    );
    const revenue = cumulativeRevenue - previousRevenue;
    previousRevenue = cumulativeRevenue;
    return { item, revenue, cost: itemCost(item, stockCosts, consumed) };
  });
}
