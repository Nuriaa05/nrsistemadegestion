import { BadRequestException, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";

import {
  StockRulesService,
  type StockReadModel,
} from "../../domain/stock-rules.service";
import { PricingSnapshot } from "../price-lists/pricing-resolver";
import { PrismaService } from "../../prisma/prisma.service";
import { getProductSales } from "./product-sales";
import type { SaleFinance } from "../sales/sale-finance";
import {
  getCostedSales,
  getSalesProfit,
  summarizeCostedSales,
} from "./sales-profit";
import {
  getSalesByClassification,
  type SalesClassificationFilters,
} from "./sales-by-classification";
import {
  createProfitBuckets,
  fillProfitBuckets,
  previousReportRange,
  resolveProfitGrouping,
  resolveProfitPagination,
  resolveProfitRange,
} from "./profit-report";

export type ReportsPeriod = "hour" | "month" | "90d" | "year";
export type SoldUnitsPeriod = "week" | "month";
export type ReportRange = "all" | "30d" | "90d" | "year";

const ARGENTINA_TIME_ZONE = "America/Argentina/Buenos_Aires";
const ARGENTINA_UTC_OFFSET_HOURS = 3;
const argentinaPartsFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: ARGENTINA_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  hour12: false,
  hourCycle: "h23",
});
const argentinaDateFormatter = new Intl.DateTimeFormat("es-AR", {
  timeZone: ARGENTINA_TIME_ZONE,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});
const argentinaMonthFormatter = new Intl.DateTimeFormat("es-AR", {
  timeZone: ARGENTINA_TIME_ZONE,
  month: "short",
  year: "numeric",
});

const reportSaleInclude = {
  paymentMethod: true,
  items: {
    include: { components: { orderBy: { productName: "asc" } } },
    orderBy: { productName: "asc" },
  },
} satisfies Prisma.SaleInclude;

type ReportSale = Prisma.SaleGetPayload<{ include: typeof reportSaleInclude }>;

type ReportPoint = {
  label: string;
  fullLabel: string;
  v: number;
};

type ModelCount = { model: string; qty: number };

function countModel(
  counts: Map<string, ModelCount>,
  model: string,
  qty: number,
) {
  const name = model.trim().replace(/\s+/g, " ");
  if (!name) return;
  const key = name.toLocaleLowerCase("es-AR");
  const existing = counts.get(key);
  if (existing) existing.qty += qty;
  else counts.set(key, { model: name, qty });
}

function mostUnitsFirst(counts: Map<string, ModelCount>) {
  return [...counts.values()].sort(
    (a, b) =>
      b.qty - a.qty ||
      a.model.localeCompare(b.model, "es-AR", { numeric: true }),
  );
}

type Bucket = ReportPoint & {
  start: Date;
  end: Date;
};

