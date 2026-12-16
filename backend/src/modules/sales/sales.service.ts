import { InventoryLotsService } from "../../domain/inventory-lots.service";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Optional,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";

import { ReceiptNumberService } from "../../domain/receipt-number.service";
import { StockRulesService } from "../../domain/stock-rules.service";
import { type SaleTotals, TotalsService } from "../../domain/totals.service";
import { isWholesaleEnabled } from "../../config/wholesale.config";
import { PrismaService } from "../../prisma/prisma.service";
import {
  type CouponResponse,
  CouponsService,
} from "../coupons/coupons.service";
import {
  CancelSaleDto,
  CreateSaleDto,
  type ListSalesQueryDto,
  QuoteSaleDto,
  SaleCutModelDto,
} from "./dto/sale.dto";
import {
  aggregatePricingItems,
  PricingResolver,
  pricingFingerprint,
  retailPricingLine,
  PricingSnapshot,
} from "../price-lists/pricing-resolver";
import { canonicalPayload, money } from "../collections/finance-rules";
import { catalogSaleEnabled, filmPricingSelect } from "../products/film-pricing";
import { resolveProfitRange } from "../reports/profit-report";
import {
  getOrderShipping,
  orderShippingSelect,
} from "../sales-orders/sales-order-shipping";
import { calculateCombinedPayment, COMBINED_PAYMENT_LABEL } from "./combined-payment";
import {
  persistSaleFinance,
  prepareSaleFinance,
  SaleFinance,
} from "./sale-finance";

const saleInclude = {
  paymentMethod: true,
  fiscalDocuments: { select: { type: true, status: true, environment: true } },
  items: {
    include: {
      components: { orderBy: { productName: "asc" } },
    },
    orderBy: { productName: "asc" },
  },
} satisfies Prisma.SaleInclude;

const comboForSaleInclude = {
  items: {
    include: {
      product: {
        select: {
          id: true,
          barcode: true,
          name: true,
          priceAmountCents: true,
          archived: true,
          requiresCutModel: true,
        },
      },
    },
    orderBy: { product: { name: "asc" } },
  },
} satisfies Prisma.ComboInclude;

type SaleWithRelations = Prisma.SaleGetPayload<{ include: typeof saleInclude }>;
type ComboForSale = Prisma.ComboGetPayload<{
  include: typeof comboForSaleInclude;
}>;

type RequestedSaleItem = {
  itemType: "Product" | "Combo";
  itemId: string;
  qty: number;
};

type StockRequirement = {
  productId: string;
  qty: number;
};

type PreparedSaleLine = {
  itemType: "Product" | "Combo";
  productId: string | null;
  stockProductId?: string | null;
  comboId: string | null;
  productName: string;
  barcode: string;
  qty: number;
  unitPriceAmountCents: number;
  lineTotalAmountCents: number;
  comboDiscountAmountCents: number;
  requiresCutModel?: boolean;
  fixedCutModel?: string | null;
  cutModels?: SaleCutModelDto[];
  components: Array<{
    productId: string;
    productName: string;
    barcode: string;
    qtyPerCombo: number;
    totalQty: number;
  }>;
};

type ProductForSale = {
  id: string;
  barcode: string | null;
  name: string;
  priceAmountCents: number;
  physicalStock: number;
  archived: boolean;
  requiresCutModel: boolean;
  filmPackId: string | null;
  compatiblePhoneModel: string | null;
};

type PaymentMethodForSale = {
  id: string;
  name: string;
  enabled: boolean;
  surchargeBasisPoints: number;
  commissionBasisPoints: number;
  cashHandling: boolean;
  supportsInstallments: boolean;
};

type SalePricingContext = {
  pricing: PricingSnapshot;
  finance?: SaleFinance;
  preparedLines: PreparedSaleLine[];
  stockRequirements: StockRequirement[];
  payment: PaymentMethodForSale;
  coupon: CouponResponse | null;
  totals: SaleTotals;
  paymentCommissionAmountCents: number;
};

type CouponDiscountType = "Percentage" | "FixedAmount";

export type SalePricingResponse = {
  pricing: PricingSnapshot;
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
  paymentCommissionBasisPoints: number;
  paymentCommissionAmountCents: number;
  totalAmountCents: number;
  cashReceivedAmountCents: number | null;
  changeAmountCents: number | null;
  cashShortfallAmountCents: number;
};

export type SaleResponse = Omit<SalePricingResponse, "pricing"> & {
  fiscalDocuments: { type: number; status: string; environment: string }[];
  pricingSnapshot: PricingSnapshot | null;
  id: string;
  number: string;
  date: string;
  customerName: string | null;
  customerPhone: string | null;
  deliveryStatus: string;
  status: string;
  paymentMethodId: string | null;
  customerId: string | null;
  paymentTerms: string | null;
  payment: string;
  items: Array<{
    id: string;
    itemType: string;
    productId: string | null;
    comboId: string | null;
    productName: string;
    name: string;
    barcode: string;
    qty: number;
    unitPriceAmountCents: number;
    lineTotalAmountCents: number;
    comboDiscountAmountCents: number;
    cutModels?: SaleCutModelDto[];
    components: Array<{
      productId: string;
      productName: string;
      name: string;
      barcode: string;
      qtyPerCombo: number;
      qty: number;
    }>;
  }>;
  cancelReason: string | null;
  cancelledAt: string | null;
};

export type ReceiptResponse = {
  wholesaleEnabled: boolean;
  business: {
    name: string;
    address: string;
    cuit: string;
    phone: string;
  };
  receipt: {
    header: string;
    footer: string;
  };
  sale: SaleResponse;
  shipping: ReturnType<typeof getOrderShipping>;
  items: SaleResponse["items"];
  totals: {
    subtotalAmountCents: number;
    discountAmountCents: number;
    netAmountCents: number;
    surchargeAmountCents: number;
    totalAmountCents: number;
    cashReceivedAmountCents: number | null;
    changeAmountCents: number | null;
  };
  legend: string;
};

