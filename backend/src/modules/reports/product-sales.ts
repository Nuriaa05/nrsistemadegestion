import type { Prisma } from "@prisma/client";
import type { PrismaService } from "../../prisma/prisma.service";
import type { PricingSnapshot } from "../price-lists/pricing-resolver";
import { allocateSaleLines } from "./sale-line-amounts";
import type { SalesClassificationFilters } from "./sales-by-classification";
import {
  getOriginalMovementsBySale,
  originalStockCosts,
  profitSaleInclude,
  safeAmount,
} from "./sales-profit";

type Amounts = {
  qty: number;
  revenueAmountCents: number;
  netAmountCents: number;
  costAmountCents: number | null;
};
type ProductRow = Amounts & {
  key: string;
  code: string;
  name: string;
  itemType: string;
  components: Map<string, { name: string; qty: number }>;
};

const emptyAmounts = (): Amounts => ({
  qty: 0,
  revenueAmountCents: 0,
  netAmountCents: 0,
  costAmountCents: 0,
});

function addAmounts(target: Amounts, source: Amounts) {
  target.qty += source.qty;
  target.revenueAmountCents = safeAmount(
    target.revenueAmountCents + source.revenueAmountCents,
  );
  target.netAmountCents = safeAmount(
    target.netAmountCents + source.netAmountCents,
  );
  target.costAmountCents =
    target.costAmountCents === null || source.costAmountCents === null
      ? null
      : safeAmount(target.costAmountCents + source.costAmountCents);
}

function withProfit<T extends Amounts>(row: T) {
  const profitAmountCents =
    row.costAmountCents === null
      ? null
      : safeAmount(row.revenueAmountCents - row.costAmountCents);
  return {
    ...row,
    profitAmountCents,
    marginPct:
      profitAmountCents !== null && row.revenueAmountCents > 0
        ? (100 * profitAmountCents) / row.revenueAmountCents
        : null,
  };
}

function recordedBasePrices(snapshot: string | null) {
  const prices = new Map<string, number>();
  if (!snapshot) return prices;
  try {
    const { lines } = JSON.parse(snapshot) as Partial<PricingSnapshot>;
    for (const line of lines ?? []) {
      const base = line.retailBasePriceAmountCents;
      if (typeof base === "number" && Number.isSafeInteger(base) && base >= 0)
        prices.set(`${line.itemType}:${line.itemId}`, base);
    }
  } catch {
    // Earlier sales may have no compatible pricing snapshot.
  }
  return prices;
}

export async function getProductSales(
  prisma: PrismaService,
  where: Prisma.SaleWhereInput,
  sort: "quantity" | "revenue",
  { categoryId, subcategoryId }: SalesClassificationFilters,
) {
  const classification =
    categoryId || subcategoryId ? { categoryId, subcategoryId } : undefined;
  const [sales, matchingProducts] = await Promise.all([
    prisma.sale.findMany({
      where: classification
        ? {
            ...where,
            items: { some: { itemType: "Product", product: classification } },
          }
        : where,
      include: profitSaleInclude,
      orderBy: [{ date: "desc" }, { id: "desc" }],
    }),
    classification
      ? prisma.product.findMany({ where: classification, select: { id: true } })
      : undefined,
  ]);
  const matchingIds = matchingProducts
    ? new Set(matchingProducts.map(({ id }) => id))
    : undefined;
  const movements = await getOriginalMovementsBySale(
    prisma,
    sales
      .filter((sale) => sale.deliveryStatus === "Entregado")
      .map(({ id }) => id),
  );
  const products = new Map<string, ProductRow>();
  for (const sale of sales) {
    const entries = movements.get(sale.id);
    const costs = entries ? originalStockCosts(sale, entries) : null;
    const basePrices = recordedBasePrices(sale.pricingSnapshot);
    for (const { item, revenue, cost } of allocateSaleLines(sale, costs)) {
      if (!item) continue;
      if (
        matchingIds &&
        (item.itemType !== "Product" ||
          !item.productId ||
          !matchingIds.has(item.productId))
      )
        continue;
      const id = item.itemType === "Combo" ? item.comboId : item.productId;
      const key = id
        ? `${item.itemType}:${id}`
        : JSON.stringify([item.itemType, item.barcode, item.productName]);
      const row = products.get(key) ?? {
        key,
        code: item.barcode,
        name: item.productName,
        itemType: item.itemType,
        components: new Map(),
        ...emptyAmounts(),
      };
      const base = basePrices.get(key);
      // Use the saved base and prorate the effect of adjustments to the line.
      let net = revenue;
      if (base !== undefined && item.lineTotalAmountCents > 0) {
        const denominator = BigInt(item.lineTotalAmountCents);
        const numerator = BigInt(base) * BigInt(item.qty) * BigInt(revenue);
        net = safeAmount(Number((numerator + denominator / 2n) / denominator));
      }
      addAmounts(row, {
        qty: item.qty,
        revenueAmountCents: revenue,
        netAmountCents: net,
        costAmountCents: cost,
      });
      for (const component of item.components) {
        const existing = row.components.get(component.productId);
        row.components.set(component.productId, {
          name: component.productName,
          qty: (existing?.qty ?? 0) + component.totalQty,
        });
      }
      products.set(key, row);
    }
  }
  const summary = emptyAmounts();
  const rows = [...products.values()];
  for (const row of rows) addAmounts(summary, row);

  rows.sort((a, b) =>
    sort === "quantity"
      ? b.qty - a.qty ||
        b.revenueAmountCents - a.revenueAmountCents ||
        a.name.localeCompare(b.name, "es-AR")
      : b.revenueAmountCents - a.revenueAmountCents ||
        b.qty - a.qty ||
        a.name.localeCompare(b.name, "es-AR"),
  );
  return {
    summary: withProfit(summary),
    rows: rows.map(({ components, ...row }) => ({
      ...withProfit(row),
      components: [...components.values()],
      participationPct: summary.revenueAmountCents
        ? (100 * row.revenueAmountCents) / summary.revenueAmountCents
        : 0,
    })),
  };
}