export type ReportSaleResponse = {
  customerId: string | null;
  customerName: string | null;
  customerPhone: string | null;
  paymentTerms: string | null;
  finance?: SaleFinance;
  pricingSnapshot: PricingSnapshot | null;
  id: string;
  number: string;
  date: string;
  deliveryStatus: string;
  status: string;
  paymentMethodId: string | null;
  payment: string;
  items: Array<{
    id: string;
    productId: string | null;
    comboId: string | null;
    itemType: string;
    productName: string;
    name: string;
    barcode: string;
    qty: number;
    unitPriceAmountCents: number;
    lineTotalAmountCents: number;
    comboDiscountAmountCents: number;
    components: Array<{
      productId: string;
      productName: string;
      name: string;
      barcode: string;
      qtyPerCombo: number;
      qty: number;
    }>;
  }>;
  totalAmountCents: number;
  subtotalAmountCents: number;
  discountAmountCents: number;
  netAmountCents: number;
  surchargeBasisPoints: number;
  surchargeAmountCents: number;
  couponId: string | null;
  couponCode: string | null;
  couponType: string | null;
  couponBasisPoints: number | null;
  couponValueAmountCents: number | null;
  cashReceivedAmountCents: number | null;
  changeAmountCents: number | null;
  cancelReason: string | null;
};

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stockRulesService: StockRulesService,
  ) {}

  async getProfitReport(from?: string, to?: string, groupBy?: string) {
    const { start, end } = resolveProfitRange(from, to);
    const grouping = resolveProfitGrouping(groupBy);
    const buckets = createProfitBuckets(start, end, grouping);
    const previous = previousReportRange(start, end);
    const [sales, previousSummary] = await Promise.all([
      getCostedSales(this.prisma, start, end),
      previous && getSalesProfit(this.prisma, previous.start, previous.end),
    ]);
    return {
      from: start.toISOString(),
      to: end.toISOString(),
      groupBy: grouping,
      summary: summarizeCostedSales(sales),
      previous:
        previous && previousSummary
          ? {
              from: previous.start.toISOString(),
              to: previous.end.toISOString(),
              summary: previousSummary,
            }
          : null,
      buckets: fillProfitBuckets(buckets, sales),
    };
  }

  async getSalesByClassification(
    from?: string,
    to?: string,
    groupBy: string = "category",
    filters: SalesClassificationFilters = {},
  ) {
    if (groupBy !== "category" && groupBy !== "subcategory")
      throw new BadRequestException("Elegí agrupar por rubro o subrubro.");
    const { start, end } = resolveProfitRange(from, to);
    return getSalesByClassification(this.prisma, start, end, groupBy, filters);
  }

  async getProfitSales(
    from?: string,
    to?: string,
    page?: string,
    pageSize?: string,
  ) {
    const { start, end } = resolveProfitRange(from, to);
    const pagination = resolveProfitPagination(page, pageSize);
    const sales = await getCostedSales(this.prisma, start, end);
    const offset = (pagination.page - 1) * pagination.pageSize;
    return {
      from: start.toISOString(),
      to: end.toISOString(),
      ...pagination,
      total: sales.length,
      totalPages: Math.ceil(sales.length / pagination.pageSize),
      summary: summarizeCostedSales(sales),
      items: sales.slice(offset, offset + pagination.pageSize),
    };
  }

  async getDashboardSummary() {
    const now = new Date();
    const todayStart = startOfArgentinaDay(now);
    const tomorrowStart = addDays(todayStart, 1);
    const monthStart = startOfArgentinaMonth(now);
    const nextMonthStart = addMonths(monthStart, 1);

    const [
      todaySales,
      monthlySales,
      recentSales,
      pendingDeliveries,
      stockRows,
      products,
      todayProfit,
    ] = await Promise.all([
      this.findConfirmedSalesBetween(todayStart, tomorrowStart),
      this.findConfirmedSalesBetween(monthStart, nextMonthStart),
      this.prisma.sale.findMany({
        where: { status: "Confirmada" },
        include: reportSaleInclude,
        orderBy: { date: "desc" },
        take: 6,
      }),
      this.prisma.sale.findMany({
        where: {
          status: "Confirmada",
          deliveryStatus: "Pendiente",
        },
        include: reportSaleInclude,
        orderBy: { date: "desc" },
      }),
      this.stockRulesService.getStockForProducts(),
      this.prisma.product.findMany({
        where: { archived: false },
        select: {
          id: true,
          costAmountCents: true,
          physicalStock: true,
        },
      }),
      getSalesProfit(this.prisma, todayStart, tomorrowStart),
    ]);

    const alertProductIds = await this.stockRulesService.getStockAlertProductIds(
      stockRows,
      now,
    );
    const stockAlerts = stockRows.filter((row) =>
      alertProductIds.has(row.productId),
    );

    return {
      todayProfit,
      todayTotalAmountCents: sumSales(todaySales),
      monthlyTotalAmountCents: sumSales(monthlySales),
      confirmedSalesCount: todaySales.length,
      stockValueAmountCents: stockRows.reduce(
        (sum, row) => sum + row.totalValueCents,
        0,
      ),
      productCount: products.length,
      recentSales: recentSales.map((sale) => this.serializeSale(sale)),
      pendingDeliveries: pendingDeliveries.map((sale) =>
        this.serializeSale(sale),
      ),
      pendingDeliveriesTotalAmountCents: sumSales(pendingDeliveries),
      stockAlertsCount: stockAlerts.length,
      stockAlerts: this.getStockAlerts(stockAlerts),
    };
  }

  async getCommercialSummary(fromInput?: string, toInput?: string) {
    this.getReportSalesWhere(undefined, fromInput, toInput);
    const hasDates = fromInput !== undefined;
    const now = hasDates
      ? new Date(new Date(toInput!).getTime() - 1)
      : new Date();
    const todayStart = startOfArgentinaDay(now);
    const tomorrowStart = addDays(todayStart, 1);
    const monthStart = hasDates
      ? new Date(fromInput!)
      : startOfArgentinaMonth(now);
    const periodEnd = hasDates ? new Date(toInput!) : tomorrowStart;
    const dayComparison = hasDates ? null : previousReportRange(todayStart, tomorrowStart);
    const monthComparison = previousReportRange(monthStart, periodEnd);

    const [dailySales, monthlySales, registeredPurchases, productCount, previousDay, previousPeriod] =
      await Promise.all([
        this.findConfirmedSalesBetween(
          hasDates && monthStart > todayStart ? monthStart : todayStart,
          hasDates && periodEnd < tomorrowStart
            ? periodEnd
            : tomorrowStart,
        ),
        this.findConfirmedSalesBetween(monthStart, periodEnd),
        this.prisma.purchase.findMany({
          where: {
            status: "Registrada",
            date: {
              gte: monthStart,
              lt: periodEnd,
            },
          },
          select: { totalAmountCents: true },
        }),
        this.prisma.product.count({ where: { archived: false } }),
        dayComparison && this.prisma.sale.aggregate({
          where: { status: "Confirmada", date: { gte: dayComparison.start, lt: dayComparison.end } },
          _sum: { totalAmountCents: true },
        }),
        monthComparison && this.getCommercialComparison(monthComparison),
      ]);

    const monthlyTotalAmountCents = sumSales(monthlySales);
    const monthlyPurchasesAmountCents = registeredPurchases.reduce(
      (sum, purchase) => sum + purchase.totalAmountCents,
      0,
    );
    const pendingSales = monthlySales.filter(
      (sale) => sale.deliveryStatus === "Pendiente",
    );

    return {
      sales: monthlySales.map((sale) => this.serializeSale(sale)),
      dailyTotalAmountCents: sumSales(dailySales),
      monthlyTotalAmountCents,
      monthlyPurchasesAmountCents,
      unitsSold: monthlySales.reduce(
        (units, sale) => sale.items.reduce((total, item) => total + item.qty, units),
        0,
      ),
      comparison: {
        day: dayComparison && previousDay
          ? {
              from: dayComparison.start.toISOString(),
              to: dayComparison.end.toISOString(),
              totalAmountCents: previousDay._sum.totalAmountCents ?? 0,
            }
          : null,
        period: previousPeriod,
      },
      salesPurchasesDifferenceAmountCents:
        monthlyTotalAmountCents - monthlyPurchasesAmountCents,
      deliveredSalesCount: monthlySales.filter(
        (sale) => sale.deliveryStatus === "Entregado",
      ).length,
      pendingSalesCount: pendingSales.length,
      pendingSalesTotalAmountCents: sumSales(pendingSales),
      productCount,
    };
  }

  private async getCommercialComparison(period: { start: Date; end: Date }) {
    const date = { gte: period.start, lt: period.end };
    const sale = { status: "Confirmada", date };
    const [sales, items, purchases] = await Promise.all([
      this.prisma.sale.aggregate({
        where: sale,
        _sum: { totalAmountCents: true },
        _count: { _all: true },
      }),
      this.prisma.saleItem.aggregate({
        where: { sale },
        _sum: { qty: true },
      }),
      this.prisma.purchase.aggregate({
        where: { status: "Registrada", date },
        _sum: { totalAmountCents: true },
      }),
    ]);
    return {
      from: period.start.toISOString(),
      to: period.end.toISOString(),
      salesCount: sales._count._all,
      unitsSold: items._sum.qty ?? 0,
      totalAmountCents: sales._sum.totalAmountCents ?? 0,
      purchasesAmountCents: purchases._sum.totalAmountCents ?? 0,
    };
  }

  async getSalesSeries(
    periodInput?: string,
    fromInput?: string,
    toInput?: string,
  ) {
    const requestedPeriod = this.parsePeriod(periodInput ?? "month");
    this.getReportSalesWhere(undefined, fromInput, toInput);
    const customSeries =
      fromInput !== undefined
        ? buildCustomBuckets(new Date(fromInput), new Date(toInput!))
        : null;
    const period = customSeries?.period ?? requestedPeriod;
    const buckets = customSeries?.buckets ?? buildBuckets(period, new Date());
    const sales = await this.prisma.sale.findMany({
      where: {
        status: "Confirmada",
        date: {
          gte: buckets[0].start,
          lt: buckets[buckets.length - 1].end,
        },
      },
      select: {
        date: true,
        totalAmountCents: true,
      },
    });

    return {
      period,
      meta: customSeries?.meta ?? getPeriodMeta(period),
      points: buckets.map((bucket) => ({
        label: bucket.label,
        fullLabel: bucket.fullLabel,
        from: bucket.start.toISOString(),
        to: bucket.end.toISOString(),
        v: sales
          .filter((sale) => sale.date >= bucket.start && sale.date < bucket.end)
          .reduce((sum, sale) => sum + sale.totalAmountCents, 0),
      })),
    };
  }

  async getSoldUnitsSeries(periodInput = "week") {
    if (periodInput !== "week" && periodInput !== "month") {
      throw new BadRequestException("Período de unidades no válido");
    }

    const now = new Date();
    const buckets = buildSoldUnitsBuckets(periodInput, now);
    const salesEnd = addDays(startOfArgentinaDay(now), 1);
    const sales = await this.prisma.sale.findMany({
      where: {
        status: "Confirmada",
        date: {
          gte: buckets[0].start,
          lt: salesEnd,
        },
      },
      select: {
        date: true,
        items: {
          select: {
            itemType: true,
            qty: true,
            components: { select: { totalQty: true } },
          },
        },
      },
    });

    return {
      period: periodInput,
      meta: {
        title: "Unidades vendidas",
        subtitle:
          periodInput === "week"
            ? "Semana actual"
            : `Unidades por mes, ${getArgentinaParts(now).year}`,
      },
      points: buckets.map((bucket) => ({
        label: bucket.label,
        fullLabel: bucket.fullLabel,
        from: bucket.start.toISOString(),
        to: bucket.end.toISOString(),
        units: sales
          .filter((sale) => sale.date >= bucket.start && sale.date < bucket.end)
          .reduce(
            (sum, sale) =>
              sum +
              sale.items.reduce(
                (itemSum, item) =>
                  itemSum +
                  (item.itemType === "Combo"
                    ? item.components.reduce(
                        (componentSum, component) =>
                          componentSum + component.totalQty,
                        0,
                      )
                    : item.qty),
                0,
              ),
            0,
          ),
      })),
    };
  }

  getProductSalesReport(
    range?: string,
    from?: string,
    to?: string,
    sort = "quantity",
    filters: SalesClassificationFilters = {},
  ) {
    return getProductSales(
      this.prisma,
      this.getReportSalesWhere(range, from, to),
      this.parseTopProductsSort(sort),
      filters,
    );
  }

  async getTopProducts(
    rangeInput?: string,
    fromInput?: string,
    toInput?: string,
    sortInput = "quantity",
    customerId?: string,
  ) {
    const saleWhere = this.getReportSalesWhere(rangeInput, fromInput, toInput);
    if (customerId !== undefined) {
      if (typeof customerId !== "string" || !customerId.trim())
        throw new BadRequestException("Seleccioná un cliente válido.");
      saleWhere.customerId = customerId;
    }
    const sort = this.parseTopProductsSort(sortInput);
    const items = await this.prisma.saleItem.findMany({
      where: { sale: saleWhere },
      include: {
        components: { orderBy: { productName: "asc" } },
      },
    });
    const byVisibleItem = new Map<
      string,
      {
        productId: string | null;
        comboId: string | null;
        itemType: string;
        name: string;
        qty: number;
        totalAmountCents: number;
        components: Map<
          string,
          {
            productId: string;
            name: string;
            barcode: string;
            qty: number;
          }
        >;
      }
    >();

    for (const item of items) {
      const key =
        item.itemType === "Combo"
          ? `Combo:${item.comboId ?? item.productName}`
          : `Product:${item.productId ?? item.productName}`;
      const current = byVisibleItem.get(key) ?? {
        productId: item.productId,
        comboId: item.comboId,
        itemType: item.itemType,
        name: item.productName,
        qty: 0,
        totalAmountCents: 0,
        components: new Map(),
      };

      current.qty += item.qty;
      current.totalAmountCents += item.lineTotalAmountCents;

      for (const component of item.components) {
        const componentCurrent = current.components.get(
          component.productId,
        ) ?? {
          productId: component.productId,
          name: component.productName,
          barcode: component.barcode,
          qty: 0,
        };
        componentCurrent.qty += component.totalQty;
        current.components.set(component.productId, componentCurrent);
      }

      byVisibleItem.set(key, current);
    }

    return [...byVisibleItem.values()]
      .map((item) => ({
        productId: item.productId,
        comboId: item.comboId,
        itemType: item.itemType,
        name: item.name,
        qty: item.qty,
        totalAmountCents: item.totalAmountCents,
        components: [...item.components.values()],
      }))
      .sort((a, b) =>
        sort === "quantity"
          ? b.qty - a.qty ||
            b.totalAmountCents - a.totalAmountCents ||
            a.name.localeCompare(b.name)
          : b.totalAmountCents - a.totalAmountCents ||
            b.qty - a.qty ||
            a.name.localeCompare(b.name),
      );
  }

  async getModelRankings(from?: string, to?: string) {
    const sales = await this.prisma.sale.findMany({
      where: {
        ...this.getReportSalesWhere(undefined, from, to),
        OR: [
          { customer: { phoneModel: { not: null } } },
          {
            deliveryStatus: "Entregado",
            items: { some: { cutModels: { not: null } } },
          },
        ],
      },
      select: {
        deliveryStatus: true,
        customer: { select: { phoneModel: true } },
        items: {
          select: {
            qty: true,
            cutModels: true,
            components: { select: { totalQty: true } },
          },
        },
      },
      orderBy: { date: "asc" },
    });
    const accessories = new Map<string, ModelCount>();
    const cuts = new Map<string, ModelCount>();
    for (const sale of sales) {
      const customerModel = sale.customer?.phoneModel;
      for (const item of sale.items) {
        if (item.cutModels) {
          if (sale.deliveryStatus !== "Entregado") continue;
          for (const { model, qty } of JSON.parse(
            item.cutModels,
          ) as ModelCount[])
            countModel(cuts, model, qty);
        } else if (customerModel) {
          const qty = item.components.length
            ? item.components.reduce(
                (total, component) => total + component.totalQty,
                0,
              )
            : item.qty;
          countModel(accessories, customerModel, qty);
        }
      }
    }
    return {
      accessories: mostUnitsFirst(accessories),
      cuts: mostUnitsFirst(cuts),
    };
  }

  async getCustomerPurchases(from?: string, to?: string) {
    const saleWhere = this.getReportSalesWhere(undefined, from, to);
    const customers = await this.prisma.customer.findMany({
      where: { sales: { some: saleWhere } },
      select: {
        id: true,
        name: true,
        phone: true,
        _count: { select: { sales: { where: saleWhere } } },
      },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    });
    return customers.map(({ _count, ...customer }) => ({
      ...customer,
      purchases: _count.sales,
    }));
  }

  async getProductConsumption(
    rangeInput?: string,
    fromInput?: string,
    toInput?: string,
    filmPacksOnly = false,
  ) {
    const sale = this.getReportSalesWhere(rangeInput, fromInput, toInput);
    if (filmPacksOnly) sale.deliveryStatus = "Entregado";
    const [items, packs] = await Promise.all([
      this.prisma.saleItem.findMany({
        where: { sale },
        include: {
          sale: { select: { deliveryStatus: true } },
          components: true,
          stockProduct: { select: { name: true } },
        },
      }),
      filmPacksOnly
        ? this.prisma.product.findMany({
            where: { isFilmPack: true },
            select: { id: true, name: true },
          })
        : [],
    ]);
    const packNames = new Map(packs.map(({ id, name }) => [id, name]));
    const byProduct = new Map<
      string,
      {
        productId: string;
        name: string;
        directQty: number;
        comboQty: number;
        deliveredQty: number;
        reservedQty: number;
        totalQty: number;
      }
    >();

    const addConsumption = (
      productId: string,
      name: string,
      qty: number,
      source: "direct" | "combo",
      deliveryStatus: string,
    ) => {
      const packName = packNames.get(productId);
      if (filmPacksOnly && packName === undefined) return;
      const current = byProduct.get(productId) ?? {
        productId,
        name: packName ?? name,
        directQty: 0,
        comboQty: 0,
        deliveredQty: 0,
        reservedQty: 0,
        totalQty: 0,
      };

      if (source === "direct") current.directQty += qty;
      else current.comboQty += qty;

      if (deliveryStatus === "Pendiente") current.reservedQty += qty;
      else current.deliveredQty += qty;
      current.totalQty += qty;
      byProduct.set(productId, current);
    };

    for (const item of items) {
      if (item.itemType === "Combo") {
        for (const component of item.components) {
          addConsumption(
            component.productId,
            component.productName,
            component.totalQty,
            "combo",
            item.sale.deliveryStatus,
          );
        }
        continue;
      }

      const stockProductId = item.stockProductId ?? item.productId;
      if (stockProductId) {
        addConsumption(
          stockProductId,
          item.stockProduct?.name ?? item.productName,
          item.qty,
          "direct",
          item.sale.deliveryStatus,
        );
      }
    }

    return [...byProduct.values()].sort(
      (a, b) => b.totalQty - a.totalQty || a.name.localeCompare(b.name),
    );
  }

  async getSalesExport(
    rangeInput?: string,
    fromInput?: string,
    toInput?: string,
  ) {
    const sales = await this.prisma.sale.findMany({
      where: this.getReportSalesWhere(rangeInput, fromInput, toInput),
      include: reportSaleInclude,
      orderBy: [{ date: "desc" }, { id: "desc" }],
    });

    return sales.map((sale) => this.serializeSale(sale));
  }

  async getPaymentMethodsBreakdown(fromInput?: string, toInput?: string) {
    const saleWhere = this.getReportSalesWhere(undefined, fromInput, toInput);
    const combinedSale = { paymentMethodId: null, paymentMethodName: "Combinado" };
    const [paymentMethods, groupedSales, groupedPayments] = await Promise.all([
      this.prisma.paymentMethod.findMany({ orderBy: { id: "asc" } }),
      this.prisma.sale.groupBy({
        by: ["paymentMethodId", "paymentMethodName"],
        where: { AND: [saleWhere, { NOT: combinedSale }] },
        _count: { _all: true },
        _sum: { totalAmountCents: true },
      }),
      this.prisma.collection.groupBy({
        by: ["paymentMethodId", "paymentMethodName"],
        where: { kind: "Immediate", sale: { AND: [saleWhere, combinedSale] } },
        _count: { _all: true },
        _sum: { amountCents: true },
      }),
    ]);
    const grouped = [
      ...groupedSales,
      ...groupedPayments.map((part) => ({
        ...part,
        _sum: { totalAmountCents: part._sum.amountCents },
      })),
    ];
    const currentNameById = new Map(
      paymentMethods.map((method) => [method.id, method.name]),
    );
    const rowsByHistoricalLabel = new Map<
      string,
      {
        paymentMethodId: string;
        label: string;
        totalAmountCents: number;
        salesCount: number;
      }
    >();

    for (const sale of grouped) {
      const label =
        sale.paymentMethodName ||
        currentNameById.get(sale.paymentMethodId ?? "") ||
        sale.paymentMethodId ||
        "Cuotas directas";
      const key = `${sale.paymentMethodId}:${label}`;
      const current = rowsByHistoricalLabel.get(key) ?? {
        paymentMethodId: sale.paymentMethodId ?? "direct-installments",
        label,
        totalAmountCents: 0,
        salesCount: 0,
      };
      current.totalAmountCents += sale._sum.totalAmountCents ?? 0;
      current.salesCount += sale._count._all;
      rowsByHistoricalLabel.set(key, current);
    }

    const paymentIdsWithSales = new Set(
      grouped.map((sale) => sale.paymentMethodId),
    );
    for (const method of paymentMethods) {
      if (!paymentIdsWithSales.has(method.id)) {
        rowsByHistoricalLabel.set(`${method.id}:${method.name}`, {
          paymentMethodId: method.id,
          label: method.name,
          totalAmountCents: 0,
          salesCount: 0,
        });
      }
    }

    const rows = [...rowsByHistoricalLabel.values()].sort(
      (a, b) =>
        a.paymentMethodId.localeCompare(b.paymentMethodId) ||
        a.label.localeCompare(b.label),
    );
    const grandTotalAmountCents = rows.reduce(
      (sum, row) => sum + row.totalAmountCents,
      0,
    );

    return rows.map((row) => ({
      ...row,
      pct:
        grandTotalAmountCents > 0
          ? Math.round((row.totalAmountCents / grandTotalAmountCents) * 100)
          : 0,
    }));
  }

  private findConfirmedSalesBetween(
    start: Date,
    end: Date,
  ): Promise<ReportSale[]> {
    return this.prisma.sale.findMany({
      where: {
        status: "Confirmada",
        date: {
          gte: start,
          lt: end,
        },
      },
      include: reportSaleInclude,
      orderBy: { date: "desc" },
    });
  }

  private getConfirmedSalesWhere(rangeInput: string): Prisma.SaleWhereInput {
    const range = this.parseReportRange(rangeInput);
    if (range === "all") return { status: "Confirmada" };

    const todayStart = startOfArgentinaDay(new Date());
    const end = addDays(todayStart, 1);
    const start =
      range === "30d"
        ? addDays(todayStart, -29)
        : range === "90d"
          ? addDays(todayStart, -89)
          : addMonths(startOfArgentinaMonth(new Date()), -11);

    return {
      status: "Confirmada",
      date: { gte: start, lt: end },
    };
  }

  private getReportSalesWhere(
    rangeInput?: string,
    fromInput?: string,
    toInput?: string,
  ): Prisma.SaleWhereInput {
    const hasRange = rangeInput !== undefined;
    const hasFrom = fromInput !== undefined;
    const hasTo = toInput !== undefined;

    if (hasRange && (hasFrom || hasTo)) {
      throw new BadRequestException(
        "No se puede combinar un rango predefinido con fechas exactas.",
      );
    }
    if (hasFrom !== hasTo) {
      throw new BadRequestException(
        "Las fechas desde y hasta deben enviarse juntas.",
      );
    }
    if (!hasFrom || !hasTo) {
      return this.getConfirmedSalesWhere(rangeInput ?? "all");
    }

    const from = new Date(fromInput);
    const to = new Date(toInput);
    if (
      Number.isNaN(from.getTime()) ||
      Number.isNaN(to.getTime()) ||
      from >= to
    ) {
      throw new BadRequestException("El intervalo de fechas no es válido.");
    }

    return {
      status: "Confirmada",
      date: { gte: from, lt: to },
    };
  }

  private parseTopProductsSort(input: string): "quantity" | "revenue" {
    if (input === "quantity" || input === "revenue") return input;

    throw new BadRequestException("Criterio de ranking no soportado.");
  }

  private getStockAlerts(stockRows: StockReadModel[]) {
    return stockRows
      .sort((a, b) => a.availableStock - b.availableStock)
      .slice(0, 5)
      .map((row) => ({
        productId: row.productId,
        barcode: row.barcode,
        productName: row.productName,
        name: row.productName,
        category: row.category,
        supplier: row.supplier,
        costAmountCents: row.costAmountCents,
        marginPct: row.marginPct,
        priceAmountCents: row.priceAmountCents,
        physicalStock: row.physicalStock,
        reservedStock: row.reservedStock,
        availableStock: row.availableStock,
        minStock: row.minStock,
      }));
  }

  private parsePeriod(period: string): ReportsPeriod {
    if (
      period === "hour" ||
      period === "month" ||
      period === "90d" ||
      period === "year"
    ) {
      return period;
    }

    throw new BadRequestException("Periodo de reporte no soportado.");
  }

  private parseReportRange(range: string): ReportRange {
    if (
      range === "all" ||
      range === "30d" ||
      range === "90d" ||
      range === "year"
    ) {
      return range;
    }

    throw new BadRequestException("Rango de reporte no soportado.");
  }

  private serializeSale(sale: ReportSale): ReportSaleResponse {
    return {
      id: sale.id,
      customerId: sale.customerId,
      customerName: sale.customerName,
      customerPhone: sale.customerPhone,
      paymentTerms: sale.paymentTerms,
      ...(sale.financeSnapshot
        ? { finance: JSON.parse(sale.financeSnapshot) as SaleFinance }
        : {}),
      pricingSnapshot: sale.pricingSnapshot
        ? (JSON.parse(sale.pricingSnapshot) as PricingSnapshot)
        : null,
      number: sale.number,
      date: sale.date.toISOString(),
      deliveryStatus: sale.deliveryStatus,
      status: sale.status,
      paymentMethodId: sale.paymentMethodId,
      payment:
        sale.paymentMethodName || sale.paymentMethod?.name || "Cuotas directas",
      items: sale.items.map((item) => ({
        id: item.id,
        productId: item.productId,
        comboId: item.comboId,
        itemType: item.itemType,
        productName: item.productName,
        name: item.productName,
        barcode: item.barcode,
        qty: item.qty,
        unitPriceAmountCents: item.unitPriceAmountCents,
        lineTotalAmountCents: item.lineTotalAmountCents,
        comboDiscountAmountCents: item.comboDiscountAmountCents,
        components: item.components.map((component) => ({
          productId: component.productId,
          productName: component.productName,
          name: component.productName,
          barcode: component.barcode,
          qtyPerCombo: component.qtyPerCombo,
          qty: component.totalQty,
        })),
      })),
      totalAmountCents: sale.totalAmountCents,
      subtotalAmountCents: sale.subtotalAmountCents,
      discountAmountCents: sale.discountAmountCents,
      netAmountCents: sale.subtotalAmountCents - sale.discountAmountCents,
      surchargeBasisPoints: sale.surchargeBasisPoints,
      surchargeAmountCents: sale.surchargeAmountCents,
      couponId: sale.couponId,
      couponCode: sale.couponCode,
      couponType: sale.couponType,
      couponBasisPoints: sale.couponBasisPoints,
      couponValueAmountCents: sale.couponValueAmountCents,
      cashReceivedAmountCents: sale.cashReceivedAmountCents,
      changeAmountCents: sale.changeAmountCents,
      cancelReason: sale.cancelReason,
    };
  }
}

