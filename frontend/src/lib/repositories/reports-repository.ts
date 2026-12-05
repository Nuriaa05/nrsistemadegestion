import { apiClient } from "@/lib/api-client";
import type { Category, Product, Sale } from "@/lib/contracts";
import { amountCentsToPesos } from "@/lib/money";
import { toSale, type ApiSale } from "./sales-repository";

export type ReportsPeriod = "hour" | "month" | "90d" | "year";
export type SoldUnitsPeriod = "week" | "month";
export type SoldUnitsDataset = {
  period: SoldUnitsPeriod;
  meta: { title: string; subtitle: string };
  points: Array<{
    label: string;
    fullLabel: string;
    from: string;
    to: string;
    units: number;
  }>;
};
export type ReportRange = "all" | "30d" | "90d" | "year";
export type ReportDateRange = { from: string; to: string };
export type SalesClassificationGrouping = "category" | "subcategory";
export type SalesClassificationFilters = {
  categoryId?: string;
  subcategoryId?: string;
};
export type SalesClassificationTotals = {
  salesCount: number;
  units: number;
  revenueAmountCents: number;
  profitAmountCents: number | null;
};
export type SalesClassificationReport = {
  groupBy: SalesClassificationGrouping;
  summary: SalesClassificationTotals;
  rows: Array<
    SalesClassificationTotals & {
      key: string;
      categoryName: string;
      subcategoryName: string | null;
    }
  >;
};
export type ReportFilter = ReportRange | ReportDateRange;
export type TopProductsSort = "quantity" | "revenue";
export type ProductSalesTotals = {
  qty: number;
  revenueAmountCents: number;
  netAmountCents: number;
  costAmountCents: number | null;
  profitAmountCents: number | null;
  marginPct: number | null;
};
export type ProductSalesRow = ProductSalesTotals & {
  key: string;
  code: string;
  name: string;
  itemType: string;
  components: Array<{ name: string; qty: number }>;
  participationPct: number;
};
export type ProductSalesReport = {
  summary: ProductSalesTotals;
  rows: ProductSalesRow[];
};
export type TopProductsQuery = {
  range?: ReportRange;
  from?: string;
  to?: string;
  sort?: TopProductsSort;
  customerId?: string;
};

export type PhoneModelRankings = {
  accessories: Array<{ model: string; qty: number }>;
  cuts: Array<{ model: string; qty: number }>;
};

export type ReportPurchasingCustomer = {
  id: string;
  name: string;
  phone: string | null;
  purchases: number;
};

export type ReportSubPoint = {
  label: string;
  v: number;
  fullLabel: string;
};

export type ReportPoint = {
  label: string;
  v: number;
  fullLabel: string;
  from: string;
  to: string;
  children?: ReportSubPoint[];
};

export interface ReportProductBreakdownItem {
  name: string;
  qty: number;
  total: number;
  itemType?: "Product" | "Combo";
  components?: Array<{ productName: string; qty: number }>;
}

export interface ReportProductConsumptionItem {
  productId: string;
  name: string;
  directQty: number;
  comboQty: number;
  deliveredQty: number;
  reservedQty: number;
  totalQty: number;
}

type ApiStockAlert = {
  productId: string;
  barcode: string | null;
  productName: string;
  name: string;
  category: { id: string; name: string };
  supplier: { id: string; name: string } | null;
  costAmountCents: number;
  marginPct: number;
  priceAmountCents: number;
  physicalStock: number;
  reservedStock: number;
  availableStock: number;
  minStock: number;
};

type ApiDashboardSummary = {
  todayProfit?: {
    salesCount: number;
    missingCostSalesCount: number;
    revenueAmountCents: number;
    costAmountCents: number | null;
    profitAmountCents: number | null;
  };
  todayTotalAmountCents: number;
  monthlyTotalAmountCents: number;
  confirmedSalesCount: number;
  stockValueAmountCents: number;
  productCount: number;
  recentSales: ApiSale[];
  pendingDeliveries: ApiSale[];
  pendingDeliveriesTotalAmountCents: number;
  stockAlerts: ApiStockAlert[];
  stockAlertsCount: number;
};

type ApiCommercialSummary = {
  sales: ApiSale[];
  dailyTotalAmountCents: number;
  monthlyTotalAmountCents: number;
  monthlyPurchasesAmountCents: number;
  salesPurchasesDifferenceAmountCents: number;
  deliveredSalesCount: number;
  pendingSalesCount: number;
  pendingSalesTotalAmountCents: number;
  productCount: number;
  unitsSold: number;
  comparison?: {
    day: (ReportDateRange & { totalAmountCents: number }) | null;
    period:
      | (ReportDateRange & {
          salesCount: number;
          unitsSold: number;
          totalAmountCents: number;
          purchasesAmountCents: number;
        })
      | null;
  };
};

