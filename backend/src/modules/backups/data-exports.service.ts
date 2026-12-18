import { Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import {
  CREDIT_NOTE_C,
  displayFiscalNumber,
  readSnapshot,
} from "../billing/fiscal-document";
import { safeAmount } from "../cash-sessions/cash-history";
import { CashMovementsService } from "../cash-sessions/cash-movements.service";
import { CashSessionsService } from "../cash-sessions/cash-sessions.service";
import { getCostedSales } from "../reports/sales-profit";
import {
  orderInclude,
  orderSummary,
} from "../sales-orders/sales-orders.service";

type CsvCell = string | number | boolean | null;
type ExportRows = CsvCell[][];
const pesos = (amount: number | null): number | null =>
  amount === null ? null : amount / 100;
const calendarDate = (date: string) => date.split("-").reverse().join("/");
const dateTimeFormatter = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Buenos_Aires",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const dateTime = (date: Date | null) =>
  date === null ? null : dateTimeFormatter.format(date);

const orderStatuses: Record<string, string> = {
  Reserved: "Reservado",
  Completed: "Completado",
  Cancelled: "Anulado",
};
const orderPayments: Record<string, string> = {
  OrderDeposit: "Seña de pedido",
  OrderBalance: "Saldo de pedido",
  OrderRefund: "Devolución de seña",
};
const cashMovementLabels: Record<string, string> = {
  ...orderPayments,
  Opening: "Apertura",
  CashSale: "Venta en efectivo",
  Closing: "Cierre",
  Transfer: "Transferencia",
  Expense: "Egreso",
};
const fiscalStatuses: Record<string, string> = {
  issuing: "En emisión",
  pending: "Pendiente",
  authorized: "Autorizado",
  rejected: "Rechazado",
};

@Injectable()
export class DataExportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cashSessions: CashSessionsService,
    private readonly cashMovements: CashMovementsService,
  ) {}

  async rows(section: string): Promise<ExportRows> {
    switch (section) {
      case "sale-profits":
        return this.saleProfits();
      case "customer-plans":
        return this.plans();
      case "collections":
        return this.collections();
      case "collection-allocations":
        return this.collectionAllocations();
      case "card-accreditations":
        return this.accreditations();
      case "refunds":
        return this.refunds();
      case "refund-cancellations":
        return this.refundCancellations();
      case "inventory-lots":
        return this.lots();
      case "inventory-allocations":
        return this.inventoryAllocations();
      case "sales-orders":
        return this.salesOrders();
      case "sales-order-items":
        return this.salesOrderItems();
      case "sales-order-payments":
        return this.salesOrderPayments();
      case "cash-sessions":
        return this.dailyCash();
      case "administrative-cash":
        return this.administrativeCash();
      case "cash-movements":
        return this.cashHistory();
      case "fiscal-documents":
        return this.fiscalDocuments();
      default:
        throw new NotFoundException("La sección de exportación no existe.");
    }
  }

  private async salesOrders(): Promise<ExportRows> {
    const orders = await this.prisma.salesOrder.findMany({
      include: orderInclude,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    return [
      [
        "ID pedido",
        "Pedido",
        "Fecha y hora",
        "Cliente",
        "Celular",
        "Estado",
        "Total ARS",
        "Seña ARS",
        "Saldo pendiente ARS",
        "Seña devuelta ARS",
        "Número de venta",
        "Notas",
        "Motivo de anulación",
        "Fecha de retiro",
      ],
      ...orders.map((row) => {
        const order = orderSummary(row);
        return [
          order.id,
          `PED-${order.number}`,
          dateTime(order.createdAt),
          order.customerName,
          order.customerPhone,
          orderStatuses[order.status] ?? order.status,
          pesos(order.totalAmountCents),
          pesos(order.depositAmountCents),
          pesos(order.balanceAmountCents),
          pesos(order.refundAmountCents),
          order.sale?.number ?? null,
          order.notes,
          order.cancelReason,
          order.pickupDate,
        ];
      }),
    ];
  }

  private async salesOrderItems(): Promise<ExportRows> {
    const items = await this.prisma.salesOrderItem.findMany({
      include: { order: { select: { number: true } } },
      orderBy: [
        { order: { createdAt: "desc" } },
        { orderId: "desc" },
        { id: "asc" },
      ],
    });
    return [
      [
        "ID pedido",
        "Pedido",
        "ID producto",
        "Producto",
        "Código",
        "Cantidad",
        "Precio unitario ARS",
        "Subtotal ARS",
      ],
      ...items.map((item) => [
        item.orderId,
        `PED-${item.order.number}`,
        item.productId,
        item.productName,
        item.barcode,
        item.qty,
        pesos(item.unitPriceAmountCents),
        pesos(item.qty * item.unitPriceAmountCents),
      ]),
    ];
  }

  private async salesOrderPayments(): Promise<ExportRows> {
    const payments = await this.prisma.salesOrderPayment.findMany({
      include: { order: { select: { number: true } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    return [
      [
        "ID pago",
        "ID pedido",
        "Pedido",
        "Fecha y hora",
        "Movimiento",
        "Medio de pago",
        "Importe ARS",
        "ID caja diaria",
      ],
      ...payments.map((payment) => [
        payment.id,
        payment.orderId,
        `PED-${payment.order.number}`,
        dateTime(payment.createdAt),
        orderPayments[payment.kind] ?? payment.kind,
        payment.paymentMethodName,
        pesos(
          payment.kind === "OrderRefund"
            ? -payment.amountCents
            : payment.amountCents,
        ),
        payment.cashSessionId,
      ]),
    ];
  }

  private async dailyCash(): Promise<ExportRows> {
    const { active, history } = await this.cashSessions.list("all");
    const sessions = active ? [active, ...history] : history;
    return [
      [
        "ID caja diaria",
        "Apertura",
        "Cierre",
        "Estado",
        "Fondo de cambio ARS",
        "Ventas en efectivo ARS",
        "Señas y saldos netos ARS",
        "Esperado ARS",
        "Contado ARS",
        "Diferencia ARS",
        "Transferido a caja administrativa ARS",
        "Efectivo retenido ARS",
        "Faltante de cambio ARS",
        "Tarjeta de débito ARS",
        "Total de caja ARS",
      ],
      ...sessions.map((session) => [
        session.id,
        dateTime(session.openedAt),
        dateTime(session.closedAt),
        session.closedAt ? "Cerrada" : "Abierta",
        pesos(session.openingAmountCents),
        pesos(session.cashSalesAmountCents),
        pesos(session.cashOrderNetAmountCents),
        pesos(session.expectedAmountCents),
        pesos(session.countedAmountCents),
        pesos(session.differenceAmountCents),
        pesos(session.transferredAmountCents),
        pesos(session.retainedAmountCents),
        pesos(session.changeShortfallCents),
        pesos(session.paymentTotals.debit.amountCents),
        pesos(session.totalCollectedAmountCents),
      ]),
    ];
  }

  private async administrativeCash(): Promise<ExportRows> {
    const movements = await this.prisma.administrativeCashMovement.findMany({
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    return [
      [
        "ID movimiento",
        "Fecha y hora",
        "Movimiento",
        "Concepto",
        "Importe ARS",
        "ID caja diaria",
      ],
      ...movements.map((movement) => [
        movement.id,
        dateTime(movement.createdAt),
        cashMovementLabels[movement.kind] ?? movement.kind,
        movement.description,
        pesos(
          safeAmount(
            movement.kind === "Expense"
              ? -movement.amountCents
              : movement.amountCents,
          ),
        ),
        movement.dailySessionId,
      ]),
    ];
  }

  private async cashHistory(): Promise<ExportRows> {
    const { history } = await this.cashMovements.list({ page: "all" });
    return [
      [
        "ID movimiento",
        "Fecha y hora",
        "Movimiento",
        "Caja",
        "Concepto",
        "Importe ARS",
        "Estado de venta",
      ],
      ...history.map((movement) => [
        movement.id,
        dateTime(new Date(movement.occurredAt)),
        cashMovementLabels[movement.kind] ?? movement.kind,
        movement.kind === "Transfer"
          ? "Caja diaria → Caja administrativa"
          : movement.kind === "Expense"
            ? "Caja administrativa"
            : "Caja diaria",
        movement.description,
        pesos(
          movement.kind === "Expense" || movement.kind === "OrderRefund"
            ? -movement.amountCents
            : movement.amountCents,
        ),
        movement.saleStatus === "VoidedAfterClose"
          ? "Anulada después del cierre"
          : movement.saleStatus === "Voided"
            ? "Anulada"
            : null,
      ]),
    ];
  }

  private async fiscalDocuments(): Promise<ExportRows> {
    const documents = await this.prisma.fiscalDocument.findMany({
      include: {
        sale: { select: { number: true } },
        invoice: { select: { number: true, pointOfSale: true } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    return [
      [
        "ID comprobante fiscal",
        "ID venta",
        "Número de venta",
        "Ambiente",
        "Tipo",
        "Fecha fiscal",
        "CUIT emisor",
        "Punto de venta",
        "Número fiscal",
        "Estado",
        "CAE",
        "Vencimiento CAE",
        "Total ARS",
        "Factura asociada",
        "Motivo de anulación",
      ],
      ...documents.map((document) => {
        const snapshot = readSnapshot(document.snapshot);
        const { invoice, number, pointOfSale } = document;
        return [
          document.id,
          document.saleId,
          document.sale.number,
          document.environment === "production" ? "Producción" : "Homologación",
          document.type === CREDIT_NOTE_C ? "Nota de crédito C" : "Factura C",
          calendarDate(snapshot.date),
          document.issuerCuit,
          pointOfSale,
          number === null ? null : displayFiscalNumber(pointOfSale, number),
          fiscalStatuses[document.status] ?? document.status,
          document.cae,
          document.caeExpiresAt ? calendarDate(document.caeExpiresAt) : null,
          pesos(snapshot.totalAmountCents),
          invoice?.number != null
            ? displayFiscalNumber(invoice.pointOfSale, invoice.number)
            : null,
          document.cancelReason,
        ];
      }),
    ];
  }

  private async saleProfits(): Promise<ExportRows> {
    const header = [
      "ID venta",
      "Comprobante",
      "Cliente original",
      "Fecha de venta",
      "Fecha de entrega",
      "Venta ARS",
      "Costo ARS",
      "Ganancia ARS",
      "Historial de costo completo",
    ];
    const [sales, deliveries] = await Promise.all([
      this.prisma.sale.aggregate({
        where: { status: "Confirmada", deliveryStatus: "Entregado" },
        _min: { date: true },
        _max: { date: true },
      }),
      this.prisma.stockMovement.aggregate({
        where: { sourceType: "Sale", type: "Venta", reversalOfId: null },
        _min: { createdAt: true },
        _max: { createdAt: true },
      }),
    ]);
    if (!sales._min.date) return [header];
    const dates = [
      sales._min.date,
      sales._max.date,
      deliveries._min.createdAt,
      deliveries._max.createdAt,
    ]
      .filter((date): date is Date => date !== null)
      .map((date) => date.getTime());
    const entries = await getCostedSales(
      this.prisma,
      new Date(Math.min(...dates)),
      new Date(Math.max(...dates) + 1),
    );
    return [
      header,
      ...entries.map((sale) => [
        sale.id,
        sale.number,
        sale.customerName ?? "Consumidor final",
        dateTime(new Date(sale.saleDate)),
        dateTime(new Date(sale.deliveredAt)),
        pesos(sale.revenueAmountCents),
        sale.costAmountCents === null
          ? "No disponible"
          : pesos(sale.costAmountCents),
        sale.profitAmountCents === null
          ? "No disponible"
          : pesos(sale.profitAmountCents),
        !sale.missingCost,
      ]),
    ];
  }

  private async plans(): Promise<ExportRows> {
    const plans = await this.prisma.receivablePlan.findMany({
      include: {
        customer: true,
        sale: { select: { number: true, status: true } },
        installments: {
          include: {
            allocations: {
              include: { collection: { select: { reversedAt: true } } },
            },
          },
        },
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    return [
      [
        "ID plan",
        "ID cliente",
        "Cliente",
        "ID venta",
        "Comprobante",
        "Origen",
        "Concepto",
        "Importe original ARS",
        "Cobrado ARS",
        "Saldo pendiente ARS",
        "Cuotas",
        "Estado",
        "Alta",
        "Fecha de anulación",
        "Motivo de anulación",
      ],
      ...plans.map((plan) => {
        const paid = plan.installments.reduce(
          (sum, installment) =>
            sum +
            installment.allocations
              .filter((allocation) => !allocation.collection.reversedAt)
              .reduce((total, allocation) => total + allocation.amountCents, 0),
          0,
        );
        const cancelled =
          plan.status === "Anulado" || plan.sale?.status === "Anulada";
        return [
          plan.id,
          plan.customerId,
          plan.customer.name,
          plan.saleId,
          plan.sale?.number ?? null,
          plan.saleId ? "Venta" : "Saldo anterior",
          plan.title,
          pesos(plan.totalAmountCents),
          pesos(paid),
          cancelled ? 0 : pesos(plan.totalAmountCents - paid),
          plan.installments.length,
          plan.status,
          dateTime(plan.createdAt),
          dateTime(plan.cancelledAt),
          plan.cancelReason,
        ];
      }),
    ];
  }

  private async collections(): Promise<ExportRows> {
    const entries = await this.prisma.collection.findMany({
      include: { sale: { select: { number: true } } },
      orderBy: [{ date: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    });
    return [
      [
        "ID cobro",
        "ID cliente",
        "Cliente original",
        "ID venta",
        "Comprobante",
        "Fecha",
        "Tipo de cobro",
        "ID medio de cobro",
        "Medio de cobro original",
        "Importe ARS",
        "Importe vigente ARS",
        "Efectivo recibido ARS",
        "Vuelto ARS",
        "Revertido",
        "Fecha de reversión",
        "Motivo de reversión",
        "Registrado el",
      ],
      ...entries.map((entry) => [
        entry.id,
        entry.customerId,
        entry.customerName,
        entry.saleId,
        entry.sale?.number ?? null,
        calendarDate(entry.date),
        entry.kind === "Immediate"
          ? "Contado"
          : entry.kind === "Upfront"
            ? "Anticipo"
            : "Cuotas directas",
        entry.paymentMethodId,
        entry.paymentMethodName,
        pesos(entry.amountCents),
        entry.reversedAt ? 0 : pesos(entry.amountCents),
        pesos(entry.cashReceivedAmountCents),
        pesos(entry.changeAmountCents),
        !!entry.reversedAt,
        dateTime(entry.reversedAt),
        entry.reversalReason,
        dateTime(entry.createdAt),
      ]),
    ];
  }

  private async collectionAllocations(): Promise<ExportRows> {
    const entries = await this.prisma.collectionAllocation.findMany({
      include: {
        collection: true,
        installment: {
          include: {
            plan: { include: { sale: { select: { number: true } } } },
          },
        },
      },
      orderBy: { id: "asc" },
    });
    return [
      [
        "ID aplicación",
        "ID cobro",
        "ID cliente",
        "Cliente original",
        "Fecha del cobro",
        "ID plan",
        "Concepto",
        "ID venta",
        "Comprobante",
        "ID cuota",
        "Cuota",
        "Vencimiento",
        "Importe aplicado ARS",
        "Cobro revertido",
      ],
      ...entries.map((entry) => [
        entry.id,
        entry.collectionId,
        entry.collection.customerId,
        entry.collection.customerName,
        calendarDate(entry.collection.date),
        entry.installment.planId,
        entry.installment.plan.title,
        entry.installment.plan.saleId,
        entry.installment.plan.sale?.number ?? null,
        entry.installmentId,
        entry.installment.number,
        calendarDate(entry.installment.dueDate),
        pesos(entry.amountCents),
        !!entry.collection.reversedAt,
      ]),
    ];
  }

  private async accreditations(): Promise<ExportRows> {
    const entries = await this.prisma.cardAccreditation.findMany({
      include: {
        settlement: {
          include: {
            sale: {
              select: { number: true, customerId: true, customerName: true },
            },
          },
        },
      },
      orderBy: [{ date: "asc" }, { id: "asc" }],
    });
    return [
      [
        "ID acreditación recibida",
        "ID acreditación prevista",
        "ID venta",
        "Comprobante",
        "ID cliente",
        "Cliente original",
        "Procesador",
        "Fecha",
        "Bruto liquidado ARS",
        "Comisión real ARS",
        "Neto recibido ARS",
        "Neto vigente ARS",
        "Referencia",
        "Revertida",
        "Fecha de reversión",
        "Motivo de reversión",
        "Registrada el",
      ],
      ...entries.map((entry) => [
        entry.id,
        entry.settlementId,
        entry.settlement.saleId,
        entry.settlement.sale.number,
        entry.settlement.sale.customerId,
        entry.settlement.sale.customerName,
        entry.settlement.processor,
        calendarDate(entry.date),
        pesos(entry.grossAmountCents),
        pesos(entry.feeAmountCents),
        pesos(entry.grossAmountCents - entry.feeAmountCents),
        entry.reversedAt
          ? 0
          : pesos(entry.grossAmountCents - entry.feeAmountCents),
        entry.reference,
        !!entry.reversedAt,
        dateTime(entry.reversedAt),
        entry.reversalReason,
        dateTime(entry.createdAt),
      ]),
    ];
  }

  private async refunds(): Promise<ExportRows> {
    const entries = await this.prisma.refund.findMany({
      include: {
        sale: { select: { number: true } },
        plan: { select: { title: true } },
        cancellations: true,
      },
      orderBy: [{ date: "asc" }, { id: "asc" }],
    });
    return [
      [
        "ID devolución",
        "ID cliente",
        "Cliente original",
        "ID venta",
        "Comprobante",
        "ID plan",
        "Concepto del saldo anterior",
        "Fecha",
        "Importe ARS",
        "Egreso de dinero ARS",
        "Egreso vigente ARS",
        "Acreditaciones canceladas ARS",
        "ID medio",
        "Medio original",
        "Motivo",
        "Revertida",
        "Fecha de reversión",
        "Motivo de reversión",
        "Registrada el",
      ],
      ...entries.map((entry) => [
        entry.id,
        entry.customerId,
        entry.customerName,
        entry.saleId,
        entry.sale?.number ?? null,
        entry.planId,
        entry.plan?.title ?? null,
        calendarDate(entry.date),
        pesos(entry.amountCents),
        pesos(entry.cashOutAmountCents),
        entry.reversedAt ? 0 : pesos(entry.cashOutAmountCents),
        pesos(
          entry.cancellations.reduce(
            (sum, cancellation) => sum + cancellation.grossAmountCents,
            0,
          ),
        ),
        entry.paymentMethodId,
        entry.paymentMethodName,
        entry.reason,
        !!entry.reversedAt,
        dateTime(entry.reversedAt),
        entry.reversalReason,
        dateTime(entry.createdAt),
      ]),
    ];
  }

  private async refundCancellations(): Promise<ExportRows> {
    const entries = await this.prisma.refundCancellation.findMany({
      include: {
        refund: true,
        settlement: { include: { sale: { select: { number: true } } } },
      },
      orderBy: { id: "asc" },
    });
    return [
      [
        "ID cancelación",
        "ID devolución",
        "ID acreditación prevista",
        "ID venta",
        "Comprobante",
        "Fecha de devolución",
        "Vencimiento original",
        "Procesador",
        "Bruto cancelado ARS",
        "Devolución revertida",
      ],
      ...entries.map((entry) => [
        entry.id,
        entry.refundId,
        entry.settlementId,
        entry.settlement.saleId,
        entry.settlement.sale.number,
        calendarDate(entry.refund.date),
        calendarDate(entry.settlement.dueDate),
        entry.settlement.processor,
        pesos(entry.grossAmountCents),
        !!entry.refund.reversedAt,
      ]),
    ];
  }

  private async lots(): Promise<ExportRows> {
    const lots = await this.prisma.inventoryLot.findMany({
      include: {
        product: { select: { name: true, barcode: true, archived: true } },
        purchaseItem: { select: { purchaseId: true } },
        payable: { include: { supplier: { select: { name: true } } } },
        originMovement: true,
      },
      orderBy: [{ receivedAt: "asc" }, { id: "asc" }],
    });
    return [
      [
        "ID ingreso",
        "ID producto",
        "Producto",
        "Código",
        "Producto archivado",
        "Clasificación actual",
        "Cantidad inicial",
        "Cantidad restante",
        "Costo unitario histórico ARS",
        "Valor restante al costo ARS",
        "Fecha de ingreso",
        "ID compra",
        "ID ítem de compra",
        "ID deuda",
        "Proveedor de la deuda",
        "ID movimiento de origen",
        "Tipo de origen",
        "ID origen",
        "Nota de origen",
      ],
      ...lots.map((lot) => [
        lot.id,
        lot.productId,
        lot.product.name,
        lot.product.barcode,
        lot.product.archived,
        lot.classification === "Pagada"
          ? "Pagada"
          : lot.classification === "Credito"
            ? "A crédito"
            : "Sin clasificar",
        lot.initialQty,
        lot.remainingQty,
        pesos(lot.unitCostAmountCents),
        pesos(lot.unitCostAmountCents * lot.remainingQty),
        dateTime(lot.receivedAt),
        lot.purchaseItem?.purchaseId ?? null,
        lot.purchaseItemId,
        lot.payableId,
        lot.payable?.supplier.name ?? null,
        lot.originMovementId,
        lot.originMovement?.sourceType ?? null,
        lot.originMovement?.sourceId ?? null,
        lot.originMovement?.note ?? null,
      ]),
    ];
  }

  private async inventoryAllocations(): Promise<ExportRows> {
    const entries = await this.prisma.inventoryAllocation.findMany({
      include: {
        lot: { include: { product: { select: { name: true } } } },
        stockMovement: true,
      },
      orderBy: { id: "asc" },
    });
    return [
      [
        "ID asignación",
        "ID ingreso",
        "ID producto",
        "Producto",
        "ID movimiento",
        "Fecha y hora",
        "Tipo de movimiento",
        "Tipo de origen",
        "ID origen",
        "Cantidad aplicada",
        "Costo unitario histórico ARS",
        "Valor al costo ARS",
        "Reverso del movimiento",
      ],
      ...entries.map((entry) => [
        entry.id,
        entry.lotId,
        entry.lot.productId,
        entry.lot.product.name,
        entry.stockMovementId,
        dateTime(entry.stockMovement.createdAt),
        entry.stockMovement.type,
        entry.stockMovement.sourceType,
        entry.stockMovement.sourceId,
        entry.qty,
        pesos(entry.lot.unitCostAmountCents),
        pesos(entry.qty * entry.lot.unitCostAmountCents),
        entry.stockMovement.reversalOfId,
      ]),
    ];
  }
}