@Injectable()
export class SalesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly receiptNumberService: ReceiptNumberService,
    private readonly stockRulesService: StockRulesService,
    private readonly totalsService: TotalsService,
    private readonly couponsService: CouponsService,
    private readonly pricingResolver: PricingResolver,
    @Optional()
    private readonly inventoryLotsService: InventoryLotsService = new InventoryLotsService(),
  ) {}

  async findAll({
    categoryId,
    subcategoryId,
    take,
    skip,
  }: ListSalesQueryDto = {}): Promise<SaleResponse[]> {
    const product = { categoryId, subcategoryId };
    const where: Prisma.SaleWhereInput | undefined =
      categoryId || subcategoryId
        ? {
            items: {
              some: {
                OR: [{ product }, { components: { some: { product } } }],
              },
            },
          }
        : undefined;
    const sales = await this.prisma.sale.findMany({
      where,
      include: saleInclude,
      // El desempate por id mantiene estable la paginacion entre paginas
      // cuando varias ventas comparten la misma fecha.
      orderBy: [{ date: "desc" }, { id: "desc" }],
      take,
      skip,
    });

    return sales.map((sale) => this.serializeSale(sale));
  }

  async findCuts(from?: string, to?: string) {
    const range =
      from !== undefined || to !== undefined
        ? resolveProfitRange(from, to)
        : undefined;
    const items = await this.prisma.saleItem.findMany({
      where: {
        cutModels: { not: null },
        sale: {
          deliveryStatus: "Entregado",
          date: range ? { gte: range.start, lt: range.end } : undefined,
        },
      },
      select: {
        productId: true,
        stockProductId: true,
        productName: true,
        stockProduct: { select: { name: true } },
        product: { select: { name: true } },
        cutModels: true,
        unitPriceAmountCents: true,
        sale: { select: { status: true } },
      },
      orderBy: { sale: { date: "asc" } },
    });
    const counts = new Map<string, {
      productId: string | null;
      productName: string;
      model: string;
      sold: number;
      discarded: number;
      revenueAmountCents: number;
    }>();
    for (const item of items) {
      if (!item.cutModels) continue;
      const cuts = JSON.parse(item.cutModels) as SaleCutModelDto[];
      const productId = item.stockProductId ?? item.productId;
      const productName = item.stockProduct?.name ?? item.product?.name ?? item.productName;
      for (const { model, qty } of cuts) {
        const key = JSON.stringify([productId ?? productName, model.toLocaleLowerCase("es-AR")]);
        const count = counts.get(key) ?? {
          productId,
          productName,
          model,
          sold: 0,
          discarded: 0,
          revenueAmountCents: 0,
        };
        if (item.sale.status === "Anulada") {
          count.discarded += qty;
        } else {
          count.sold += qty;
          count.revenueAmountCents += qty * item.unitPriceAmountCents;
        }
        counts.set(key, count);
      }
    }
    return [...counts.values()].sort((a, b) =>
      a.productName.localeCompare(b.productName, "es-AR") ||
      a.model.localeCompare(b.model, "es-AR", { numeric: true }),
    );
  }

  async findById(id: string): Promise<SaleResponse> {
    const sale = await this.prisma.sale.findUnique({
      where: { id },
      include: saleInclude,
    });

    if (!sale) {
      throw new NotFoundException("Venta no encontrada.");
    }

    return this.serializeSale(sale);
  }

  async quote(dto: QuoteSaleDto): Promise<SalePricingResponse> {
    return this.prisma.$transaction(async (tx) => {
      const context = await this.preparePricingContext(tx, dto, dto);
      return this.serializePricingContext(context);
    });
  }

  async create(dto: CreateSaleDto): Promise<SaleResponse> {
    return (await this.createWithOutcome(dto)).sale;
  }

  async createWithOutcome(dto: CreateSaleDto): Promise<{ sale: SaleResponse; created: boolean }> {
    return this.prisma.$transaction(async (tx) => {
      if (dto.paymentTerms && !dto.operationId?.trim())
        throw new BadRequestException("Falta el identificador de operación.");
      if (dto.operationId) {
        const previous = await tx.sale.findUnique({
          where: { operationId: dto.operationId },
          include: saleInclude,
        });
        if (previous) {
          if (previous.operationPayload !== canonicalPayload(dto))
            throw new ConflictException(
              "El identificador de operación ya se utilizó con otros datos.",
            );
          return { sale: this.serializeSale(previous), created: false };
        }
        const financialOperation = await tx.financialOperation.findUnique({
          where: { operationId: dto.operationId },
        });
        if (financialOperation)
          throw new ConflictException(
            "El identificador de operación ya está utilizado.",
          );
      }
      const context = await this.preparePricingContext(tx, dto);
      this.assignCutModels(context.preparedLines, dto);
      if (
        dto.expectedPricingFingerprint &&
        dto.expectedPricingFingerprint !== context.pricing.fingerprint
      )
        throw new ConflictException({
          code: "PRICE_CHANGED",
          message:
            "Los precios cambiaron. Actualice la cotización antes de confirmar.",
        });
      this.assertCashForCreation(context);
      const number = await this.receiptNumberService.nextSaleNumber(tx);
      const customer = dto.customerId
        ? await tx.customer.findUnique({ where: { id: dto.customerId } })
        : null;

      let sale = await tx.sale.create({
        data: {
          number,
          pricingSnapshot: JSON.stringify(context.pricing),
          customerId: customer?.id ?? null,
          customerName: customer?.name ?? (dto.customerName?.trim() || null),
          customerPhone: customer?.phone ?? (dto.customerPhone?.trim() || null),
          paymentTerms: dto.paymentTerms ?? null,
          operationId: dto.operationId ?? null,
          operationPayload: dto.operationId ? canonicalPayload(dto) : null,
          deliveryStatus: dto.deliveryStatus,
          status: "Confirmada",
          paymentMethodId: context.payment.id || null,
          paymentMethodName: context.payment.name,
          couponId: context.coupon?.id ?? null,
          couponCode: context.coupon?.code ?? null,
          couponType: context.coupon?.discountType ?? null,
          couponBasisPoints: context.coupon?.discountBasisPoints ?? null,
          couponValueAmountCents: context.coupon?.discountAmountCents ?? null,
          discountAmountCents: context.totals.discountAmountCents,
          surchargeBasisPoints: context.payment.surchargeBasisPoints,
          surchargeAmountCents: context.totals.surchargeAmountCents,
          paymentCommissionBasisPoints: context.payment.commissionBasisPoints,
          paymentCommissionAmountCents: context.paymentCommissionAmountCents,
          cashReceivedAmountCents: context.totals.cashReceivedAmountCents,
          changeAmountCents: context.totals.changeAmountCents,
          subtotalAmountCents: context.totals.subtotalAmountCents,
          totalAmountCents: context.totals.totalAmountCents,
          items: {
            create: context.preparedLines.map((line) => ({
              itemType: line.itemType,
              productId: line.productId,
              stockProductId: line.stockProductId,
              comboId: line.comboId,
              productName: line.productName,
              barcode: line.barcode,
              qty: line.qty,
              unitPriceAmountCents: line.unitPriceAmountCents,
              lineTotalAmountCents: line.lineTotalAmountCents,
              comboDiscountAmountCents: line.comboDiscountAmountCents,
              cutModels: line.cutModels ? JSON.stringify(line.cutModels) : undefined,
              components:
                line.components.length > 0
                  ? {
                      create: line.components,
                    }
                  : undefined,
            })),
          },
        },
        include: saleInclude,
      });

      if (context.finance) {
        await persistSaleFinance(tx, sale, dto, context.finance);
        sale = await tx.sale.findUniqueOrThrow({
          where: { id: sale.id },
          include: saleInclude,
        });
      }
      if (dto.operationId)
        await tx.financialOperation.create({
          data: {
            operationId: dto.operationId,
            kind: "Sale",
            payload: canonicalPayload(dto),
            resultId: sale.id,
          },
        });

      if (dto.deliveryStatus === "Entregado") {
        await this.applyDeliveredStock(tx, sale.id, context.stockRequirements);
      }

      return { sale: this.serializeSale(sale), created: true };
    });
  }

  async deliver(id: string): Promise<SaleResponse> {
    return this.prisma.$transaction(async (tx) => {
      const sale = await this.loadSaleInTransaction(tx, id);

      if (sale.status !== "Confirmada") {
        throw new ConflictException("La venta no está confirmada.");
      }

      if (sale.deliveryStatus !== "Pendiente") {
        throw new ConflictException("La venta no está pendiente de entrega.");
      }

      const stockRequirements = this.getStockRequirementsFromSale(sale);
      await this.applyDeliveredStock(tx, sale.id, stockRequirements);

      const updated = await tx.sale.update({
        where: { id },
        data: { deliveryStatus: "Entregado" },
        include: saleInclude,
      });

      return this.serializeSale(updated);
    });
  }

  async deliverOrder(
    tx: Prisma.TransactionClient,
    order: Prisma.SalesOrderGetPayload<{ include: { items: true } }>,
    paymentMethodId: string | null,
    paymentMethodName: string,
  ): Promise<SaleResponse> {
    await this.assertAvailableStock(tx, order.items, { allowNegativeStock: false });
    const sale = await tx.sale.create({
      data: {
        number: await this.receiptNumberService.nextSaleNumber(tx),
        date: new Date(),
        status: "Confirmada",
        deliveryStatus: "Entregado",
        customerId: order.customerId,
        customerName: order.customerName,
        customerPhone: order.customerPhone,
        paymentMethodId,
        paymentMethodName,
        subtotalAmountCents: order.items.reduce(
          (sum, item) => sum + item.qty * item.unitPriceAmountCents, 0,
        ),
        totalAmountCents: order.totalAmountCents,
        pricingSnapshot: order.pricingSnapshot,
        items: {
          create: order.items.map((item) => ({
            productId: item.productId,
            productName: item.productName,
            barcode: item.barcode,
            qty: item.qty,
            unitPriceAmountCents: item.unitPriceAmountCents,
            lineTotalAmountCents: item.qty * item.unitPriceAmountCents,
          })),
        },
      },
      include: saleInclude,
    });
    await this.applyDeliveredStock(tx, sale.id, order.items);
    return this.serializeSale(sale);
  }

  async cancel(id: string, dto: CancelSaleDto): Promise<SaleResponse> {
    return this.cancelSale(id, dto);
  }

  async cancelWithCreditNote(id: string, creditNoteId: string): Promise<SaleResponse> {
    return this.cancelSale(id, {}, creditNoteId);
  }

  private async cancelSale(id: string, dto: CancelSaleDto, creditNoteId?: string): Promise<SaleResponse> {
    return this.prisma.$transaction(async (tx) => {
      const sale = await this.loadSaleInTransaction(tx, id);
      const fiscal = await tx.fiscalDocument.findMany({ where: { saleId: id } });
      const open = fiscal.find(({ status }) => status === "issuing" || status === "pending");
      if (open) {
        throw new ConflictException("Verificá el resultado de la emisión fiscal antes de anular la venta.");
      }
      const invoices = fiscal.filter(({ type, status }) => type === 11 && status === "authorized");
      const invoice = invoices.find(({ environment }) => environment === "production") ?? invoices[0];
      const credit = invoice && fiscal.find(({ id, invoiceId, type, status }) =>
        id === creditNoteId && invoiceId === invoice.id && type === 13 && status === "authorized");
      if ((invoice || creditNoteId) && !credit) {
        throw new ConflictException("Anulá la venta desde Facturación mediante una nota de crédito C.");
      }
      const cancelReason = credit?.cancelReason ?? (dto.reason?.trim() || null);

      if (sale.status === "Anulada") {
        if (credit) return this.serializeSale(sale);
        throw new ConflictException("La venta ya está anulada.");
      }

      if (sale.deliveryStatus === "Entregado") {
        const consumedSheetIds = sale.items.flatMap((item) => {
          const productId = item.stockProductId ?? item.productId;
          return productId && (item.stockProductId || item.cutModels)
            ? [productId]
            : [];
        });
        if (consumedSheetIds.length > 0) {
          await tx.stockMovement.updateMany({
            where: { sourceType: "Sale", sourceId: sale.id, type: "Venta", productId: { in: consumedSheetIds } },
            data: { note: ["Descarte de láminas cortadas", cancelReason].filter(Boolean).join(" · ") },
          });
        }
        const consumedSheets = new Set(consumedSheetIds);
        await this.restoreDeliveredStock(
          tx,
          sale.id,
          this.getStockRequirementsFromSale(sale).filter(({ productId }) => !consumedSheets.has(productId)),
        );
      }

      const updated = await tx.sale.update({
        where: { id },
        data: {
          status: "Anulada",
          cancelReason,
          cancelledAt: new Date(),
        },
        include: saleInclude,
      });

      await tx.receivablePlan.updateMany({
        where: { saleId: sale.id, status: "Activo" },
        data: { status: "Anulado", cancelReason, cancelledAt: new Date() },
      });

      return this.serializeSale(updated);
    });
  }

  async getReceiptData(id: string): Promise<ReceiptResponse> {
    const [sale, business, receipt] = await Promise.all([
      this.prisma.sale.findUnique({
        where: { id },
        include: { ...saleInclude, salesOrder: { select: orderShippingSelect } },
      }),
      this.prisma.businessSettings.findUnique({ where: { id: "default" } }),
      this.prisma.receiptSettings.findUnique({ where: { id: "default" } }),
    ]);

    if (!sale) {
      throw new NotFoundException("Venta no encontrada.");
    }

    if (!business || !receipt) {
      throw new NotFoundException(
        "La configuración del comprobante no está cargada.",
      );
    }

    const serializedSale = this.serializeSale(sale);

    return {
      wholesaleEnabled: isWholesaleEnabled(),
      business: {
        name: business.name,
        address: business.address,
        cuit: business.cuit,
        phone: business.phone,
      },
      receipt: {
        header: receipt.header,
        footer: receipt.footer,
      },
      sale: serializedSale,
      shipping: getOrderShipping(sale.salesOrder),
      items: serializedSale.items,
      totals: {
        subtotalAmountCents: sale.subtotalAmountCents,
        discountAmountCents: sale.discountAmountCents,
        netAmountCents: sale.subtotalAmountCents - sale.discountAmountCents,
        surchargeAmountCents: sale.surchargeAmountCents,
        totalAmountCents: sale.totalAmountCents,
        cashReceivedAmountCents: sale.cashReceivedAmountCents,
        changeAmountCents: sale.changeAmountCents,
      },
      legend: "Comprobante interno no válido como factura fiscal.",
    };
  }

  private assignCutModels(lines: PreparedSaleLine[], dto: CreateSaleDto): void {
    const cutsByItem = new Map<string, SaleCutModelDto[]>();
    for (const item of dto.items) {
      if (!item.cutModels?.length) continue;
      const key = `${item.itemType ?? "Product"}:${item.itemId ?? item.productId}`;
      cutsByItem.set(key, [...(cutsByItem.get(key) ?? []), ...item.cutModels]);
    }
    for (const line of lines) {
      const cuts = cutsByItem.get(`${line.itemType}:${line.productId ?? line.comboId}`) ?? [];
      if (!line.requiresCutModel) {
        if (cuts.length) throw new BadRequestException(`El producto «${line.productName}» no requiere modelos de corte.`);
        continue;
      }
      if (dto.deliveryStatus !== "Entregado")
        throw new BadRequestException("Las láminas cortadas se registran con entrega inmediata.");
      if (line.fixedCutModel) {
        line.cutModels = [{ model: line.fixedCutModel, qty: line.qty }];
        continue;
      }
      if (cuts.reduce((total, cut) => total + cut.qty, 0) !== line.qty)
        throw new BadRequestException(`Indicá el modelo de celular de cada lámina de «${line.productName}».`);
      const byModel = new Map<string, SaleCutModelDto>();
      for (const cut of cuts) {
        const model = cut.model.trim().replace(/\s+/g, " ");
        const key = model.toLocaleLowerCase("es-AR");
        const existing = byModel.get(key);
        byModel.set(key, { model: existing?.model ?? model, qty: (existing?.qty ?? 0) + cut.qty });
      }
      line.cutModels = [...byModel.values()];
    }
  }

  private async preparePricingContext(
    tx: Prisma.TransactionClient,
    dto: CreateSaleDto,
    quoteOptions?: Pick<
      QuoteSaleDto,
      "pricingOnly" | "directSurchargeBasisPoints"
    >,
  ): Promise<SalePricingContext> {
    const pricingOnly = quoteOptions?.pricingOnly === true;
    const applyRetailPricing = dto.applyRetailPricing === true;
    const requestedItems = aggregatePricingItems(dto.items);
    const manualPrices = new Map<string, number>();
    for (const item of dto.items) {
      const amount = item.manualBasePriceAmountCents;
      if (amount === undefined) continue;
      if (!applyRetailPricing)
        throw new BadRequestException(
          "El precio manual solo se aplica en Nueva venta.",
        );
      const key = `${item.itemType ?? "Product"}:${item.itemId ?? item.productId}`;
      const previous = manualPrices.get(key);
      if (previous !== undefined && previous !== amount)
        throw new BadRequestException(
          "Usá un único precio para todas las unidades del artículo.",
        );
      manualPrices.set(key, money(amount, true));
    }
    if (dto.customerId) {
      const customer = await tx.customer.findUnique({
        where: { id: dto.customerId },
      });
      if (!customer?.active)
        throw new BadRequestException(
          "El cliente indicado no existe o está archivado.",
        );
    }
    const combined = dto.combinedPayment;
    if (combined && (
      dto.paymentTerms !== "Immediate" || dto.paymentMethodId || dto.cardPayment ||
      dto.cardPaymentPlanId || dto.cashReceivedAmountCents !== undefined ||
      dto.directPlan || dto.cardPlan || combined.methods.length !== 2 ||
      combined.methods[0].paymentMethodId === combined.methods[1].paymentMethodId
    )) {
      throw new BadRequestException("Elegí dos medios distintos para el pago combinado.");
    }
    const { payment, cardPayment } =
      dto.paymentTerms === "DirectInstallments" || combined
        ? { payment: {
            id: "",
            name: combined ? COMBINED_PAYMENT_LABEL : "Cuotas directas",
            enabled: true,
            cashHandling: false,
            supportsInstallments: false,
            surchargeBasisPoints: combined ? 0 : (
              (pricingOnly
                ? quoteOptions?.directSurchargeBasisPoints
                : undefined) ??
              dto.directPlan?.surchargeBasisPoints ??
              0),
            commissionBasisPoints: 0,
          }, cardPayment: undefined }
        : await this.resolveCheckoutPayment(tx, dto, dto.paymentTerms);

    if (
      pricingOnly &&
      dto.paymentTerms === "CardInstallments" &&
      (!payment.supportsInstallments || payment.cashHandling)
    ) {
      throw new BadRequestException(
        "Seleccione un medio de tarjeta habilitado para cuotas.",
      );
    }

    if (!payment.cashHandling && dto.cashReceivedAmountCents !== undefined) {
      throw new BadRequestException(
        "No se puede informar dinero recibido para este medio de pago.",
      );
    }

    const [preparedLines, coupon] = await Promise.all([
      this.prepareSaleLines(tx, requestedItems),
      dto.couponCode === undefined
        ? Promise.resolve(null)
        : this.couponsService.findEnabledByCode(dto.couponCode, tx),
    ]);
    const stockRequirements = this.aggregateStockRequirements(
      this.getStockRequirements(preparedLines),
    );
    if (dto.deliveryStatus !== "Entregado" && preparedLines.some(({ stockProductId }) => stockProductId))
      throw new BadRequestException("Las láminas cortadas se registran con entrega inmediata.");

    await this.assertAvailableStock(tx, stockRequirements, {
      allowNegativeStock: dto.allowNegativeStock === true,
    });

    const resolved = await this.pricingResolver.resolve(
      tx,
      dto.items,
      dto.customerId,
    );
    const prices = applyRetailPricing
      ? resolved.lines.map((line) =>
          retailPricingLine(line, manualPrices.get(`${line.itemType}:${line.itemId}`)),
        )
      : resolved.lines;
    for (const line of preparedLines) {
      const price = prices.find(
        (item) =>
          item.itemType === line.itemType &&
          item.itemId === (line.productId ?? line.comboId),
      )!;
      line.unitPriceAmountCents = price.appliedPriceAmountCents;
      line.lineTotalAmountCents = line.qty * price.appliedPriceAmountCents;
      if (applyRetailPricing)
        line.comboDiscountAmountCents = Math.round((line.comboDiscountAmountCents * 121) / 100);
    }
    const baseTotals = this.totalsService.calculateSaleTotals(preparedLines, {
      coupon,
      roundToWholePeso: applyRetailPricing,
      surchargeBasisPoints: payment.surchargeBasisPoints,
      cashReceivedAmountCents: payment.cashHandling
        ? dto.cashReceivedAmountCents
        : null,
    });
    const combinedQuote = combined
      ? calculateCombinedPayment(
          baseTotals,
          combined.firstAmountCents,
          await Promise.all(combined.methods.map(async (input) => {
            const selected = await this.resolveCheckoutPayment(tx, input, "Immediate");
            return {
              paymentMethodId: selected.payment.id,
              paymentMethodName: selected.payment.name,
              cashHandling: selected.payment.cashHandling,
              surchargeBasisPoints: selected.payment.surchargeBasisPoints,
              commissionBasisPoints: selected.payment.commissionBasisPoints,
              cashReceivedAmountCents: input.cashReceivedAmountCents,
              cardPayment: selected.cardPayment,
            };
          })),
          applyRetailPricing,
        )
      : null;
    const totals = combinedQuote?.totals ?? baseTotals;
    if (manualPrices.size > 0) {
      money(totals.subtotalAmountCents);
      money(totals.surchargeAmountCents);
      money(totals.totalAmountCents);
    }
    const finance: SaleFinance | undefined = combinedQuote
      ? {
          paymentTerms: "Immediate",
          upfrontAmountCents: totals.totalAmountCents,
          financedAmountCents: 0,
          installments: [],
          payments: combinedQuote.payments,
        }
      : pricingOnly
        ? undefined
        : await prepareSaleFinance(tx, dto, totals.totalAmountCents, cardPayment);
    const paymentCommissionAmountCents = combinedQuote
      ? combinedQuote.payments.reduce((sum, part) => sum + part.commissionAmountCents, 0)
      : Math.round((totals.totalAmountCents * payment.commissionBasisPoints) / 10_000);

    const pricing: PricingSnapshot = {
      listId: resolved.listId,
      listName: resolved.listName,
      countedUnits: resolved.countedUnits,
      globalMinimumQty: resolved.globalMinimumQty,
      lines: prices,
      fingerprint: resolved.fingerprint,
    };
    pricing.fingerprint = pricingFingerprint({
      pricing: resolved.fingerprint,
      ...(applyRetailPricing ? { applyRetailPricing } : {}),
      ...(manualPrices.size > 0
        ? {
            manualPrices: [...manualPrices].sort(([a], [b]) => a.localeCompare(b)),
          }
        : {}),
      paymentTerms: dto.paymentTerms ?? "Immediate",
      paymentMethodId: payment.id,
      ...(cardPayment?.planId ? { cardPayment } : {}),
      ...(combinedQuote ? { payments: combinedQuote.payments } : {}),
      surchargeBasisPoints: payment.surchargeBasisPoints,
      ...(payment.commissionBasisPoints > 0
        ? { commissionBasisPoints: payment.commissionBasisPoints }
        : {}),
      coupon: coupon
        ? {
            id: coupon.id,
            code: coupon.code,
            discountType: coupon.discountType,
            discountBasisPoints: coupon.discountBasisPoints,
            discountAmountCents: coupon.discountAmountCents,
          }
        : null,
      subtotalAmountCents: totals.subtotalAmountCents,
      discountAmountCents: totals.discountAmountCents,
      totalAmountCents: totals.totalAmountCents,
    });
    return {
      pricing,
      finance,
      preparedLines,
      stockRequirements,
      payment,
      coupon,
      totals,
      paymentCommissionAmountCents,
    };
  }

  private assertCashForCreation(context: SalePricingContext): void {
    if (context.payment.cashHandling && context.totals.cashReceivedAmountCents === null) {
      throw new BadRequestException(
        "Debe indicar el dinero recibido para el pago en efectivo.",
      );
    }

    if (context.totals.cashShortfallAmountCents > 0) {
      throw new BadRequestException(
        "El dinero recibido no alcanza para completar la venta.",
      );
    }
  }

  private async resolveCheckoutPayment(
    tx: Prisma.TransactionClient,
    input: Pick<CreateSaleDto, "paymentMethodId" | "cardPaymentPlanId" | "cardPayment" | "cashReceivedAmountCents">,
    terms: CreateSaleDto["paymentTerms"],
  ) {
    const method = await this.resolvePaymentMethod(tx, input.paymentMethodId ?? "");
    const plan = input.cardPaymentPlanId
      ? await tx.paymentCardPlan.findUnique({
          where: { id: input.cardPaymentPlanId },
          include: { card: true },
        })
      : null;
    if (input.cardPaymentPlanId && (!plan?.enabled || !plan.card.enabled)) {
      throw new BadRequestException("El plan de tarjeta no está disponible.");
    }
    if (plan && (terms !== "Immediate" || input.cardPayment)) {
      throw new BadRequestException("Elegí un único plan para el pago con tarjeta.");
    }
    if (plan && !method.supportsInstallments && !/tarjeta|cr[eé]dito|d[eé]bito/i.test(method.name)) {
      throw new BadRequestException("Elegí un medio de pago con tarjeta.");
    }
    const cardPayment: SaleFinance["cardPayment"] = plan
      ? { planId: plan.id, cardName: plan.card.name, installmentCount: plan.installmentCount }
      : input.cardPayment ? { ...input.cardPayment, cardName: input.cardPayment.cardName.trim() } : undefined;
    if (cardPayment && (method.cashHandling || (
      cardPayment.installmentCount > 1 && !method.supportsInstallments
    ))) {
      throw new BadRequestException("El medio elegido no admite el pago con tarjeta indicado.");
    }
    if (!method.cashHandling && input.cashReceivedAmountCents !== undefined) {
      throw new BadRequestException("No se puede informar dinero recibido para este medio de pago.");
    }
    return {
      payment: plan ? {
        ...method,
        surchargeBasisPoints: plan.surchargeBasisPoints,
        commissionBasisPoints: plan.commissionBasisPoints,
      } : method,
      cardPayment,
    };
  }

  private async resolvePaymentMethod(
    tx: Prisma.TransactionClient,
    paymentMethodId: string,
  ): Promise<PaymentMethodForSale> {
    const paymentMethod = await tx.paymentMethod.findUnique({
      where: { id: paymentMethodId },
      select: {
        id: true,
        name: true,
        enabled: true,
        surchargeBasisPoints: true,
        commissionBasisPoints: true,
        cashHandling: true,
        supportsInstallments: true,
      },
    });

    if (!paymentMethod || !paymentMethod.enabled) {
      throw new BadRequestException("El medio de pago indicado no existe.");
    }

    return paymentMethod;
  }

  private async prepareSaleLines(
    tx: Prisma.TransactionClient,
    items: RequestedSaleItem[],
  ): Promise<PreparedSaleLine[]> {
    const productItems = items.filter((item) => item.itemType === "Product");
    const comboItems = items.filter((item) => item.itemType === "Combo");
    const [products, combos] = await Promise.all([
      this.loadProductsForSale(
        tx,
        productItems.map((item) => item.itemId),
      ),
      this.loadCombosForSale(
        tx,
        comboItems.map((item) => item.itemId),
      ),
    ]);

    return items.map((item) => {
      if (item.itemType === "Product") {
        const product = products.get(item.itemId);
        if (!product) {
          throw new NotFoundException("Producto no encontrado.");
        }

        return {
          itemType: "Product",
          productId: product.id,
          stockProductId: product.filmPackId,
          comboId: null,
          productName: product.name,
          barcode: product.barcode ?? "",
          qty: item.qty,
          unitPriceAmountCents: product.priceAmountCents,
          lineTotalAmountCents: item.qty * product.priceAmountCents,
          comboDiscountAmountCents: 0,
          requiresCutModel:
            product.requiresCutModel ||
            Boolean(product.filmPackId && product.compatiblePhoneModel),
          fixedCutModel: product.filmPackId ? product.compatiblePhoneModel : null,
          components: [],
        };
      }

      const combo = combos.get(item.itemId);
      if (!combo) {
        throw new NotFoundException("Combo no encontrado.");
      }

      const productsTotalAmountCents = combo.items.reduce(
        (sum, comboItem) =>
          sum + comboItem.qty * comboItem.product.priceAmountCents,
        0,
      );
      const discountPerCombo = Math.max(
        0,
        productsTotalAmountCents - combo.priceAmountCents,
      );

      return {
        itemType: "Combo",
        productId: null,
        comboId: combo.id,
        productName: combo.name,
        barcode: combo.barcode ?? "",
        qty: item.qty,
        unitPriceAmountCents: combo.priceAmountCents,
        lineTotalAmountCents: item.qty * combo.priceAmountCents,
        comboDiscountAmountCents: item.qty * discountPerCombo,
        components: combo.items.map((comboItem) => ({
          productId: comboItem.productId,
          productName: comboItem.product.name,
          barcode: comboItem.product.barcode ?? "",
          qtyPerCombo: comboItem.qty,
          totalQty: comboItem.qty * item.qty,
        })),
      };
    });
  }

  private async loadProductsForSale(
    tx: Prisma.TransactionClient,
    productIds: string[],
  ): Promise<Map<string, ProductForSale>> {
    if (productIds.length === 0) {
      return new Map();
    }

    const products = await tx.product.findMany({
      where: { id: { in: productIds } },
      select: {
        id: true,
        barcode: true,
        name: true,
        priceAmountCents: true,
        physicalStock: true,
        archived: true,
        saleEnabled: true,
        requiresCutModel: true,
        ...filmPricingSelect,
      },
    });
    const productsById = new Map(
      products.map((product) => [product.id, product]),
    );

    for (const productId of productIds) {
      const product = productsById.get(productId);

      if (!product) {
        throw new NotFoundException("Producto no encontrado.");
      }

      if (product.archived) {
        throw new BadRequestException("El producto indicado está archivado.");
      }
      if (!catalogSaleEnabled(product)) {
        throw new BadRequestException("El producto está deshabilitado para vender.");
      }
    }

    return productsById;
  }

  private async loadCombosForSale(
    tx: Prisma.TransactionClient,
    comboIds: string[],
  ): Promise<Map<string, ComboForSale>> {
    if (comboIds.length === 0) {
      return new Map();
    }

    const combos = await tx.combo.findMany({
      where: { id: { in: comboIds } },
      include: comboForSaleInclude,
    });
    const combosById = new Map(combos.map((combo) => [combo.id, combo]));

    for (const comboId of comboIds) {
      const combo = combosById.get(comboId);

      if (!combo) {
        throw new NotFoundException("Combo no encontrado.");
      }

      if (combo.archived) {
        throw new BadRequestException("El combo indicado está archivado.");
      }

      if (combo.items.length === 0) {
        throw new BadRequestException("El combo no tiene productos cargados.");
      }

      if (combo.items.some((item) => item.product.archived)) {
        throw new BadRequestException(
          "El combo contiene productos archivados.",
        );
      }
      if (combo.items.some((item) => item.product.requiresCutModel)) {
        throw new BadRequestException("Agregá las láminas personalizadas directamente a la venta.");
      }
    }

    return combosById;
  }

  private getStockRequirements(lines: PreparedSaleLine[]): StockRequirement[] {
    return lines.flatMap((line) =>
      line.itemType === "Product" && line.productId
        ? [{ productId: line.stockProductId ?? line.productId, qty: line.qty }]
        : line.components.map((component) => ({
            productId: component.productId,
            qty: component.totalQty,
          })),
    );
  }

  private getStockRequirementsFromSale(
    sale: SaleWithRelations,
  ): StockRequirement[] {
    return this.aggregateStockRequirements(
      sale.items.flatMap((item) =>
        item.itemType === "Product" && item.productId
          ? [{ productId: item.stockProductId ?? item.productId, qty: item.qty }]
          : item.components.map((component) => ({
              productId: component.productId,
              qty: component.totalQty,
            })),
      ),
    );
  }

  private aggregateStockRequirements(
    requirements: StockRequirement[],
  ): StockRequirement[] {
    const byProduct = new Map<string, number>();

    for (const requirement of requirements) {
      byProduct.set(
        requirement.productId,
        (byProduct.get(requirement.productId) ?? 0) + requirement.qty,
      );
    }

    return [...byProduct.entries()].map(([productId, qty]) => ({
      productId,
      qty,
    }));
  }

  private async assertAvailableStock(
    tx: Prisma.TransactionClient,
    requirements: StockRequirement[],
    options: { allowNegativeStock: boolean },
  ): Promise<void> {
    const productIds = requirements.map((item) => item.productId);
    const [reservedByProduct, products] = await Promise.all([
      options.allowNegativeStock
        ? this.stockRulesService.getOrderReservations(productIds, tx)
        : this.stockRulesService.getReservedStockByProductIds(productIds, tx),
      tx.product.findMany({
        where: { id: { in: productIds } },
        select: { id: true, physicalStock: true },
      }),
    ]);
    const physicalByProduct = new Map(
      products.map((product) => [product.id, product.physicalStock]),
    );

    for (const requirement of requirements) {
      const physicalStock = physicalByProduct.get(requirement.productId);
      if (physicalStock === undefined) {
        throw new NotFoundException("Producto no encontrado.");
      }

      const reservedStock = reservedByProduct.get(requirement.productId) ?? 0;
      if (options.allowNegativeStock && reservedStock === 0) continue;
      const availableStock = physicalStock - reservedStock;

      if (requirement.qty > availableStock) {
        throw new ConflictException("Stock disponible insuficiente.");
      }
    }
  }

  private async applyDeliveredStock(
    tx: Prisma.TransactionClient,
    saleId: string,
    requirements: StockRequirement[],
  ): Promise<void> {
    for (const requirement of requirements) {
      const updatedProduct = await tx.product.update({
        where: { id: requirement.productId },
        data: { physicalStock: { decrement: requirement.qty } },
      });
      const movement = await tx.stockMovement.create({
        data: {
          productId: requirement.productId,
          type: "Venta",
          sourceType: "Sale",
          sourceId: saleId,
          physicalDelta: -requirement.qty,
        },
      });
      const unallocatedQty = await this.inventoryLotsService.consume(
        tx,
        movement.id,
        requirement.productId,
        requirement.qty,
        { allowShortfall: updatedProduct.physicalStock < 0 },
      );
      if (unallocatedQty)
        await tx.stockMovement.update({
          where: { id: movement.id },
          data: { unallocatedQty },
        });
    }
  }

  private async restoreDeliveredStock(
    tx: Prisma.TransactionClient,
    saleId: string,
    requirements: StockRequirement[],
  ): Promise<void> {
    const originalMovements = await tx.stockMovement.findMany({
      where: {
        sourceType: "Sale",
        sourceId: saleId,
        type: "Venta",
      },
      select: { id: true, productId: true },
    });
    const originalByProduct = new Map(
      originalMovements.map((movement) => [movement.productId, movement.id]),
    );

    for (const requirement of requirements) {
      await tx.product.update({
        where: { id: requirement.productId },
        data: { physicalStock: { increment: requirement.qty } },
      });
      const reversal = await tx.stockMovement.create({
        data: {
          productId: requirement.productId,
          type: "Reverso",
          sourceType: "Sale",
          sourceId: saleId,
          physicalDelta: requirement.qty,
          reversalOfId: originalByProduct.get(requirement.productId),
        },
      });
      const product = await tx.product.findUniqueOrThrow({
        where: { id: requirement.productId },
        select: { costAmountCents: true },
      });
      await this.inventoryLotsService.reverse(
        tx,
        originalByProduct.get(requirement.productId) ?? "",
        reversal.id,
        requirement.productId,
        -requirement.qty,
        product.costAmountCents,
      );
    }
  }

  private async loadSaleInTransaction(
    tx: Prisma.TransactionClient,
    id: string,
  ): Promise<SaleWithRelations> {
    const sale = await tx.sale.findUnique({
      where: { id },
      include: saleInclude,
    });

    if (!sale) {
      throw new NotFoundException("Venta no encontrada.");
    }

    return sale;
  }

  private serializePricingContext(
    context: SalePricingContext,
  ): SalePricingResponse {
    return {
      pricing: context.pricing,
      ...(context.finance ? { finance: context.finance } : {}),
      couponId: context.coupon?.id ?? null,
      couponCode: context.coupon?.code ?? null,
      couponType: context.coupon?.discountType ?? null,
      couponBasisPoints: context.coupon?.discountBasisPoints ?? null,
      couponValueAmountCents: context.coupon?.discountAmountCents ?? null,
      subtotalAmountCents: context.totals.subtotalAmountCents,
      discountAmountCents: context.totals.discountAmountCents,
      netAmountCents: context.totals.netAmountCents,
      surchargeBasisPoints: context.payment.surchargeBasisPoints,
      surchargeAmountCents: context.totals.surchargeAmountCents,
      paymentCommissionBasisPoints: context.payment.commissionBasisPoints,
      paymentCommissionAmountCents: context.paymentCommissionAmountCents,
      totalAmountCents: context.totals.totalAmountCents,
      cashReceivedAmountCents: context.totals.cashReceivedAmountCents,
      changeAmountCents: context.totals.changeAmountCents,
      cashShortfallAmountCents: context.totals.cashShortfallAmountCents,
    };
  }

  private serializeSale(sale: SaleWithRelations): SaleResponse {
    return {
      id: sale.id,
      fiscalDocuments: sale.fiscalDocuments,
      pricingSnapshot: sale.pricingSnapshot
        ? (JSON.parse(sale.pricingSnapshot) as PricingSnapshot)
        : null,
      number: sale.number,
      date: sale.date.toISOString(),
      customerName: sale.customerName,
      customerPhone: sale.customerPhone,
      customerId: sale.customerId,
      paymentTerms: sale.paymentTerms,
      ...(sale.financeSnapshot
        ? { finance: JSON.parse(sale.financeSnapshot) as SaleFinance }
        : {}),
      deliveryStatus: sale.deliveryStatus,
      status: sale.status,
      paymentMethodId: sale.paymentMethodId,
      payment:
        sale.paymentMethodName || sale.paymentMethod?.name || "Cuotas directas",
      items: sale.items.map((item) => ({
        id: item.id,
        itemType: item.itemType,
        productId: item.productId,
        comboId: item.comboId,
        productName: item.productName,
        name: item.productName,
        barcode: item.barcode,
        qty: item.qty,
        unitPriceAmountCents: item.unitPriceAmountCents,
        lineTotalAmountCents: item.lineTotalAmountCents,
        comboDiscountAmountCents: item.comboDiscountAmountCents,
        ...(item.cutModels ? { cutModels: JSON.parse(item.cutModels) as SaleCutModelDto[] } : {}),
        components: item.components.map((component) => ({
          productId: component.productId,
          productName: component.productName,
          name: component.productName,
          barcode: component.barcode,
          qtyPerCombo: component.qtyPerCombo,
          qty: component.totalQty,
        })),
      })),
      couponId: sale.couponId,
      couponCode: sale.couponCode,
      couponType: this.parseCouponType(sale.couponType),
      couponBasisPoints: sale.couponBasisPoints,
      couponValueAmountCents: sale.couponValueAmountCents,
      subtotalAmountCents: sale.subtotalAmountCents,
      discountAmountCents: sale.discountAmountCents,
      netAmountCents: sale.subtotalAmountCents - sale.discountAmountCents,
      surchargeBasisPoints: sale.surchargeBasisPoints,
      surchargeAmountCents: sale.surchargeAmountCents,
      paymentCommissionBasisPoints: sale.paymentCommissionBasisPoints,
      paymentCommissionAmountCents: sale.paymentCommissionAmountCents,
      totalAmountCents: sale.totalAmountCents,
      cashReceivedAmountCents: sale.cashReceivedAmountCents,
      changeAmountCents: sale.changeAmountCents,
      cashShortfallAmountCents: 0,
      cancelReason: sale.cancelReason,
      cancelledAt: sale.cancelledAt?.toISOString() ?? null,
    };
  }

  private parseCouponType(value: string | null): CouponDiscountType | null {
    return value === "Percentage" || value === "FixedAmount" ? value : null;
  }
}