function sumSales(sales: Array<{ totalAmountCents: number }>): number {
  return sales.reduce((sum, sale) => sum + sale.totalAmountCents, 0);
}

function getPeriodMeta(period: ReportsPeriod) {
  const meta: Record<ReportsPeriod, { title: string; subtitle: string }> = {
    hour: {
      title: "Ventas por hora",
      subtitle: "Hoy por hora",
    },
    month: {
      title: "Ventas por períodos de 3 días",
      subtitle: "Últimos 30 días",
    },
    "90d": {
      title: "Ventas semanales",
      subtitle: "Últimos 90 días",
    },
    year: {
      title: "Ventas mensuales",
      subtitle: "Últimos 12 meses",
    },
  };

  return meta[period];
}

function buildSoldUnitsBuckets(
  period: SoldUnitsPeriod,
  now: Date,
): Omit<Bucket, "v">[] {
  const today = startOfArgentinaDay(now);
  const { year } = getArgentinaParts(now);
  const first =
    period === "week"
      ? addDays(today, -((today.getUTCDay() + 6) % 7))
      : argentinaLocalToUtc(year, 1, 1);
  const count = period === "week" ? 7 : 12;
  const labelFormatter = new Intl.DateTimeFormat("es-AR", {
    timeZone: ARGENTINA_TIME_ZONE,
    ...(period === "week" ? { weekday: "short" } : { month: "short" }),
  });

  return Array.from({ length: count }, (_, index) => {
    const start =
      period === "week" ? addDays(first, index) : addMonths(first, index);
    const next = period === "week" ? addDays(start, 1) : addMonths(start, 1);
    const label = labelFormatter.format(start).replace(/\.$/, "").slice(0, 3);

    return {
      label: label[0].toLocaleUpperCase("es-AR") + label.slice(1),
      fullLabel:
        period === "week"
          ? formatArgentinaDate(start)
          : formatArgentinaMonth(start),
      start,
      end: next,
    };
  });
}

