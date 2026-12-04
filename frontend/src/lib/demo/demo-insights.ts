import type { CashMovement, CashSession } from "@/lib/cash-sessions";
import { formatDateInputAR } from "@/lib/formatters";
import type { ApiSale } from "@/lib/repositories/sales-repository";
import type { PhoneModelRankings } from "@/lib/repositories/reports-repository";
import type { SalesOrder } from "@/lib/sales-orders";
import { demoStockRow, type DemoCatalog } from "./demo-catalog";
import {
  DemoError,
  demoInteger,
  demoPage,
  demoText,
  UNHANDLED,
  type DemoRequest,
} from "./demo-contracts";

type AdminEntry = {
  id: string;
  kind: "Transfer" | "Expense";
  description: string;
  amountCents: number;
  createdAt: string;
  dailySessionId: string | null;
};
type DemoSales = { sales: ApiSale[]; orders: SalesOrder[] };

function modelUnits(items: Array<{ model: string; qty: number }>) {
  const counts = new Map<string, { model: string; qty: number }>();
  for (const { model, qty } of items) {
    const name = model.trim().replace(/\s+/g, " ");
    if (!name) continue;
    const key = name.toLocaleLowerCase("es-AR");
    const current = counts.get(key);
    if (current) current.qty += qty;
    else counts.set(key, { model: name, qty });
  }
  return [...counts.values()].sort(
    (a, b) =>
      b.qty - a.qty ||
      a.model.localeCompare(b.model, "es-AR", { numeric: true }),
  );
}

function openSession(
  openingAmountCents: number,
  openedAt = new Date().toISOString(),
): CashSession {
  return {
    id: crypto.randomUUID(),
    openedAt,
    closedAt: null,
    openingAmountCents,
    cashSalesAmountCents: 0,
    cashOrderNetAmountCents: 0,
    expectedAmountCents: openingAmountCents,
    countedAmountCents: null,
    differenceAmountCents: null,
    transferredAmountCents: null,
    retainedAmountCents: null,
    changeShortfallCents: null,
  };
}

export function createDemoTreasury() {
  const previous = new Date(Date.now() - 86400000).toISOString();
  const administrative: AdminEntry[] = [
    {
      id: "transferencia-demo",
      kind: "Transfer",
      description: "Cierre del día anterior",
      amountCents: 6450000,
      createdAt: previous,
      dailySessionId: null,
    },
  ];
  return {
    admin: administrative,
    sessions: [
      openSession(1000000, `${formatDateInputAR(new Date())}T00:00:00-03:00`),
    ],
  };
}

function cashSalesEvents({ sales, orders }: DemoSales): CashMovement[] {
  const orderSaleIds = new Set(
    orders.flatMap((order) => (order.sale ? [order.sale.id] : [])),
  );
  const salesEntries: CashMovement[] = sales
    .filter((sale) => sale.payment === "Efectivo" && !orderSaleIds.has(sale.id))
    .map((sale) => ({
      id: sale.id,
      occurredAt: sale.date,
      kind: "CashSale",
      description: `Venta ${sale.number}`,
      amountCents: sale.totalAmountCents,
      saleStatus: sale.status === "Anulada" ? "Voided" : null,
    }));
  for (const order of orders) {
    if (order.depositPaymentMethod === "Efectivo" && order.depositAmountCents) {
      salesEntries.push({
        id: `${order.id}-deposit`,
        occurredAt: order.createdAt,
        kind: "OrderDeposit",
        description: `Seña de pedido ${order.number}`,
        amountCents: order.depositAmountCents,
        saleStatus: null,
      });
    }
    const sale = sales.find((candidate) => candidate.id === order.sale?.id);
    if (sale && order.balancePaymentMethod === "Efectivo") {
      salesEntries.push({
        id: `${order.id}-balance`,
        occurredAt: sale.date,
        kind: "OrderBalance",
        description: `Saldo de pedido ${order.number}`,
        amountCents: order.totalAmountCents - order.depositAmountCents,
        saleStatus: sale.status === "Anulada" ? "Voided" : null,
      });
    }
    if (order.refundPaymentMethod === "Efectivo" && order.refundAmountCents) {
      salesEntries.push({
        id: `${order.id}-refund`,
        occurredAt: order.createdAt,
        kind: "OrderRefund",
        description: `Devolución de pedido ${order.number}`,
        amountCents: -order.refundAmountCents,
        saleStatus: null,
      });
    }
  }
  return salesEntries;
}

