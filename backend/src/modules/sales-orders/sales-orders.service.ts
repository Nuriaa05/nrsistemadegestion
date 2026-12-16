import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { ReceiptNumberService } from "../../domain/receipt-number.service";
import { StockRulesService } from "../../domain/stock-rules.service";
import { PrismaService } from "../../prisma/prisma.service";
import {
  cashHistoryOffset,
  HISTORY_PAGE_SIZE,
} from "../cash-sessions/cash-history";
import {
  businessToday,
  canonicalPayload,
  money,
  validateBusinessDate,
} from "../collections/finance-rules";
import { TotalsService } from "../../domain/totals.service";
import { PricingResolver, pricingFingerprint, retailPricingLine } from "../price-lists/pricing-resolver";
import { SalesService } from "../sales/sales.service";
import { getOrderShipping, orderShippingSelect } from "./sales-order-shipping";
import type {
  CancelSalesOrderDto,
  CreateSalesOrderDto,
  ListSalesOrdersDto,
  OrderPaymentDto,
  QuoteSalesOrderDto,
} from "./sales-orders.dto";

export const orderInclude = {
  items: { orderBy: { productName: "asc" } },
  payments: { orderBy: { createdAt: "asc" } },
  customer: orderShippingSelect.customer,
  sale: { select: { id: true, number: true, status: true } },
} satisfies Prisma.SalesOrderInclude;
type Order = Prisma.SalesOrderGetPayload<{ include: typeof orderInclude }>;
type PaymentKind = "OrderDeposit" | "OrderBalance" | "OrderRefund";

export function orderSummary(order: Order) {
  const deposit = order.payments.find((p) => p.kind === "OrderDeposit");
  const balance = order.payments.find((p) => p.kind === "OrderBalance");
  const refund = order.payments.find((p) => p.kind === "OrderRefund");
  const depositAmountCents = deposit?.amountCents ?? 0;
  return {
    id: order.id,
    number: order.number,
    status: order.status,
    createdAt: order.createdAt,
    pickupDate: order.pickupDate,
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    shipping: getOrderShipping(order),
    totalAmountCents: order.totalAmountCents,
    depositAmountCents,
    depositPaymentMethod: deposit?.paymentMethodName ?? "",
    balanceAmountCents:
      order.status === "Reserved"
        ? order.totalAmountCents - depositAmountCents
        : 0,
    balancePaymentMethod: balance?.paymentMethodName ?? null,
    refundAmountCents: refund?.amountCents ?? 0,
    refundPaymentMethod: refund?.paymentMethodName ?? null,
    notes: order.notes,
    cancelReason: order.cancelReason,
    items: order.items.map(
      ({ productId, productName, qty, unitPriceAmountCents }) => ({
        productId,
        productName,
        qty,
        unitPriceAmountCents,
      }),
    ),
    sale: order.sale,
  };
}

export type SalesOrderSummary = ReturnType<typeof orderSummary>;

