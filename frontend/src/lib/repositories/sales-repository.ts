import type { PricingSnapshot } from "@/lib/price-lists";
import type {
  PaymentTerms,
  SaleFinance,
  DirectPlanInput,
  CardPlanInput,
  CardPayment,
  CombinedPaymentInput,
} from "@/lib/collections";
import { apiClient, ApiError } from "@/lib/api-client";
import type {
  ComboItem,
  CouponDiscountType,
  DeliveryStatus,
  PaymentMethodName,
  Sale,
  SaleCutCount,
  SaleCutModel,
  SaleQuote,
} from "@/lib/contracts";
import { formatDateInputAR } from "@/lib/formatters";
import { amountCentsToPesos } from "@/lib/money";
import type { ReportDateRange } from "./reports-repository";

export type DeliveryFilter = "all" | "Pendiente" | "Entregado" | "Anulada";

export interface SalesFilters {
  delivery?: DeliveryFilter;
  payment?: "all" | Sale["payment"];
  date?: string;
  query?: string;
}

type ApiSalePricing = {
  pricing?: PricingSnapshot;
  finance?: SaleFinance;
  couponId: string | null;
  couponCode: string | null;
  couponType: CouponDiscountType | null;
  couponBasisPoints: number | null;
  couponValueAmountCents: number | null;
  subtotalAmountCents: number;
  discountAmountCents: number;
  netAmountCents: number;
  surchargeBasisPoints: number;
  surchargeAmountCents: number;
  paymentCommissionBasisPoints?: number;
  paymentCommissionAmountCents?: number;
  totalAmountCents: number;
  cashReceivedAmountCents: number | null;
  changeAmountCents: number | null;
  cashShortfallAmountCents: number;
};

export type ApiSale = Partial<ApiSalePricing> & {
  fiscalDocuments?: Sale["fiscalDocuments"];
  automaticBilling?: Sale["automaticBilling"];
  pricingSnapshot?: PricingSnapshot | null;
  id: string;
  number: string;
  date: string;
  customerId?: string | null;
  paymentTerms?: PaymentTerms | null;
  customerName?: string | null;
  customerPhone?: string | null;
  deliveryStatus: DeliveryStatus;
  status: Sale["status"];
  paymentMethodId: string | null;
  payment: string;
  items: Array<{
    id: string;
    itemType?: "Product" | "Combo";
    productId: string | null;
    comboId?: string | null;
    productName: string;
    name: string;
    barcode: string;
    qty: number;
    unitPriceAmountCents: number;
    lineTotalAmountCents: number;
    comboDiscountAmountCents?: number;
    cutModels?: SaleCutModel[];
    components?: Array<{
      productId: string;
      productName: string;
      name?: string;
      barcode: string;
      qtyPerCombo: number;
      qty: number;
    }>;
  }>;
  totalAmountCents: number;
  cancelReason: string | null;
  cancelledAt?: string | null;
};

export type CreateSaleInput = {
  applyRetailPricing?: boolean;
  reviewInvoice?: boolean;
  expectedPricingFingerprint?: string;
  customerId?: string;
  paymentTerms?: PaymentTerms;
  operationId?: string;
  directPlan?: DirectPlanInput;
  cardPlan?: CardPlanInput;
  cardPayment?: Omit<CardPayment, "planId">;
  cardPaymentPlanId?: string;
  combinedPayment?: CombinedPaymentInput;
  customerName?: string;
  customerPhone?: string;
  items: Array<{
    itemType?: "Product" | "Combo";
    itemId?: string;
    productId?: string;
    qty: number;
    manualBasePriceAmountCents?: number;
    cutModels?: SaleCutModel[];
  }>;
  paymentMethodId?: string;
  deliveryStatus: DeliveryStatus;
  allowNegativeStock?: boolean;
  couponCode?: string;
  cashReceivedAmountCents?: number;
};

export type QuoteSaleInput = CreateSaleInput & {
  pricingOnly?: boolean;
  directSurchargeBasisPoints?: number;
};

function toSaleComponent(
  component: NonNullable<ApiSale["items"][number]["components"]>[number],
): ComboItem {
  return {
    productId: component.productId,
    productName: component.productName || component.name || "",
    barcode: component.barcode,
    qty: component.qty,
  };
}