function withSessionTotals(session: CashSession, events: CashMovement[]) {
  if (session.closedAt) return session;
  const related = events.filter(
    (event) =>
      !event.saleStatus &&
      new Date(event.occurredAt) >= new Date(session.openedAt),
  );
  const cashSalesAmountCents = related
    .filter((event) => event.kind === "CashSale")
    .reduce((sum, event) => sum + event.amountCents, 0);
  const cashOrderNetAmountCents = related
    .filter((event) => event.kind !== "CashSale")
    .reduce((sum, event) => sum + event.amountCents, 0);
  return {
    ...session,
    cashSalesAmountCents,
    cashOrderNetAmountCents,
    expectedAmountCents:
      session.openingAmountCents +
      cashSalesAmountCents +
      cashOrderNetAmountCents,
  };
}

export function demoTreasuryRequest(
  treasury: ReturnType<typeof createDemoTreasury>,
  commerce: DemoSales,
  request: DemoRequest,
): unknown {
  const { path, method, query, body } = request;
  const { sessions, admin } = treasury;
  const active = sessions.find((session) => !session.closedAt);
  const activeSession = active
    ? withSessionTotals(active, cashSalesEvents(commerce))
    : null;
  if (path === "/cash-sessions" && method === "GET") {
    const history = demoPage(
      sessions.filter((entry) => entry.closedAt),
      query,
    );
    return {
      active: activeSession,
      history: history.items,
      hasMore: history.hasMore,
    };
  }
  if (path === "/cash-sessions/open" && method === "POST") {
    if (active) throw new DemoError(409, "Ya hay una caja abierta.");
    const amount = demoInteger(body.openingAmountCents, -1);
    if (amount < 0)
      throw new DemoError(400, "Ingresá un fondo inicial válido.");
    const session = openSession(amount);
    sessions.unshift(session);
    return session;
  }
  if (
    path.startsWith("/cash-sessions/") &&
    path.endsWith("/close") &&
    method === "POST"
  ) {
    if (!active || !activeSession || path.split("/")[2] !== active.id)
      throw new DemoError(409, "La caja no está abierta.");
    const counted = demoInteger(body.countedAmountCents, -1);
    if (counted < 0)
      throw new DemoError(400, "Ingresá un total de efectivo válido.");
    const retained = Math.min(active.openingAmountCents, counted);
    const transferred = counted - retained;
    const closedAt = new Date().toISOString();
    Object.assign(active, activeSession, {
      closedAt,
      countedAmountCents: counted,
      retainedAmountCents: retained,
      differenceAmountCents: counted - activeSession.expectedAmountCents,
      transferredAmountCents: transferred,
      changeShortfallCents: active.openingAmountCents - retained,
    });
    if (transferred)
      admin.unshift({
        id: crypto.randomUUID(),
        kind: "Transfer",
        description: "Transferencia de caja diaria",
        amountCents: transferred,
        createdAt: closedAt,
        dailySessionId: active.id,
      });
    return active;
  }
  const incomeAmountCents = admin
    .filter((entry) => entry.kind === "Transfer")
    .reduce((sum, entry) => sum + entry.amountCents, 0);
  const expenseAmountCents = admin
    .filter((entry) => entry.kind === "Expense")
    .reduce((sum, entry) => sum + entry.amountCents, 0);
  const balanceAmountCents = incomeAmountCents - expenseAmountCents;
  if (path === "/administrative-cash" && method === "GET") {
    const history = demoPage(admin, query);
    return {
      balanceAmountCents,
      incomeAmountCents,
      expenseAmountCents,
      history: history.items,
      hasMore: history.hasMore,
    };
  }
  if (path === "/administrative-cash/expenses" && method === "POST") {
    const amountCents = demoInteger(body.amountCents);
    const description = demoText(body.description);
    if (amountCents <= 0 || amountCents > balanceAmountCents || !description)
      throw new DemoError(400, "Revisá el importe, el saldo y el motivo.");
    const movement: AdminEntry = {
      id: crypto.randomUUID(),
      kind: "Expense",
      description,
      amountCents,
      createdAt: new Date().toISOString(),
      dailySessionId: null,
    };
    admin.unshift(movement);
    return movement;
  }
  if (path === "/cash-movements" && method === "GET") {
    const dailyEvents = [
      ...cashSalesEvents(commerce),
      ...sessions.flatMap<CashMovement>((session) => [
        {
          id: `${session.id}-open`,
          kind: "Opening",
          description: "Apertura de caja",
          occurredAt: session.openedAt,
          amountCents: session.openingAmountCents,
          saleStatus: null,
        },
        ...(session.closedAt
          ? [
              {
                id: `${session.id}-close`,
                kind: "Closing" as const,
                description: "Cierre de caja",
                occurredAt: session.closedAt,
                amountCents: session.countedAmountCents ?? 0,
                saleStatus: null,
              },
            ]
          : []),
      ]),
    ];
    const adminEvents: CashMovement[] = admin.map((entry) => ({
      id: entry.id,
      occurredAt: entry.createdAt,
      kind: entry.kind,
      description: entry.description,
      amountCents: entry.amountCents,
      saleStatus: null,
    }));
    const box = query.get("box");
    const rows = (
      box === "Daily"
        ? dailyEvents
        : box === "Administrative"
          ? adminEvents
          : [...dailyEvents, ...adminEvents]
    )
      .filter(
        (entry) =>
          (!query.get("kind") || entry.kind === query.get("kind")) &&
          (!query.get("date") ||
            formatDateInputAR(entry.occurredAt) === query.get("date")),
      )
      .sort(
        (left, right) =>
          new Date(right.occurredAt).getTime() -
          new Date(left.occurredAt).getTime(),
      );
    const history = demoPage(rows, query);
    return { history: history.items, hasMore: history.hasMore };
  }
  return UNHANDLED;
}