@Injectable()
export class SalesOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly receipts: ReceiptNumberService,
    private readonly stock: StockRulesService,
    private readonly pricing: PricingResolver,
    private readonly sales: SalesService,
    private readonly totals: TotalsService,
  ) {}

  async list({ page = 0, status, search }: ListSalesOrdersDto) {
    const q = search?.trim();
    const where: Prisma.SalesOrderWhereInput = {
      status:
        status === "Overdue" || status === "PendingBalance"
          ? "Reserved"
          : status,
      pickupDate: status === "Overdue" ? { lt: businessToday() } : undefined,
      OR: q
        ? [
            { number: { contains: q.replace(/^PED-/i, "") || q } },
            { customerName: { contains: q } },
            { customerPhone: { contains: q } },
          ]
        : undefined,
    };
    const orderBy = [
      { createdAt: "desc" },
      { number: "desc" },
    ] satisfies Prisma.SalesOrderOrderByWithRelationInput[];
    const skip = cashHistoryOffset(page);

    if (status === "PendingBalance") {
      return this.prisma.$transaction(async (tx) => {
        const reserved = await tx.salesOrder.findMany({
          where,
          orderBy,
          select: {
            id: true,
            totalAmountCents: true,
            payments: {
              where: { kind: "OrderDeposit" },
              select: { amountCents: true },
            },
          },
        });
        const pending = reserved.filter(
          (order) =>
            order.totalAmountCents > (order.payments[0]?.amountCents ?? 0),
        );
        const ids = pending.slice(skip, skip + HISTORY_PAGE_SIZE).map(({ id }) => id);
        const orders = await tx.salesOrder.findMany({
          where: { id: { in: ids } },
          orderBy,
          include: orderInclude,
        });
        return {
          items: orders.map(orderSummary),
          total: pending.length,
          hasMore: pending.length > skip + HISTORY_PAGE_SIZE,
        };
      });
    }

    const orders = await this.prisma.salesOrder.findMany({
      where,
      orderBy,
      skip,
      take: HISTORY_PAGE_SIZE + 1,
      include: orderInclude,
    });
    return {
      items: orders.slice(0, HISTORY_PAGE_SIZE).map(orderSummary),
      hasMore: orders.length > HISTORY_PAGE_SIZE,
    };
  }

  async quote(dto: QuoteSalesOrderDto) {
    return this.prisma.$transaction(async (tx) => {
      const { items, totalAmountCents, snapshot } = await this.priceOrder(
        tx,
        dto,
      );
      return { items, totalAmountCents, fingerprint: snapshot.fingerprint };
    });
  }

  create(dto: CreateSalesOrderDto) {
    return this.prisma.$transaction(async (tx) => {
      const payload = canonicalPayload(dto);
      const existing = await tx.salesOrder.findUnique({
        where: { operationId: dto.operationId },
        include: orderInclude,
      });
      if (existing) {
        if (existing.operationPayload !== payload)
          throw new ConflictException(
            "El pedido ya se guardó con otros datos.",
          );
        return orderSummary(existing);
      }

      const { customer, items, totalAmountCents, snapshot } =
        await this.priceOrder(tx, dto);
      if (
        dto.expectedPricingFingerprint &&
        dto.expectedPricingFingerprint !== snapshot.fingerprint
      )
        throw new ConflictException(
          "Los precios cambiaron. Revisá el total del pedido y volvé a confirmar.",
        );
      if (dto.depositAmountCents > totalAmountCents)
        throw new BadRequestException("La seña supera el total del pedido.");
      const payment = await this.paymentData(
        tx,
        "OrderDeposit",
        dto.depositAmountCents,
        dto.paymentMethodId,
      );
      const shipping = dto.shipping ?? customer;
      const order = await tx.salesOrder.create({
        data: {
          number: await this.receipts.nextOrderNumber(tx),
          operationId: dto.operationId,
          operationPayload: payload,
          customerId: customer.id,
          customerName: customer.name,
          customerPhone: customer.phone ?? "",
          shippingAddress: shipping.address?.trim() ?? "",
          shippingPostalCode: shipping.postalCode?.trim() ?? "",
          shippingProvince: shipping.province?.trim() ?? "",
          notes: dto.notes?.trim() ?? "",
          pickupDate:
            dto.pickupDate == null
              ? null
              : validateBusinessDate(dto.pickupDate),
          totalAmountCents,
          pricingSnapshot: JSON.stringify(snapshot),
          items: { create: items },
          payments: { create: payment },
        },
        include: orderInclude,
      });
      return orderSummary(order);
    });
  }

  updatePickupDate(id: string, pickupDate: string | null) {
    const date = pickupDate === null ? null : validateBusinessDate(pickupDate);
    return this.prisma.$transaction(async (tx) => {
      const changed = await tx.salesOrder.updateMany({
        where: { id, status: "Reserved" },
        data: { pickupDate: date },
      });
      const order = await this.find(tx, id);
      if (!changed.count)
        throw new ConflictException("El pedido ya no está reservado.");
      return orderSummary(order);
    });
  }

  complete(id: string, dto: OrderPaymentDto) {
    return this.prisma.$transaction(async (tx) => {
      const order = await this.find(tx, id);
      if (order.saleId) return { order: orderSummary(order), sale: null };
      await this.changeStatus(tx, order, "Completed");
      const summary = orderSummary(order);
      const balance =
        summary.balanceAmountCents > 0
          ? await this.paymentData(
              tx,
              "OrderBalance",
              summary.balanceAmountCents,
              dto.paymentMethodId,
            )
          : null;
      const paymentMethodName =
        balance && balance.paymentMethodName !== summary.depositPaymentMethod
          ? `Seña: ${summary.depositPaymentMethod} · Saldo: ${balance.paymentMethodName}`
          : summary.depositPaymentMethod;
      const paymentMethod = await tx.paymentMethod.findUnique({
        where: {
          id: balance?.paymentMethodId ?? order.payments[0].paymentMethodId,
        },
      });
      const sale = await this.sales.deliverOrder(
        tx,
        order,
        paymentMethod?.id ?? null,
        paymentMethodName,
      );
      const completed = await tx.salesOrder.update({
        where: { id },
        data: {
          saleId: sale.id,
          payments: balance ? { create: balance } : undefined,
        },
        include: orderInclude,
      });
      return { order: orderSummary(completed), sale };
    });
  }

  cancel(id: string, dto: CancelSalesOrderDto) {
    const reason = dto.reason.trim();
    if (!reason)
      throw new BadRequestException("Indicá el motivo de anulación.");
    return this.prisma.$transaction(async (tx) => {
      const order = await this.find(tx, id);
      if (order.status === "Cancelled") return orderSummary(order);
      return orderSummary(
        await this.changeStatus(tx, order, "Cancelled", reason),
      );
    });
  }

  refund(id: string, dto: OrderPaymentDto) {
    return this.prisma.$transaction(async (tx) => {
      const order = await this.find(tx, id);
      if (order.status !== "Cancelled")
        throw new ConflictException(
          "La devolución de la seña corresponde a un pedido anulado.",
        );
      const summary = orderSummary(order);
      if (summary.refundAmountCents) return summary;
      const payment = await this.paymentData(
        tx,
        "OrderRefund",
        summary.depositAmountCents,
        dto.paymentMethodId,
      );
      const updated = await tx.salesOrder.update({
        where: { id },
        data: { payments: { create: payment } },
        include: orderInclude,
      });
      return orderSummary(updated);
    });
  }

  async receipt(id: string) {
    const [order, business] = await Promise.all([
      this.find(this.prisma, id),
      this.prisma.businessSettings.findFirst({
        select: { name: true, address: true, phone: true },
      }),
    ]);
    return { order: orderSummary(order), business };
  }

  private async priceOrder(
    tx: Prisma.TransactionClient,
    dto: QuoteSalesOrderDto,
  ) {
    const ids = [...new Set(dto.items.map((item) => item.productId))];
    const [customer, products, reserved, pricing] = await Promise.all([
      tx.customer.findUnique({ where: { id: dto.customerId } }),
      tx.product.findMany({
        where: {
          id: { in: ids },
          archived: false,
          saleEnabled: true,
          filmPackId: null,
          isFilmPack: false,
        },
        select: { id: true, name: true, barcode: true, physicalStock: true, requiresCutModel: true },
      }),
      this.stock.getReservedStockByProductIds(ids, tx),
      this.pricing.resolve(tx, dto.items, dto.customerId),
    ]);
    if (!customer?.active)
      throw new BadRequestException("Seleccioná un cliente activo.");
    const { catalogPrices, ...snapshot } = pricing;
    void catalogPrices;
    snapshot.lines = snapshot.lines.map((line) => retailPricingLine(line));
    snapshot.fingerprint = pricingFingerprint({
      pricing: pricing.fingerprint,
      applyRetailPricing: true,
    });
    const byId = new Map(products.map((product) => [product.id, product]));
    const items = snapshot.lines.map((line) => {
      const product = byId.get(line.itemId);
      if (!product)
        throw new BadRequestException(
          "Uno de los productos ya no está disponible para la venta.",
        );
      if (product.requiresCutModel)
        throw new BadRequestException(`«${product.name}» se corta al vender y se carga desde Nueva venta.`);
      const available = Math.max(
        0,
        product.physicalStock - (reserved.get(product.id) ?? 0),
      );
      if (line.qty > available)
        throw new ConflictException(
          `${product.name}: hay ${available} unidades disponibles.`,
        );
      return {
        productId: product.id,
        productName: product.name,
        barcode: product.barcode ?? "",
        qty: line.qty,
        unitPriceAmountCents: line.appliedPriceAmountCents,
      };
    });
    const totalAmountCents = money(
      this.totals.calculateSaleTotals(items, { roundToWholePeso: true }).totalAmountCents,
      true,
    );
    return { customer, items, totalAmountCents, snapshot };
  }

  private async paymentData(
    tx: Prisma.TransactionClient,
    kind: PaymentKind,
    amountCents: number,
    id?: string,
  ) {
    const method = id
      ? await tx.paymentMethod.findUnique({ where: { id } })
      : null;
    if (!method?.enabled)
      throw new BadRequestException("Seleccioná un medio de pago habilitado.");
    const cash = method.cashHandling
      ? await tx.cashSession.findFirst({ where: { closedAt: null } })
      : null;
    if (method.cashHandling && !cash)
      throw new ConflictException(
        "Abrí la Caja diaria para registrar el movimiento en efectivo.",
      );
    return {
      kind,
      amountCents,
      paymentMethodId: method.id,
      paymentMethodName: method.name,
      cashSessionId: cash?.id ?? null,
      createdAt: new Date(),
    };
  }

  private async find(tx: Prisma.TransactionClient, id: string) {
    const order = await tx.salesOrder.findUnique({
      where: { id },
      include: orderInclude,
    });
    if (!order) throw new NotFoundException("Pedido no encontrado.");
    return order;
  }

  private async changeStatus(
    tx: Prisma.TransactionClient,
    order: Order,
    status: string,
    cancelReason?: string,
  ) {
    const changed = await tx.salesOrder.updateMany({
      where: { id: order.id, status: "Reserved" },
      data: { status, cancelReason },
    });
    if (!changed.count)
      throw new ConflictException("El pedido ya no está reservado.");
    return this.find(tx, order.id);
  }
}