function buildCustomBuckets(from: Date, to: Date) {
  const days = (to.getTime() - from.getTime()) / (24 * 60 * 60 * 1000);
  const period: ReportsPeriod =
    days <= 1 ? "hour" : days <= 31 ? "month" : days <= 180 ? "90d" : "year";
  const titles: Record<ReportsPeriod, string> = {
    hour: "Ventas por hora",
    month: "Ventas por día",
    "90d": "Ventas semanales",
    year: "Ventas mensuales",
  };
  const monthStep = Math.max(1, Math.ceil(days / 3652.5));
  const buckets: Bucket[] = [];
  for (let start = from; start < to; ) {
    const next =
      period === "hour"
        ? addHours(start, 1)
        : period === "month"
          ? addDays(start, 1)
          : period === "90d"
            ? addDays(start, 7)
            : addMonths(startOfArgentinaMonth(start), monthStep);
    const end = next > to ? to : next;
    const fullLabel =
      period === "hour"
        ? `${formatArgentinaDate(start)} ${String(getArgentinaParts(start).hour).padStart(2, "0")}:00`
        : formatArgentinaRange(start, end);
    buckets.push({
      label:
        period === "hour"
          ? `${String(getArgentinaParts(start).hour).padStart(2, "0")}:00`
          : period === "year"
            ? formatArgentinaMonth(start)
            : formatArgentinaDate(start).slice(0, 5),
      fullLabel,
      start,
      end,
      v: 0,
    });
    start = end;
  }
  return {
    period,
    meta: { title: titles[period], subtitle: formatArgentinaRange(from, to) },
    buckets,
  };
}