export function toSale(sale: ApiSale): Sale {
  const subtotalAmountCents = sale.subtotalAmountCents ?? sale.totalAmountCents;
  const discountAmountCents = sale.discountAmountCents ?? 0;
  const netAmountCents =
    sale.netAmountCents ?? subtotalAmountCents - discountAmountCents;

  return {
    pricingSnapshot: sale.pricingSnapshot ?? null,
    fiscalDocuments: sale.fiscalDocuments,
    automaticBilling: sale.automaticBilling,
    customerId: sale.customerId ?? undefined,
    paymentTerms: sale.paymentTerms,
    finance: sale.finance,
    id: sale.id,
    number: sale.number,
    date: sale.date,
    customerName: sale.customerName ?? undefined,
    customerPhone: sale.customerPhone ?? undefined,
    items: sale.items.map((item) => ({
      itemType: item.itemType ?? "Product",
      productId: item.productId,
      comboId: item.comboId,
      name: item.name || item.productName,
      qty: item.qty,
      price: amountCentsToPesos(item.unitPriceAmountCents),
      comboDiscount: amountCentsToPesos(item.comboDiscountAmountCents ?? 0),
      ...(item.cutModels?.length ? { cutModels: item.cutModels } : {}),
      components: item.components?.map(toSaleComponent) ?? [],
    })),
    couponId: sale.couponId ?? undefined,
    couponCode: sale.couponCode ?? undefined,
    couponType: sale.couponType ?? undefined,
    couponBasisPoints: sale.couponBasisPoints ?? undefined,
    couponValue:
      sale.couponValueAmountCents == null
        ? undefined
        : amountCentsToPesos(sale.couponValueAmountCents),
    subtotal: amountCentsToPesos(subtotalAmountCents),
    discount: amountCentsToPesos(discountAmountCents),
    net: amountCentsToPesos(netAmountCents),
    surchargeBasisPoints: sale.surchargeBasisPoints ?? 0,
    surcharge: amountCentsToPesos(sale.surchargeAmountCents ?? 0),
    paymentCommissionBasisPoints: sale.paymentCommissionBasisPoints ?? 0,
    paymentCommissionAmountCents: sale.paymentCommissionAmountCents ?? 0,
    total: amountCentsToPesos(sale.totalAmountCents),
    cashReceived:
      sale.cashReceivedAmountCents == null
        ? undefined
        : amountCentsToPesos(sale.cashReceivedAmountCents),
    change:
      sale.changeAmountCents == null
        ? undefined
        : amountCentsToPesos(sale.changeAmountCents),
    payment:
      sale.paymentTerms === "DirectInstallments"
        ? "Cuotas directas"
        : (sale.payment as PaymentMethodName),
    delivery: sale.deliveryStatus,
    status: sale.status,
    cancelReason: sale.cancelReason ?? undefined,
  };
}

function toSaleQuote(quote: ApiSalePricing): SaleQuote {
  return {
    pricing: quote.pricing,
    finance: quote.finance,
    subtotal: amountCentsToPesos(quote.subtotalAmountCents),
    discount: amountCentsToPesos(quote.discountAmountCents),
    net: amountCentsToPesos(quote.netAmountCents),
    surchargeBasisPoints: quote.surchargeBasisPoints,
    surcharge: amountCentsToPesos(quote.surchargeAmountCents),
    paymentCommissionBasisPoints: quote.paymentCommissionBasisPoints ?? 0,
    paymentCommissionAmountCents: quote.paymentCommissionAmountCents ?? 0,
    total: amountCentsToPesos(quote.totalAmountCents),
    couponId: quote.couponId ?? undefined,
    couponCode: quote.couponCode ?? undefined,
    couponType: quote.couponType ?? undefined,
    couponBasisPoints: quote.couponBasisPoints ?? undefined,
    couponValue:
      quote.couponValueAmountCents === null
        ? undefined
        : amountCentsToPesos(quote.couponValueAmountCents),
    cashReceived:
      quote.cashReceivedAmountCents === null
        ? null
        : amountCentsToPesos(quote.cashReceivedAmountCents),
    change:
      quote.changeAmountCents === null
        ? null
        : amountCentsToPesos(quote.changeAmountCents),
    cashShortfall: amountCentsToPesos(quote.cashShortfallAmountCents),
  };
}

function toApiSaleInput(input: CreateSaleInput) {
  return {
    ...input,
    items: input.items.map((item) => ({
      itemType: item.itemType ?? "Product",
      itemId: item.itemId ?? item.productId,
      qty: item.qty,
      ...(item.manualBasePriceAmountCents === undefined
        ? {}
        : { manualBasePriceAmountCents: item.manualBasePriceAmountCents }),
      ...(item.cutModels?.length ? { cutModels: item.cutModels } : {}),
    })),
  };
}

