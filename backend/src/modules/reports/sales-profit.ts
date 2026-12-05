import { BadRequestException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";

export type SalesProfitSummary = {
  salesCount: number;
  missingCostSalesCount: number;
  revenueAmountCents: number;
  costAmountCents: number | null;
  profitAmountCents: number | null;
};

export type CostedSale = {
  id: string;
  number: string;
  customerName: string | null;
  saleDate: string;
  deliveredAt: string;
  revenueAmountCents: number;
  costAmountCents: number | null;
  profitAmountCents: number | null;
  missingCost: boolean;
};

export function safeAmount(value: number): number {
  if (!Number.isSafeInteger(value)) {
    throw new BadRequestException(
      "La ganancia excede el importe que se puede calcular con precisión.",
    );
  }
  return value;
}

export const profitSaleInclude = {
  items: { include: { components: true } },
} satisfies Prisma.SaleInclude;

const profitMovementInclude = {
  allocations: { include: { lot: true } },
} satisfies Prisma.StockMovementInclude;

export type ProfitSale = Prisma.SaleGetPayload<{ include: typeof profitSaleInclude }>;
type ProfitMovement = Prisma.StockMovementGetPayload<{
  include: typeof profitMovementInclude;
}>;
export type SaleStockCosts = Map<string, { qty: number; amountCents: number }>;
const originalSaleMovement = {
  sourceType: "Sale",
  type: "Venta",
  reversalOfId: null,
} satisfies Prisma.StockMovementWhereInput;

export function saleItemStockQuantities(
  item: ProfitSale["items"][number],
): Array<{ productId: string; qty: number }> | null {
  const stockProductId = item.stockProductId ?? item.productId;
  if (item.itemType === "Product" && stockProductId && item.qty > 0)
    return [{ productId: stockProductId, qty: item.qty }];
  if (item.itemType !== "Combo" || !item.components.length) return null;

  const quantities = [];
  for (const component of item.components) {
    if (
      component.totalQty !== component.qtyPerCombo * item.qty ||
      component.totalQty <= 0
    )
      return null;
    quantities.push({
      productId: component.productId,
      qty: component.totalQty,
    });
  }
  return quantities;
}

export function originalStockCosts(
  sale: ProfitSale,
  movements: ProfitMovement[],
): SaleStockCosts | null {
  const quantities = new Map<string, number>();
  for (const item of sale.items) {
    const stock = saleItemStockQuantities(item);
    if (!stock) return null;
    for (const { productId, qty } of stock)
      quantities.set(productId, (quantities.get(productId) ?? 0) + qty);
  }
  if (!quantities.size || !movements.length) return null;
  const covered: SaleStockCosts = new Map();
  for (const movement of movements) {
    if (
      !quantities.has(movement.productId) ||
      movement.physicalDelta >= 0 ||
      movement.unallocatedQty !== 0
    )
      return null;
    let allocatedQty = 0;
    let allocatedCost = 0;
    for (const allocation of movement.allocations) {
      if (
        allocation.qty >= 0 ||
        allocation.lot.productId !== movement.productId ||
        allocation.lot.unitCostAmountCents < 0
      )
        return null;
      allocatedQty -= allocation.qty;
      allocatedCost = safeAmount(
        allocatedCost +
          safeAmount(-allocation.qty * allocation.lot.unitCostAmountCents),
      );
    }
    if (allocatedQty !== -movement.physicalDelta) return null;
    const previous = covered.get(movement.productId);
    covered.set(movement.productId, {
      qty: (previous?.qty ?? 0) + allocatedQty,
      amountCents: safeAmount((previous?.amountCents ?? 0) + allocatedCost),
    });
  }
  if ([...quantities].some(([id, qty]) => covered.get(id)?.qty !== qty))
    return null;
  return covered;
}

export async function getSalesProfit(
  prisma: PrismaService,
  start: Date,
  end: Date,
): Promise<SalesProfitSummary> {
  return summarizeCostedSales(await getCostedSales(prisma, start, end));
}

export async function getCostedSales(
  prisma: PrismaService,
  start: Date,
  end: Date,
): Promise<CostedSale[]> {
  const deliveries = await getDeliveredSalesWithCosts(prisma, start, end);
  return deliveries.map(({ sale, deliveredAt, stockCosts }) => {
    const cost = stockCosts
      ? [...stockCosts.values()].reduce(
          (total, item) => safeAmount(total + item.amountCents),
          0,
        )
      : null;
    const revenue = safeAmount(sale.totalAmountCents);
    return {
      id: sale.id,
      number: sale.number,
      customerName: sale.customerName,
      saleDate: sale.date.toISOString(),
      deliveredAt,
      revenueAmountCents: revenue,
      costAmountCents: cost,
      profitAmountCents: cost === null ? null : safeAmount(revenue - cost),
      missingCost: cost === null,
    };
  });
}

export async function getDeliveredSalesWithCosts(
  prisma: PrismaService,
  start: Date,
  end: Date,
) {
  const delivered = await prisma.stockMovement.findMany({
    where: { ...originalSaleMovement, createdAt: { gte: start, lt: end } },
    select: { sourceId: true },
  });
  const sales = await prisma.sale.findMany({
    where: {
      status: "Confirmada",
      deliveryStatus: "Entregado",
      OR: [
        { date: { gte: start, lt: end } },
        {
          id: {
            in: [...new Set(delivered.map((movement) => movement.sourceId))],
          },
        },
      ],
    },
    include: profitSaleInclude,
  });
  const bySale = await getOriginalMovementsBySale(
    prisma,
    sales.map((sale) => sale.id),
  );

  const result = [];
  for (const sale of sales) {
    const saleMovements = bySale.get(sale.id) ?? [];
    // New sales are recognized at delivery. Legacy rows have no delivery
    // movement: keep them visible on their sale date with an unknown cost.
    const deliveredAt = saleMovements.reduce(
      (earliest, movement) => Math.min(earliest, movement.createdAt.getTime()),
      saleMovements.length ? Infinity : sale.date.getTime(),
    );
    if (deliveredAt < start.getTime() || deliveredAt >= end.getTime()) continue;
    result.push({
      sale,
      deliveredAt: new Date(deliveredAt).toISOString(),
      stockCosts: originalStockCosts(sale, saleMovements),
    });
  }
  return result.sort((left, right) => {
    if (left.deliveredAt !== right.deliveredAt)
      return left.deliveredAt < right.deliveredAt ? 1 : -1;
    return left.sale.id < right.sale.id ? 1 : left.sale.id > right.sale.id ? -1 : 0;
  });
}

export async function getOriginalMovementsBySale(
  prisma: PrismaService,
  saleIds: string[],
) {
  const movements = saleIds.length
    ? await prisma.stockMovement.findMany({
        where: { ...originalSaleMovement, sourceId: { in: saleIds } },
        include: profitMovementInclude,
      })
    : [];
  const bySale = new Map<string, ProfitMovement[]>();
  for (const movement of movements) {
    const group = bySale.get(movement.sourceId) ?? [];
    group.push(movement);
    bySale.set(movement.sourceId, group);
  }
  return bySale;
}

export function summarizeCostedSales(
  sales: readonly CostedSale[],
): SalesProfitSummary {
  let missingCostSalesCount = 0;
  let revenueAmountCents = 0;
  let knownCost = 0;
  for (const sale of sales) {
    revenueAmountCents = safeAmount(revenueAmountCents + sale.revenueAmountCents);
    if (sale.costAmountCents === null) missingCostSalesCount += 1;
    else knownCost = safeAmount(knownCost + sale.costAmountCents);
  }
  return {
    salesCount: sales.length,
    missingCostSalesCount,
    revenueAmountCents,
    costAmountCents: missingCostSalesCount ? null : knownCost,
    profitAmountCents: missingCostSalesCount
      ? null
      : safeAmount(revenueAmountCents - knownCost),
  };
}