function buildBuckets(period: ReportsPeriod, now: Date): Bucket[] {
  if (period === "hour") {
    const firstStart = startOfArgentinaDay(now);

    return Array.from({ length: 24 }, (_, index) => {
      const start = addHours(firstStart, index);
      const end = addHours(start, 1);

      return {
        label: `${index.toString().padStart(2, "0")}:00`,
        fullLabel: `${formatArgentinaDate(start)} ${index
          .toString()
          .padStart(2, "0")}:00`,
        start,
        end,
        v: 0,
      };
    });
  }

  if (period === "month") {
    const firstStart = addDays(startOfArgentinaDay(now), -29);

    return Array.from({ length: 10 }, (_, index) => {
      const start = addDays(firstStart, index * 3);
      const end = addDays(start, 3);
      const startDay = index * 3 + 1;

      return {
        label: `${startDay}-${startDay + 2}`,
        fullLabel: formatArgentinaRange(start, end),
        start,
        end,
        v: 0,
      };
    });
  }

  if (period === "90d") {
    const firstStart = addDays(startOfArgentinaDay(now), -89);

    return Array.from({ length: 13 }, (_, index) => {
      const start = addDays(firstStart, index * 7);
      const end =
        index === 12 ? addDays(startOfArgentinaDay(now), 1) : addDays(start, 7);

      return {
        label: `S${index + 1}`,
        fullLabel: formatArgentinaRange(start, end),
        start,
        end,
        v: 0,
      };
    });
  }

  const currentMonthStart = startOfArgentinaMonth(now);
  const firstStart = addMonths(currentMonthStart, -11);

  return Array.from({ length: 12 }, (_, index) => {
    const start = addMonths(firstStart, index);
    const end = addMonths(start, 1);

    return {
      label: formatArgentinaMonth(start),
      fullLabel: formatArgentinaMonth(start),
      start,
      end,
      v: 0,
    };
  });
}