export const salesRepository = {
  findCuts(dates?: ReportDateRange): Promise<SaleCutCount[]> {
    return apiClient.get("/sales/cuts", dates);
  },

  async quote(input: QuoteSaleInput): Promise<SaleQuote> {
    return toSaleQuote(
      await apiClient.post<ApiSalePricing>(
        "/sales/quote",
        toApiSaleInput(input),
      ),
    );
  },

  async findAll(
    options: {
      take?: number;
      skip?: number;
      categoryId?: string;
      subcategoryId?: string;
    } = {},
  ): Promise<Sale[]> {
    const sales = await apiClient.get<ApiSale[]>("/sales", {
      take: options.take,
      skip: options.skip,
      categoryId: options.categoryId,
      subcategoryId: options.subcategoryId,
    });
    return sales.map(toSale);
  },

  async findConfirmed(): Promise<Sale[]> {
    return (await this.findAll()).filter(
      (sale) => sale.status === "Confirmada",
    );
  },

  async findRecent(limit = 6): Promise<Sale[]> {
    return this.findAll({ take: limit });
  },

  async findPendingDeliveries(): Promise<Sale[]> {
    return (await this.findAll()).filter(
      (sale) => sale.status === "Confirmada" && sale.delivery === "Pendiente",
    );
  },

  async findDelivered(): Promise<Sale[]> {
    return (await this.findAll()).filter(
      (sale) => sale.status === "Confirmada" && sale.delivery === "Entregado",
    );
  },

  async findCancelled(): Promise<Sale[]> {
    return (await this.findAll()).filter((sale) => sale.status === "Anulada");
  },

  async getReceiptData(id: string): Promise<Sale | undefined> {
    try {
      const receipt = await apiClient.get<{ sale: ApiSale }>(
        `/sales/${id}/receipt`,
      );
      return toSale(receipt.sale);
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        return undefined;
      }
      throw error;
    }
  },

  async create(input: CreateSaleInput): Promise<Sale> {
    return toSale(
      await apiClient.post<ApiSale>("/sales", toApiSaleInput(input)),
    );
  },

  async deliver(id: string): Promise<Sale> {
    return toSale(await apiClient.patch<ApiSale>(`/sales/${id}/deliver`));
  },

  async cancel(id: string, reason?: string): Promise<Sale> {
    return toSale(
      await apiClient.post<ApiSale>(`/sales/${id}/cancel`, {
        reason: reason?.trim() || null,
      }),
    );
  },

  filter(source: Sale[], filters: SalesFilters): Sale[] {
    const delivery = filters.delivery ?? "all";
    const payment = filters.payment ?? "all";
    const date = filters.date ?? "";
    const query = filters.query?.trim().toLowerCase() ?? "";
    const phoneQuery = /^[+\d\s().-]+$/.test(query)
      ? query.replace(/\D/g, "")
      : "";

    return source.filter((sale) => {
      if (delivery === "Anulada" && sale.status !== "Anulada") return false;
      if (
        delivery === "Pendiente" &&
        !(sale.status === "Confirmada" && sale.delivery === "Pendiente")
      ) {
        return false;
      }
      if (
        delivery === "Entregado" &&
        !(sale.status === "Confirmada" && sale.delivery === "Entregado")
      ) {
        return false;
      }
      if (
        payment !== "all" &&
        sale.payment !== payment &&
        !sale.finance?.payments?.some(
          (part) => part.paymentMethodName === payment,
        )
      )
        return false;
      if (date && formatDateInputAR(sale.date) !== date) return false;
      if (!query) return true;

      const inNumber = sale.number.toLowerCase().includes(query);
      const inItems = sale.items.some((item) =>
        item.name.toLowerCase().includes(query),
      );
      const inCustomerName =
        sale.customerName?.toLowerCase().includes(query) ?? false;
      const inCustomerPhone =
        phoneQuery.length > 0 &&
        (sale.customerPhone?.replace(/\D/g, "").includes(phoneQuery) ?? false);
      return inNumber || inItems || inCustomerName || inCustomerPhone;
    });
  },

  getCounts(source: Sale[]): Record<DeliveryFilter, number> {
    return {
      all: source.length,
      Pendiente: source.filter(
        (sale) => sale.status === "Confirmada" && sale.delivery === "Pendiente",
      ).length,
      Entregado: source.filter(
        (sale) => sale.status === "Confirmada" && sale.delivery === "Entregado",
      ).length,
      Anulada: source.filter((sale) => sale.status === "Anulada").length,
    };
  },

  getTotal(source: Sale[]): number {
    return source.reduce((sum, sale) => sum + sale.total, 0);
  },
};