export function demoReportsRequest(
  catalog: DemoCatalog,
  commerce: DemoSales,
  request: DemoRequest,
): unknown {
  const { path, method, query } = request;
  if (
    method !== "GET" ||
    !(path.startsWith("/reports/") || path.startsWith("/history"))
  )
    return UNHANDLED;
  const today = formatDateInputAR(new Date());
  const from = query.get("from") || today.slice(0, 8) + "01";
  const to = query.get("to") || today;
  const sales = commerce.sales.filter((sale) => sale.status === "Confirmada");
  const rangeSales = sales.filter(
    (sale) =>
      (!query.get("from") || formatDateInputAR(sale.date) >= from) &&
      (!query.get("to") || formatDateInputAR(sale.date) <= to),
  );
  const todaySales = sales.filter(
    (sale) => formatDateInputAR(sale.date) === today,
  );
  const total = (rows: ApiSale[]) =>
    rows.reduce((sum, sale) => sum + sale.totalAmountCents, 0);
  const pending = sales.filter((sale) => sale.deliveryStatus === "Pendiente");
  const products = catalog.products.filter((product) => !product.archived);
  const purchaseTotal = catalog.purchases
    .filter((purchase) => purchase.status === "Registrada")
    .reduce((sum, purchase) => sum + purchase.totalAmountCents, 0);
  const profit = (rows: ApiSale[]) => {
    const delivered = rows.filter(
      (sale) => sale.deliveryStatus === "Entregado",
    );
    const costAmountCents = delivered.reduce(
      (subtotal, sale) =>
        subtotal +
        sale.items.reduce(
          (sum, item) =>
            sum +
            item.qty *
              (catalog.products.find((product) => product.id === item.productId)
                ?.costAmountCents ?? 0),
          0,
        ),
      0,
    );
    const revenueAmountCents = total(delivered);
    return {
      salesCount: delivered.length,
      missingCostSalesCount: 0,
      revenueAmountCents,
      costAmountCents,
      profitAmountCents: revenueAmountCents - costAmountCents,
    };
  };
  const endpoint = path.split("/")[2];
  if (
    endpoint === "model-rankings" ||
    endpoint === "customer-purchases" ||
    (endpoint === "top-products" && query.has("customerId"))
  ) {
    const from = query.get("from");
    const to = query.get("to");
    const customerId = query.get("customerId");
    const selected = sales.filter(
      (sale) =>
        (!from || new Date(sale.date) >= new Date(from)) &&
        (!to || new Date(sale.date) < new Date(to)) &&
        (!customerId || sale.customerId === customerId),
    );
    if (endpoint === "customer-purchases") {
      const purchasesByCustomer = new Map<string, number>();
      for (const sale of selected) {
        if (sale.customerId)
          purchasesByCustomer.set(
            sale.customerId,
            (purchasesByCustomer.get(sale.customerId) ?? 0) + 1,
          );
      }
      return catalog.customers
        .flatMap(({ id, name, phone }) => {
          const purchases = purchasesByCustomer.get(id);
          return purchases ? [{ id, name, phone, purchases }] : [];
        })
        .sort(
          (a, b) =>
            a.name.localeCompare(b.name, "es-AR") || a.id.localeCompare(b.id),
        );
    }
    if (endpoint === "model-rankings") {
      const models = new Map(
        catalog.customers.map(({ id, phoneModel }) => [id, phoneModel]),
      );
      const accessories = selected.flatMap((sale) => {
        const model = sale.customerId ? models.get(sale.customerId) : undefined;
        if (!model) return [];
        return sale.items.flatMap((item) => {
          if (item.cutModels?.length) return [];
          const qty = item.components?.length
            ? item.components.reduce(
                (total, component) => total + component.qty,
                0,
              )
            : item.qty;
          return [{ model, qty }];
        });
      });
      const cuts = selected.flatMap((sale) =>
        sale.deliveryStatus === "Entregado"
          ? sale.items.flatMap((item) => item.cutModels ?? [])
          : [],
      );
      return {
        accessories: modelUnits(accessories),
        cuts: modelUnits(cuts),
      } satisfies PhoneModelRankings;
    }
    const totals = new Map<
      string,
      {
        name: string;
        qty: number;
        totalAmountCents: number;
        itemType: NonNullable<ApiSale["items"][number]["itemType"]>;
      }
    >();
    for (const item of selected.flatMap((sale) => sale.items)) {
      const key = item.comboId ?? item.productId ?? item.productName;
      const row = totals.get(key) ?? {
        name: item.productName,
        qty: 0,
        totalAmountCents: 0,
        itemType: item.itemType ?? "Product",
      };
      row.qty += item.qty;
      row.totalAmountCents += item.lineTotalAmountCents;
      totals.set(key, row);
    }
    return [...totals.values()].sort(
      (a, b) =>
        b.qty - a.qty ||
        b.totalAmountCents - a.totalAmountCents ||
        a.name.localeCompare(b.name),
    );
  }
  if (endpoint === "dashboard")
    return {
      todayProfit: profit(todaySales),
      todayTotalAmountCents: total(todaySales),
      monthlyTotalAmountCents: total(sales),
      confirmedSalesCount: sales.length,
      stockValueAmountCents: products.reduce(
        (n, item) => n + item.physicalStock * item.costAmountCents,
        0,
      ),
      productCount: products.length,
      recentSales: sales.slice(0, 6),
      pendingDeliveries: pending,
      pendingDeliveriesTotalAmountCents: total(pending),
      stockAlerts: products
        .filter(
          (product) =>
            product.physicalStock - product.reservedStock <= product.minStock,
        )
        .map(demoStockRow),
    };
  if (endpoint === "commercial")
    return {
      sales: rangeSales,
      dailyTotalAmountCents: total(todaySales),
      monthlyTotalAmountCents: total(sales),
      monthlyPurchasesAmountCents: purchaseTotal,
      salesPurchasesDifferenceAmountCents: total(sales) - purchaseTotal,
      deliveredSalesCount: sales.length - pending.length,
      pendingSalesCount: pending.length,
      pendingSalesTotalAmountCents: total(pending),
      productCount: products.length,
    };
  if (endpoint === "sales") return rangeSales;
  if (endpoint === "sales-series" || endpoint === "units-series") {
    const dates = [
      ...new Set(rangeSales.map((sale) => formatDateInputAR(sale.date))),
    ].sort();
    return {
      period: query.get("period") || "month",
      meta: { title: "Actividad de la demo", subtitle: "Datos ficticios" },
      points: dates.map((date) => {
        const rows = rangeSales.filter(
          (sale) => formatDateInputAR(sale.date) === date,
        );
        return {
          from: date,
          to: date,
          label: date.slice(8) + "/" + date.slice(5, 7),
          fullLabel: date,
          v: total(rows),
          units: rows
            .flatMap((sale) => sale.items)
            .reduce((sum, line) => sum + line.qty, 0),
        };
      }),
    };
  }
  if (endpoint === "top-products" || endpoint === "product-consumption") {
    const rows = products
      .map((product) => {
        const items = rangeSales
          .flatMap((sale) => sale.items)
          .filter((item) => item.productId === product.id);
        const qty = items.reduce((sum, item) => sum + item.qty, 0);
        return {
          productId: product.id,
          name: product.name,
          qty,
          totalAmountCents: items.reduce(
            (sum, item) => sum + item.qty * item.unitPriceAmountCents,
            0,
          ),
          directQty: qty,
          comboQty: 0,
          deliveredQty: qty,
          reservedQty: product.reservedStock,
          totalQty: qty,
        };
      })
      .filter((entry) => entry.qty > 0);
    return rows.sort((a, b) =>
      query.get("sort") === "quantity"
        ? b.qty - a.qty
        : b.totalAmountCents - a.totalAmountCents,
    );
  }
  if (endpoint === "payment-methods")
    return catalog.settings.paymentMethods.flatMap((entry) => {
      const rows = rangeSales.filter((sale) => sale.payment === entry.name);
      return rows.length
        ? [
            {
              paymentMethodId: entry.id,
              label: entry.name,
              totalAmountCents: total(rows),
              salesCount: rows.length,
              pct: total(rangeSales)
                ? (100 * total(rows)) / total(rangeSales)
                : 0,
            },
          ]
        : [];
    });
  if (endpoint === "profit") {
    const summary = profit(rangeSales);
    if (path === "/reports/profit/sales") {
      const rows = rangeSales
        .filter((sale) => sale.deliveryStatus === "Entregado")
        .map((sale) => ({
          ...profit([sale]),
          id: sale.id,
          number: sale.number,
          customerName: sale.customerName ?? null,
          saleDate: sale.date,
          deliveredAt: sale.date,
          missingCost: false,
        }));
      const page = demoPage(rows, query, 10);
      const pageSize = Number(query.get("pageSize")) || 10;
      return {
        from,
        to,
        summary,
        ...page,
        page: Number(query.get("page")) || 1,
        pageSize,
        totalPages: Math.ceil(page.total / pageSize),
      };
    }
    return {
      from,
      to,
      summary,
      groupBy: query.get("groupBy") || "day",
      buckets: [{ ...summary, from, to, label: "Período", partial: false }],
    };
  }
  if (path === "/history/months" || path === "/history") {
    const events = [
      ...commerce.sales.map((sale) => ({
        id: `sale-${sale.id}`,
        occurredAt: sale.date,
        type: "sales",
        title: `Venta ${sale.number}`,
        description: sale.customerName || "Consumidor final",
        entityId: sale.id,
        status: sale.status,
        amountCents: sale.totalAmountCents,
      })),
      ...catalog.purchases.map((purchase) => ({
        id: `purchase-${purchase.id}`,
        occurredAt: `${purchase.date}T12:00:00-03:00`,
        type: "purchases",
        title: "Compra",
        description: purchase.supplier.name,
        entityId: purchase.id,
        status: purchase.status,
        amountCents: purchase.totalAmountCents,
      })),
      ...catalog.stockMovements.map((movement) => ({
        id: `stock-${movement.id}`,
        occurredAt: movement.date,
        type: "stock",
        title: movement.type,
        description: movement.productName,
        entityId: movement.productId,
        quantity: movement.qty,
      })),
    ].sort(
      (left, right) =>
        Date.parse(right.occurredAt) - Date.parse(left.occurredAt),
    );
    const day = (event: (typeof events)[number]) =>
      formatDateInputAR(event.occurredAt);
    if (path === "/history/months") {
      return [...new Set(events.map((event) => day(event).slice(0, 7)))].map(
        (month) => ({
          month,
          label: month,
          eventCount: events.filter((event) => day(event).startsWith(month))
            .length,
        }),
      );
    }
    const search = (query.get("query") || "").toLowerCase();
    const matching = events.filter(
      (event) =>
        day(event).startsWith(query.get("day") || query.get("month") || "") &&
        (!query.get("type") || query.get("type") === event.type) &&
        `${event.title} ${event.description}`.toLowerCase().includes(search),
    );
    const skip = Math.max(0, Number(query.get("skip")) || 0);
    const take = Math.max(1, Number(query.get("take")) || 20);
    return {
      items: matching.slice(skip, skip + take),
      total: matching.length,
      hasMore: skip + take < matching.length,
    };
  }
  return UNHANDLED;
}
