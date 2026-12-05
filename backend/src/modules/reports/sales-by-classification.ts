import type { PrismaService } from "../../prisma/prisma.service";
import { allocateSaleLines } from "./sale-line-amounts";
import { getDeliveredSalesWithCosts, safeAmount } from "./sales-profit";

export type SalesClassificationGrouping = "category" | "subcategory";
export type SalesClassificationFilters = {
  categoryId?: string;
  subcategoryId?: string;
};

type Classification = {
  category: { id: string; name: string };
  subcategory: { id: string; name: string } | null;
};
type Totals = {
  salesCount: number;
  units: number;
  revenueAmountCents: number;
  profitAmountCents: number | null;
};
type Row = Totals & {
  key: string;
  categoryName: string;
  subcategoryName: string | null;
};

function groupFor(
  product: Classification | undefined,
  isCombo: boolean,
  groupBy: SalesClassificationGrouping,
): Pick<Row, "key" | "categoryName" | "subcategoryName"> {
  if (isCombo) {
    return { key: "combos", categoryName: "Combos", subcategoryName: null };
  }
  const subcategory =
    groupBy === "subcategory" ? product?.subcategory : undefined;
  return {
    key: JSON.stringify([product?.category.id, subcategory?.id]),
    categoryName: product?.category.name ?? "Sin rubro identificado",
    subcategoryName:
      groupBy === "subcategory" ? (subcategory?.name ?? "Sin subrubro") : null,
  };
}

export async function getSalesByClassification(
  prisma: PrismaService,
  start: Date,
  end: Date,
  groupBy: SalesClassificationGrouping,
  { categoryId, subcategoryId }: SalesClassificationFilters,
) {
  const deliveries = await getDeliveredSalesWithCosts(prisma, start, end);
  const productIds = new Set<string>();
  for (const { sale } of deliveries) {
    for (const { productId } of sale.items)
      if (productId) productIds.add(productId);
  }
  const products = productIds.size
    ? await prisma.product.findMany({
        where: { id: { in: [...productIds] } },
        select: {
          id: true,
          category: { select: { id: true, name: true } },
          subcategory: { select: { id: true, name: true } },
        },
      })
    : [];
  const byProductId = new Map(products.map((product) => [product.id, product]));
  const groups = new Map<string, Row>();
  let salesCount = 0;

  for (const { sale, stockCosts } of deliveries) {
    const touched = new Set<Row>();

    for (const { item, revenue, cost } of allocateSaleLines(sale, stockCosts)) {
      const isCombo = item?.itemType === "Combo";
      const product =
        !isCombo && item?.productId
          ? byProductId.get(item.productId)
          : undefined;
      if (
        (categoryId && product?.category.id !== categoryId) ||
        (subcategoryId && product?.subcategory?.id !== subcategoryId)
      )
        continue;

      const group = groupFor(product, isCombo, groupBy);
      const row = groups.get(group.key) ?? {
        ...group,
        salesCount: 0,
        units: 0,
        revenueAmountCents: 0,
        profitAmountCents: 0,
      };
      row.units += item?.qty ?? 0;
      row.revenueAmountCents = safeAmount(row.revenueAmountCents + revenue);
      row.profitAmountCents =
        row.profitAmountCents === null || cost === null
          ? null
          : safeAmount(row.profitAmountCents + revenue - cost);
      groups.set(group.key, row);
      touched.add(row);
    }
    if (touched.size) salesCount += 1;
    for (const row of touched) row.salesCount += 1;
  }

  const rows = [...groups.values()].sort(
    (a, b) =>
      b.revenueAmountCents - a.revenueAmountCents ||
      a.categoryName.localeCompare(b.categoryName, "es-AR") ||
      (a.subcategoryName ?? "").localeCompare(b.subcategoryName ?? "", "es-AR"),
  );
  const summary: Totals = {
    salesCount,
    units: 0,
    revenueAmountCents: 0,
    profitAmountCents: 0,
  };
  for (const row of rows) {
    summary.units += row.units;
    summary.revenueAmountCents = safeAmount(
      summary.revenueAmountCents + row.revenueAmountCents,
    );
    summary.profitAmountCents =
      summary.profitAmountCents === null || row.profitAmountCents === null
        ? null
        : safeAmount(summary.profitAmountCents + row.profitAmountCents);
  }
  return { groupBy, summary, rows };
}
