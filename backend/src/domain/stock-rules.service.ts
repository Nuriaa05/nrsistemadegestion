import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";

import { PrismaService } from "../prisma/prisma.service";

export type StockRulesClient = PrismaService | Prisma.TransactionClient;

const RECENT_SALE_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

const stockProductInclude = {
  category: { select: { id: true, name: true } },
  subcategory: { select: { id: true, name: true } },
  supplier: { select: { id: true, name: true } },
} satisfies Prisma.ProductInclude;

export type StockProduct = Prisma.ProductGetPayload<{
  include: typeof stockProductInclude;
}>;

export type StockValuation = {
  paidQty: number;
  creditQty: number;
  unclassifiedQty: number;
  paidValueCents: number;
  creditValueCents: number;
  unclassifiedValueCents: number;
  totalValueCents: number;
};

export type StockReadModel = StockValuation & {
  productId: string;
  barcode: string | null;
  productName: string;
  category: { id: string; name: string };
  subcategory: { id: string; name: string } | null;
  supplier: { id: string; name: string } | null;
  costAmountCents: number;
  marginPct: number;
  priceAmountCents: number;
  physicalStock: number;
  reservedStock: number;
  availableStock: number;
  minStock: number;
  idealStock: number | null;
  archived: boolean;
  isFilmPack?: boolean;
  saleEnabled: boolean;
  requiresCutModel: boolean;
};

@Injectable()
export class StockRulesService {
  constructor(private readonly prisma: PrismaService) {}

  async getReservedStockByProductIds(
    productIds?: string[],
    client: StockRulesClient = this.prisma,
  ): Promise<Map<string, number>> {
    if (productIds?.length === 0) {
      return new Map();
    }

    const productFilter = productIds && { productId: { in: productIds } };
    const [groupedProductItems, groupedComboComponents, reservedOrders] =
      await Promise.all([
        client.saleItem.groupBy({
          by: ["productId"],
          where: {
            ...productFilter,
            itemType: "Product",
            sale: {
              status: "Confirmada",
              deliveryStatus: "Pendiente",
            },
          },
          _sum: {
            qty: true,
          },
        }),
        client.saleItemComponent.groupBy({
          by: ["productId"],
          where: {
            ...productFilter,
            saleItem: {
              sale: {
                status: "Confirmada",
                deliveryStatus: "Pendiente",
              },
            },
          },
          _sum: {
            totalQty: true,
          },
        }),
        this.getOrderReservations(productIds, client),
      ]);

    const reservedByProduct = new Map(reservedOrders);

    for (const item of groupedProductItems) {
      if (!item.productId) continue;
      reservedByProduct.set(
        item.productId,
        (reservedByProduct.get(item.productId) ?? 0) + (item._sum.qty ?? 0),
      );
    }

    for (const component of groupedComboComponents) {
      reservedByProduct.set(
        component.productId,
        (reservedByProduct.get(component.productId) ?? 0) +
          (component._sum.totalQty ?? 0),
      );
    }

    return reservedByProduct;
  }

  async getOrderReservations(
    productIds: string[] | undefined,
    client: StockRulesClient,
  ) {
    const rows = await client.salesOrderItem.groupBy({
      by: ["productId"],
      where: {
        ...(productIds && { productId: { in: productIds } }),
        order: { status: "Reserved" },
      },
      _sum: { qty: true },
    });
    return new Map(rows.map((row) => [row.productId, row._sum.qty ?? 0]));
  }

  async getStockForProducts(
    productIds?: string[],
    client: StockRulesClient = this.prisma,
  ): Promise<StockReadModel[]> {
    if (productIds?.length === 0) return [];

    const [products, reservedByProduct, lots] = await Promise.all([
      client.product.findMany({
        where: { filmPackId: null, ...(productIds && { id: { in: productIds } }) },
        include: stockProductInclude,
        orderBy: { name: "asc" },
      }),
      this.getReservedStockByProductIds(productIds, client),
      client.inventoryLot.findMany({
        where: {
          ...(productIds && { productId: { in: productIds } }),
          remainingQty: { gt: 0 },
        },
        select: {
          productId: true,
          classification: true,
          remainingQty: true,
          unitCostAmountCents: true,
        },
      }),
    ]);
    const valuations = new Map<string, StockValuation>();
    for (const lot of lots) {
      const value = valuations.get(lot.productId) ?? this.emptyValuation();
      const amount = lot.remainingQty * lot.unitCostAmountCents;
      if (lot.classification === "Pagada") {
        value.paidQty += lot.remainingQty;
        value.paidValueCents += amount;
      } else if (lot.classification === "Credito") {
        value.creditQty += lot.remainingQty;
        value.creditValueCents += amount;
      } else {
        value.unclassifiedQty += lot.remainingQty;
        value.unclassifiedValueCents += amount;
      }
      value.totalValueCents += amount;
      valuations.set(lot.productId, value);
    }
    return products.map((product) => ({
      ...this.toStockReadModel(product, reservedByProduct.get(product.id) ?? 0),
      ...(valuations.get(product.id) ?? this.emptyValuation()),
    }));
  }

  async getStockAlertProductIds(rows: StockReadModel[], now = new Date()) {
    const recentSales = await this.prisma.sale.findMany({
      where: {
        status: "Confirmada",
        date: { gte: new Date(now.getTime() - RECENT_SALE_WINDOW_MS), lte: now },
      },
      select: {
        items: {
          select: {
            productId: true,
            stockProductId: true,
            components: { select: { productId: true } },
          },
        },
      },
    });
    const recentlySold = new Set<string>();
    for (const sale of recentSales) {
      for (const item of sale.items) {
        const productId = item.stockProductId ?? item.productId;
        if (productId) recentlySold.add(productId);
        for (const component of item.components) {
          recentlySold.add(component.productId);
        }
      }
    }

    return new Set(
      rows
        .filter((row) => {
          if (row.archived) return false;
          return row.availableStock <= 0
            ? recentlySold.has(row.productId)
            : row.minStock > 0 && row.availableStock <= row.minStock;
        })
        .map((row) => row.productId),
    );
  }

  private emptyValuation(): StockValuation {
    return {
      paidQty: 0,
      creditQty: 0,
      unclassifiedQty: 0,
      paidValueCents: 0,
      creditValueCents: 0,
      unclassifiedValueCents: 0,
      totalValueCents: 0,
    };
  }

  private toStockReadModel(
    product: StockProduct,
    reservedStock: number,
  ): Omit<StockReadModel, keyof StockValuation> {
    return {
      productId: product.id,
      barcode: product.barcode,
      productName: product.name,
      category: {
        id: product.category.id,
        name: product.category.name,
      },
      subcategory: product.subcategory,
      supplier: product.supplier
        ? { id: product.supplier.id, name: product.supplier.name }
        : null,
      costAmountCents: product.costAmountCents,
      marginPct: product.marginPct,
      priceAmountCents: product.priceAmountCents,
      physicalStock: product.physicalStock,
      reservedStock,
      availableStock: product.physicalStock - reservedStock,
      minStock: product.minStock,
      idealStock: product.idealStock,
      archived: product.archived,
      saleEnabled: product.saleEnabled,
      requiresCutModel: product.requiresCutModel,
      ...(product.isFilmPack ? { isFilmPack: true } : {}),
    };
  }
}