function startOfArgentinaDay(date: Date): Date {
  const parts = getArgentinaParts(date);
  return argentinaLocalToUtc(parts.year, parts.month, parts.day);
}

function startOfArgentinaMonth(date: Date): Date {
  const parts = getArgentinaParts(date);
  return argentinaLocalToUtc(parts.year, parts.month, 1);
}

function getArgentinaParts(date: Date) {
  const entries = argentinaPartsFormatter
    .formatToParts(date)
    .filter((part) => part.type !== "literal")
    .map((part) => [part.type, Number(part.value)] as const);
  const parts = Object.fromEntries(entries) as {
    year: number;
    month: number;
    day: number;
    hour: number;
  };

  return parts;
}

function argentinaLocalToUtc(
  year: number,
  month: number,
  day: number,
  hour = 0,
): Date {
  return new Date(
    Date.UTC(year, month - 1, day, hour + ARGENTINA_UTC_OFFSET_HOURS),
  );
}

function formatArgentinaDate(date: Date): string {
  return argentinaDateFormatter.format(date);
}

function formatArgentinaMonth(date: Date): string {
  return argentinaMonthFormatter.format(date);
}

function formatArgentinaRange(start: Date, exclusiveEnd: Date): string {
  const inclusiveEnd = new Date(exclusiveEnd.getTime() - 1);
  return `${formatArgentinaDate(start)} al ${formatArgentinaDate(inclusiveEnd)}`;
}

function addHours(date: Date, hours: number): Date {
  return new Date(date.getTime() + hours * 60 * 60 * 1000);
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

function addMonths(date: Date, months: number): Date {
  const next = new Date(date);
  next.setUTCMonth(next.getUTCMonth() + months);
  return next;
}