type ApiSeries = {
  period: ReportsPeriod;
  meta: { title: string; subtitle: string };
  points: Array<{
    label: string;
    fullLabel: string;
    from: string;
    to: string;
    v: number;
  }>;
};

type ApiTopProduct = {
  productId: string;
  itemType?: "Product" | "Combo";
  name: string;
  qty: number;
  totalAmountCents: number;
  components?: Array<{ productName?: string; name?: string; qty: number }>;
};

type ApiPaymentBreakdown = {
  paymentMethodId: string;
  label: string;
  totalAmountCents: number;
  salesCount: number;
  pct: number;
};

type ApiProductConsumption = ReportProductConsumptionItem;

const periodOptions: { id: ReportsPeriod; label: string }[] = [
  { id: "hour", label: "Hoy por hora" },
  { id: "month", label: "Últimos 30 días" },
  { id: "90d", label: "Últimos 90 días" },
  { id: "year", label: "Último año" },
];

const periodMeta: Record<ReportsPeriod, { title: string; subtitle: string }> = {
  hour: {
    title: "Ventas por hora",
    subtitle: "Hoy de 08:00 a 22:00",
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

const paymentColors = ["bg-primary", "bg-accent", "bg-success", "bg-warning"];
const VISIBLE_HOURLY_REPORT_START = 8;
const VISIBLE_HOURLY_REPORT_END = 22;

function toStockAlert(alert: ApiStockAlert): Product {
  return {
    itemType: "Product",
    id: alert.productId,
    barcode: alert.barcode ?? "",
    name: alert.name || alert.productName,
    categoryId: alert.category.id,
    category: alert.category.name as Category,
    supplierId: alert.supplier?.id ?? "",
    cost: amountCentsToPesos(alert.costAmountCents),
    marginPct: alert.marginPct,
    price: amountCentsToPesos(alert.priceAmountCents),
    stock: alert.physicalStock,
    reservedStock: alert.reservedStock,
    availableStock: alert.availableStock,
    minStock: alert.minStock,
  };
}

export const reportsRepository = {
  getProductSalesReport(
    filter: ReportFilter,
    sort: TopProductsSort,
    filters: SalesClassificationFilters = {},
  ): Promise<ProductSalesReport> {
    return apiClient.get("/reports/product-sales", {
      ...(typeof filter === "string" ? { range: filter } : filter),
      sort,
      ...filters,
    });
  },

  getSalesByClassification(
    dates: ReportDateRange,
    groupBy: SalesClassificationGrouping,
    filters: SalesClassificationFilters = {},
  ): Promise<SalesClassificationReport> {
    return apiClient.get("/reports/sales-by-classification", {
      ...dates,
      groupBy,
      ...filters,
    });
  },

  async getDashboardSummary() {
    const summary =
      await apiClient.get<ApiDashboardSummary>("/reports/dashboard");

    return {
      todayProfit: summary.todayProfit
        ? {
            salesCount: summary.todayProfit.salesCount,
            missingCostSalesCount: summary.todayProfit.missingCostSalesCount,
            revenue: amountCentsToPesos(summary.todayProfit.revenueAmountCents),
            cost:
              summary.todayProfit.costAmountCents === null
                ? null
                : amountCentsToPesos(summary.todayProfit.costAmountCents),
            profit:
              summary.todayProfit.profitAmountCents === null
                ? null
                : amountCentsToPesos(summary.todayProfit.profitAmountCents),
          }
        : null,
      todayTotal: amountCentsToPesos(summary.todayTotalAmountCents),
      monthlyTotal: amountCentsToPesos(summary.monthlyTotalAmountCents),
      confirmedSalesCount: summary.confirmedSalesCount,
      stockValue: amountCentsToPesos(summary.stockValueAmountCents),
      productCount: summary.productCount,
      recentSales: summary.recentSales.map(toSale),
      pendingDeliveries: summary.pendingDeliveries.map(toSale),
      pendingDeliveriesTotal: amountCentsToPesos(
        summary.pendingDeliveriesTotalAmountCents,
      ),
      stockAlerts: summary.stockAlerts.map(toStockAlert),
      stockAlertsCount: summary.stockAlertsCount,
    };
  },

  async getCommercialSummary(dates?: ReportDateRange) {
    const summary = await apiClient.get<ApiCommercialSummary>(
      "/reports/commercial",
      dates,
    );

    return {
      sales: summary.sales.map(toSale),
      dailyTotal: amountCentsToPesos(summary.dailyTotalAmountCents),
      monthlyTotal: amountCentsToPesos(summary.monthlyTotalAmountCents),
      monthlyPurchases: amountCentsToPesos(summary.monthlyPurchasesAmountCents),
      unitsSold: summary.unitsSold ?? 0,
      comparison: summary.comparison,
      salesPurchasesDifference: amountCentsToPesos(
        summary.salesPurchasesDifferenceAmountCents,
      ),
      deliveredSalesCount: summary.deliveredSalesCount,
      pendingSalesCount: summary.pendingSalesCount,
      pendingSalesTotal: amountCentsToPesos(
        summary.pendingSalesTotalAmountCents,
      ),
      productCount: summary.productCount,
    };
  },

  getPeriodOptions() {
    return periodOptions.map((option) => ({ ...option }));
  },

  getPeriodMeta(period: ReportsPeriod) {
    return { ...periodMeta[period] };
  },

  async getSalesDataset(
    period: ReportsPeriod,
    dates?: ReportDateRange,
  ): Promise<ReportPoint[]> {
    return (await this.getSalesReport(period, dates)).points;
  },

  async getSalesReport(period: ReportsPeriod, dates?: ReportDateRange) {
    const series = await apiClient.get<ApiSeries>("/reports/sales-series", {
      period,
      ...dates,
    });

    const points = (
      dates ? series.points : getVisibleReportPoints(period, series.points)
    ).map((point) => ({
      label: point.label,
      fullLabel: point.fullLabel,
      from: point.from,
      to: point.to,
      v: amountCentsToPesos(point.v),
    }));
    return { meta: dates ? series.meta : this.getPeriodMeta(period), points };
  },

  async getSoldUnitsDataset(
    period: SoldUnitsPeriod,
  ): Promise<SoldUnitsDataset> {
    return apiClient.get<SoldUnitsDataset>("/reports/units-series", { period });
  },

  async getBestSellingProducts(
    query: TopProductsQuery | ReportRange = {
      range: "all",
      sort: "quantity",
    },
  ): Promise<ReportProductBreakdownItem[]> {
    const params =
      typeof query === "string"
        ? { range: query, sort: "quantity" as const }
        : { sort: "quantity" as const, ...query };
    const products = await apiClient.get<ApiTopProduct[]>(
      "/reports/top-products",
      params,
    );
    return products.map((product) => ({
      name: product.name,
      qty: product.qty,
      total: amountCentsToPesos(product.totalAmountCents),
      itemType: product.itemType,
      components: (product.components ?? []).map((component) => ({
        productName:
          component.productName ?? component.name ?? "Producto sin nombre",
        qty: component.qty,
      })),
    }));
  },

  async getProductConsumption(
    filter: ReportFilter = "all",
    options?: { filmPacksOnly: boolean },
  ): Promise<ReportProductConsumptionItem[]> {
    return apiClient.get<ApiProductConsumption[]>(
      "/reports/product-consumption",
      {
        ...(typeof filter === "string" ? { range: filter } : filter),
        filmPacksOnly: options?.filmPacksOnly,
      },
    );
  },

  getPhoneModelRankings(dates?: ReportDateRange): Promise<PhoneModelRankings> {
    return apiClient.get("/reports/model-rankings", dates);
  },

  getPurchasingCustomers(
    dates?: ReportDateRange,
  ): Promise<ReportPurchasingCustomer[]> {
    return apiClient.get("/reports/customer-purchases", dates);
  },

  async getSalesExport(filter: ReportFilter = "all"): Promise<Sale[]> {
    const sales = await apiClient.get<ApiSale[]>(
      "/reports/sales",
      typeof filter === "string" ? { range: filter } : filter,
    );
    return sales.map(toSale);
  },

  async getPaymentBreakdown(dates?: ReportDateRange) {
    const breakdown = await apiClient.get<ApiPaymentBreakdown[]>(
      "/reports/payment-methods",
      dates,
    );

    return breakdown.map((item, index) => ({
      label: item.label,
      pct: item.pct,
      color: paymentColors[index % paymentColors.length],
    }));
  },
};

function getVisibleReportPoints(
  period: ReportsPeriod,
  points: ApiSeries["points"],
): ApiSeries["points"] {
  if (period !== "hour") return points;

  return points.filter((point) => {
    const hour = Number(point.label.slice(0, 2));
    return (
      Number.isFinite(hour) &&
      hour >= VISIBLE_HOURLY_REPORT_START &&
      hour <= VISIBLE_HOURLY_REPORT_END
    );
  });
}
