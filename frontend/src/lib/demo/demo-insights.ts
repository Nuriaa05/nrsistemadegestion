import type { CashMovement, CashSession } from "@/lib/cash-sessions";
import { formatDateInputAR } from "@/lib/formatters";
import { getCheckoutPaymentKind } from "@/lib/payment-methods";
import type { ApiSale } from "@/lib/repositories/sales-repository";
import type {
  PhoneModelRankings,
  ProductSalesReport,
  ProductSalesRow,
  ProductSalesTotals,
  ReportDateRange,
  ReportProductConsumptionItem,
  SalesClassificationFilters,
  SalesClassificationGrouping,
  SalesClassificationReport,
} from "@/lib/repositories/reports-repository";
import { getReportShortcut } from "@/lib/report-date-range";
import type { SalesOrder } from "@/lib/sales-orders";
import type { DemoCommerce } from "./demo-commerce";
import { demoStockRows, type DemoCatalog } from "./demo-catalog";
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

function previousDemoRange(dates: ReportDateRange): ReportDateRange {
  return {
    from: new Date(
      2 * Date.parse(dates.from) - Date.parse(dates.to),
    ).toISOString(),
    to: dates.from,
  };
}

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
    totalCollectedAmountCents: 0,
    paymentTotals: emptyPaymentTotals(),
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
    .filter(
      (sale) =>
        (sale.payment === "Efectivo" ||
          (sale.finance?.payments && sale.cashReceivedAmountCents != null)) &&
        !orderSaleIds.has(sale.id),
    )
    .map((sale) => ({
      id: sale.id,
      occurredAt: sale.date,
      kind: "CashSale",
      description: `Venta ${sale.number}`,
      amountCents: sale.finance?.payments
        ? (sale.cashReceivedAmountCents ?? 0) - (sale.changeAmountCents ?? 0)
        : sale.totalAmountCents,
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

function emptyPaymentTotals(): CashSession["paymentTotals"] {
  return {
    transfer: { amountCents: 0, unbilledAmountCents: 0 },
    debit: { amountCents: 0, unbilledAmountCents: 0 },
    credit: { amountCents: 0, unbilledAmountCents: 0 },
  };
}

function sessionPayments(session: CashSession, commerce: DemoCommerce) {
  const paymentTotals = emptyPaymentTotals();
  let totalCollectedAmountCents = 0;
  const opened = Date.parse(session.openedAt);
  const ended = session.closedAt ? Date.parse(session.closedAt) : Date.now();
  const sales = new Map(commerce.sales.map((sale) => [sale.id, sale]));
  const orderSaleIds = new Set(commerce.orders.map((order) => order.sale?.id));
  const authorized = new Set(
    Object.values(commerce.fiscalDocuments)
      .filter(
        ({ document }) =>
          document.environment === "production" &&
          document.type === 11 &&
          document.status === "authorized",
      )
      .map(({ saleId }) => saleId),
  );
  const addPayment = (
    date: string,
    name: string,
    amountCents: number,
    sale?: ApiSale,
  ) => {
    const paid = Date.parse(date);
    if (paid < opened || paid > ended) return;
    totalCollectedAmountCents += amountCents;
    const kind = getCheckoutPaymentKind({
      id: "",
      name,
      enabled: true,
      cashHandling: false,
      surchargeBasisPoints: 0,
    });
    const category = kind === "installments" ? "credit" : kind;
    if (
      category !== "transfer" &&
      category !== "debit" &&
      category !== "credit"
    )
      return;
    paymentTotals[category].amountCents += amountCents;
    if (
      sale?.status === "Confirmada" &&
      !authorized.has(sale.id) &&
      amountCents > 0
    )
      paymentTotals[category].unbilledAmountCents += amountCents;
  };

  for (const sale of commerce.sales) {
    if (orderSaleIds.has(sale.id)) continue;
    if (
      sale.status !== "Confirmada" &&
      !(sale.cancelledAt && Date.parse(sale.cancelledAt) > ended)
    )
      continue;
    if (sale.finance?.payments) {
      for (const payment of sale.finance.payments)
        addPayment(
          sale.date,
          payment.paymentMethodName,
          payment.amountCents,
          sale,
        );
    } else {
      addPayment(sale.date, sale.payment, sale.totalAmountCents, sale);
    }
  }
  for (const order of commerce.orders) {
    const sale = order.sale ? sales.get(order.sale.id) : undefined;
    addPayment(
      order.createdAt,
      order.depositPaymentMethod,
      order.depositAmountCents,
      sale,
    );
    if (sale && order.balancePaymentMethod)
      addPayment(
        sale.date,
        order.balancePaymentMethod,
        order.totalAmountCents - order.depositAmountCents,
        sale,
      );
    if (order.refundPaymentMethod)
      addPayment(
        commerce.orderDetails[order.id]?.refundedAt ?? order.createdAt,
        order.refundPaymentMethod,
        -order.refundAmountCents,
      );
  }
  return { paymentTotals, totalCollectedAmountCents };
}

function withSessionTotals(
  session: CashSession,
  events: CashMovement[],
  commerce: DemoCommerce,
) {
  const payments = sessionPayments(session, commerce);
  if (session.closedAt) return { ...session, ...payments };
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
    ...payments,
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
  commerce: DemoCommerce,
  request: DemoRequest,
): unknown {
  const { path, method, query, body } = request;
  const { sessions, admin } = treasury;
  const active = sessions.find((session) => !session.closedAt);
  const activeSession = active
    ? withSessionTotals(active, cashSalesEvents(commerce), commerce)
    : null;
  if (path === "/cash-sessions" && method === "GET") {
    const history = demoPage(
      sessions.filter((entry) => entry.closedAt),
      query,
    );
    return {
      active: activeSession,
      history: history.items.map((session) =>
        withSessionTotals(session, [], commerce),
      ),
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

function demoProductSales(
  catalog: DemoCatalog,
  sales: ApiSale[],
  sort: string | null,
  { categoryId, subcategoryId }: SalesClassificationFilters,
): ProductSalesReport {
  const products = new Map(
    catalog.products.map((product) => [product.id, product]),
  );
  const rows = new Map<string, ProductSalesRow>();
  for (const sale of sales) {
    const weights = sale.items.map((item) =>
      Math.max(0, item.lineTotalAmountCents),
    );
    const subtotal = weights.reduce((sum, weight) => sum + weight, 0);
    let cumulativeWeight = 0;
    let previousRevenue = 0;
    for (const [index, item] of sale.items.entries()) {
      cumulativeWeight += subtotal ? weights[index] : 1;
      const cumulativeRevenue = Math.trunc(
        (sale.totalAmountCents * cumulativeWeight) /
          (subtotal || sale.items.length),
      );
      const revenue = cumulativeRevenue - previousRevenue;
      previousRevenue = cumulativeRevenue;
      const itemType = item.itemType ?? "Product";
      const product =
        itemType === "Product" && item.productId
          ? products.get(item.productId)
          : undefined;
      if (
        (categoryId && product?.category.id !== categoryId) ||
        (subcategoryId && product?.subcategory?.id !== subcategoryId)
      )
        continue;
      const id = item.productId ?? item.comboId;
      const key = `${itemType}:${id ?? item.barcode ?? item.name}`;
      const row = rows.get(key) ?? {
        key,
        code: item.barcode,
        name: item.name,
        itemType,
        components: [],
        qty: 0,
        revenueAmountCents: 0,
        netAmountCents: 0,
        costAmountCents: 0,
        profitAmountCents: null,
        marginPct: null,
        participationPct: 0,
      };
      const base = sale.pricingSnapshot?.lines.find(
        (line) => line.itemType === itemType && line.itemId === id,
      )?.retailBasePriceAmountCents;
      const stock = product?.filmPackId
        ? products.get(product.filmPackId)
        : product;
      const stockLines =
        itemType === "Combo"
          ? (item.components ?? []).map(({ productId, qty }) => ({
              product: products.get(productId),
              qty,
            }))
          : [{ product: stock, qty: item.qty }];
      const cost =
        sale.deliveryStatus === "Entregado" &&
        stockLines.length &&
        stockLines.every(({ product }) => product !== undefined)
          ? stockLines.reduce(
              (sum, { product, qty }) =>
                sum + (product?.costAmountCents ?? 0) * qty,
              0,
            )
          : null;
      row.qty += item.qty;
      row.revenueAmountCents += revenue;
      row.netAmountCents +=
        base === undefined || item.lineTotalAmountCents <= 0
          ? revenue
          : Math.round((base * item.qty * revenue) / item.lineTotalAmountCents);
      row.costAmountCents =
        row.costAmountCents === null || cost === null
          ? null
          : row.costAmountCents + cost;
      for (const component of item.components ?? []) {
        const name = component.productName || component.name || "Producto";
        const existing = row.components.find((entry) => entry.name === name);
        if (existing) existing.qty += component.qty;
        else row.components.push({ name, qty: component.qty });
      }
      rows.set(key, row);
    }
  }
  const summary: ProductSalesTotals = {
    qty: 0,
    revenueAmountCents: 0,
    netAmountCents: 0,
    costAmountCents: 0,
    profitAmountCents: null,
    marginPct: null,
  };
  const updateProfit = (amounts: ProductSalesTotals) => {
    amounts.profitAmountCents =
      amounts.costAmountCents === null
        ? null
        : amounts.revenueAmountCents - amounts.costAmountCents;
    amounts.marginPct =
      amounts.profitAmountCents !== null && amounts.revenueAmountCents > 0
        ? (100 * amounts.profitAmountCents) / amounts.revenueAmountCents
        : null;
  };
  for (const row of rows.values()) {
    summary.qty += row.qty;
    summary.revenueAmountCents += row.revenueAmountCents;
    summary.netAmountCents += row.netAmountCents;
    summary.costAmountCents =
      summary.costAmountCents === null || row.costAmountCents === null
        ? null
        : summary.costAmountCents + row.costAmountCents;
    updateProfit(row);
  }
  updateProfit(summary);
  const ranked = [...rows.values()];
  for (const row of ranked)
    row.participationPct = summary.revenueAmountCents
      ? (100 * row.revenueAmountCents) / summary.revenueAmountCents
      : 0;
  ranked.sort((a, b) =>
    sort === "revenue"
      ? b.revenueAmountCents - a.revenueAmountCents || b.qty - a.qty
      : b.qty - a.qty || b.revenueAmountCents - a.revenueAmountCents,
  );
  return { summary, rows: ranked };
}

function demoSalesByClassification(
  catalog: DemoCatalog,
  sales: ApiSale[],
  groupBy: SalesClassificationGrouping,
  { categoryId, subcategoryId }: SalesClassificationFilters,
): SalesClassificationReport {
  const products = new Map(
    catalog.products.map((product) => [product.id, product]),
  );
  const groups = new Map<string, SalesClassificationReport["rows"][number]>();
  const summary: SalesClassificationReport["summary"] = {
    salesCount: 0,
    units: 0,
    revenueAmountCents: 0,
    profitAmountCents: 0,
  };
  for (const sale of sales) {
    const weights = sale.items.map((item) =>
      Math.max(0, item.lineTotalAmountCents),
    );
    const subtotal = weights.reduce((sum, weight) => sum + weight, 0);
    const touched = new Set<SalesClassificationReport["rows"][number]>();
    let cumulativeWeight = 0;
    let previousRevenue = 0;
    for (const [index, item] of sale.items.entries()) {
      cumulativeWeight += subtotal ? weights[index] : 1;
      const cumulativeRevenue = Number(
        (BigInt(sale.totalAmountCents) * BigInt(cumulativeWeight)) /
          BigInt(subtotal || sale.items.length),
      );
      const revenue = cumulativeRevenue - previousRevenue;
      previousRevenue = cumulativeRevenue;

      const combo = item.itemType === "Combo";
      const product =
        !combo && item.productId ? products.get(item.productId) : undefined;
      if (
        (categoryId && product?.category.id !== categoryId) ||
        (subcategoryId && product?.subcategory?.id !== subcategoryId)
      )
        continue;
      const subcategory =
        groupBy === "subcategory" ? product?.subcategory : undefined;
      const key = combo
        ? "combos"
        : JSON.stringify([product?.category.id, subcategory?.id]);
      const row = groups.get(key) ?? {
        key,
        categoryName: combo
          ? "Combos"
          : (product?.category.name ?? "Sin rubro identificado"),
        subcategoryName:
          groupBy === "subcategory" && !combo
            ? (subcategory?.name ?? "Sin subrubro")
            : null,
        salesCount: 0,
        units: 0,
        revenueAmountCents: 0,
        profitAmountCents: 0,
      };
      const stockProduct = product?.filmPackId
        ? products.get(product.filmPackId)
        : product;
      const costs = combo
        ? (item.components ?? []).map(({ productId, qty }) => {
            const stock = products.get(productId);
            return stock && stock.costAmountCents * qty;
          })
        : [stockProduct && stockProduct.costAmountCents * item.qty];
      const profit =
        costs.length &&
        costs.every((cost): cost is number => cost !== undefined)
          ? revenue - costs.reduce((sum, cost) => sum + cost, 0)
          : null;
      row.units += item.qty;
      row.revenueAmountCents += revenue;
      row.profitAmountCents =
        row.profitAmountCents === null || profit === null
          ? null
          : row.profitAmountCents + profit;
      groups.set(key, row);
      touched.add(row);
    }
    if (touched.size) summary.salesCount += 1;
    for (const row of touched) row.salesCount += 1;
  }
  const rows = [...groups.values()].sort(
    (a, b) =>
      b.revenueAmountCents - a.revenueAmountCents ||
      a.categoryName.localeCompare(b.categoryName, "es-AR") ||
      (a.subcategoryName ?? "").localeCompare(b.subcategoryName ?? "", "es-AR"),
  );
  for (const row of rows) {
    summary.units += row.units;
    summary.revenueAmountCents += row.revenueAmountCents;
    summary.profitAmountCents =
      summary.profitAmountCents === null || row.profitAmountCents === null
        ? null
        : summary.profitAmountCents + row.profitAmountCents;
  }
  return { groupBy, summary, rows };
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
  const salesInRange = (dates: ReportDateRange) =>
    sales.filter((sale) => {
      const date = Date.parse(sale.date);
      return date >= Date.parse(dates.from) && date < Date.parse(dates.to);
    });
  const pending = sales.filter((sale) => sale.deliveryStatus === "Pendiente");
  const products = catalog.products.filter((product) => !product.archived);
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
  const filmPacksOnly =
    endpoint === "product-consumption" && query.get("filmPacksOnly") === "true";
  if (endpoint === "product-sales" || filmPacksOnly) {
    const range = query.get("range");
    const recentDays =
      range === "30d"
        ? 30
        : range === "90d"
          ? 90
          : range === "year"
            ? 365
            : undefined;
    const start = query.has("from")
      ? new Date(query.get("from")!).getTime()
      : recentDays
        ? new Date(getReportShortcut("today").from).getTime() -
          (recentDays - 1) * 86400000
        : -Infinity;
    const end = query.has("to")
      ? new Date(query.get("to")!).getTime()
      : recentDays
        ? new Date(getReportShortcut("today").to).getTime()
        : Infinity;
    const selected = sales.filter(
      (sale) => Date.parse(sale.date) >= start && Date.parse(sale.date) < end,
    );
    if (filmPacksOnly) {
      const byId = new Map(
        catalog.products.map((product) => [product.id, product]),
      );
      const usage = new Map<string, ReportProductConsumptionItem>();
      for (const sale of selected) {
        if (sale.deliveryStatus !== "Entregado") continue;
        for (const item of sale.items) {
          if (!item.productId || item.itemType === "Combo") continue;
          const product = byId.get(item.productId);
          const pack = byId.get(product?.filmPackId ?? item.productId);
          if (!pack?.isFilmPack) continue;
          const row = usage.get(pack.id) ?? {
            productId: pack.id,
            name: pack.name,
            directQty: 0,
            comboQty: 0,
            deliveredQty: 0,
            reservedQty: 0,
            totalQty: 0,
          };
          row.directQty += item.qty;
          row.deliveredQty += item.qty;
          row.totalQty += item.qty;
          usage.set(pack.id, row);
        }
      }
      return [...usage.values()].sort(
        (a, b) =>
          b.deliveredQty - a.deliveredQty || a.name.localeCompare(b.name),
      );
    }
    return demoProductSales(catalog, selected, query.get("sort"), {
      categoryId: query.get("categoryId") ?? undefined,
      subcategoryId: query.get("subcategoryId") ?? undefined,
    });
  }
  if (endpoint === "sales-by-classification") {
    const groupBy = query.get("groupBy") ?? "category";
    if (groupBy !== "category" && groupBy !== "subcategory")
      throw new DemoError(400, "Elegí agrupar por rubro o subrubro.");
    const month = getReportShortcut("thisMonth");
    const start = new Date(query.get("from") ?? month.from);
    const end = new Date(query.get("to") ?? month.to);
    const delivered = sales.filter(
      (sale) =>
        sale.deliveryStatus === "Entregado" &&
        new Date(sale.date) >= start &&
        new Date(sale.date) < end,
    );
    return demoSalesByClassification(catalog, delivered, groupBy, {
      categoryId: query.get("categoryId") ?? undefined,
      subcategoryId: query.get("subcategoryId") ?? undefined,
    });
  }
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
  if (endpoint === "dashboard") {
    const stockAlerts = demoStockRows(catalog, sales).filter(
      (product) => product.hasStockAlert,
    );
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
      stockAlertsCount: stockAlerts.length,
      stockAlerts: stockAlerts
        .sort((a, b) => a.availableStock - b.availableStock)
        .slice(0, 5),
    };
  }
  if (endpoint === "commercial") {
    const todayDates = getReportShortcut("today");
    const exactDates = query.has("from") && query.has("to");
    const dates = exactDates ? { from, to } : getReportShortcut("thisMonth");
    const previousDay = previousDemoRange(todayDates);
    const previousPeriod = previousDemoRange(dates);
    const current = salesInRange(dates);
    const previous = salesInRange(previousPeriod);
    const open = current.filter((sale) => sale.deliveryStatus === "Pendiente");
    const purchaseAmounts = (range: ReportDateRange) => {
      const first = formatDateInputAR(range.from);
      const last = formatDateInputAR(new Date(Date.parse(range.to) - 1));
      return catalog.purchases
        .filter(
          ({ date, status }) =>
            status === "Registrada" && date >= first && date <= last,
        )
        .reduce((sum, purchase) => sum + purchase.totalAmountCents, 0);
    };
    const units = (rows: ApiSale[]) =>
      rows.reduce(
        (sum, sale) => sale.items.reduce((qty, item) => qty + item.qty, sum),
        0,
      );
    const currentPurchases = purchaseAmounts(dates);
    return {
      sales: current,
      dailyTotalAmountCents: total(todaySales),
      monthlyTotalAmountCents: total(current),
      monthlyPurchasesAmountCents: currentPurchases,
      salesPurchasesDifferenceAmountCents: total(current) - currentPurchases,
      unitsSold: units(current),
      deliveredSalesCount: current.length - open.length,
      pendingSalesCount: open.length,
      pendingSalesTotalAmountCents: total(open),
      productCount: products.length,
      comparison: {
        day: exactDates
          ? null
          : {
              ...previousDay,
              totalAmountCents: total(salesInRange(previousDay)),
            },
        period: {
          ...previousPeriod,
          salesCount: previous.length,
          unitsSold: units(previous),
          totalAmountCents: total(previous),
          purchasesAmountCents: purchaseAmounts(previousPeriod),
        },
      },
    };
  }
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
      const amounts = rangeSales.flatMap((sale) =>
        sale.finance?.payments
          ? sale.finance.payments
              .filter((part) => part.paymentMethodId === entry.id)
              .map((part) => part.amountCents)
          : sale.payment === entry.name
            ? [sale.totalAmountCents]
            : [],
      );
      const totalAmountCents = amounts.reduce((sum, amount) => sum + amount, 0);
      return amounts.length
        ? [
            {
              paymentMethodId: entry.id,
              label: entry.name,
              totalAmountCents,
              salesCount: amounts.length,
              pct: total(rangeSales)
                ? (100 * totalAmountCents) / total(rangeSales)
                : 0,
            },
          ]
        : [];
    });
  if (endpoint === "profit") {
    const dates =
      query.has("from") && query.has("to")
        ? { from, to }
        : getReportShortcut("thisMonth");
    const periodSales = salesInRange(dates);
    const summary = profit(periodSales);
    if (path === "/reports/profit/sales") {
      const rows = periodSales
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
        ...dates,
        summary,
        ...page,
        page: Number(query.get("page")) || 1,
        pageSize,
        totalPages: Math.ceil(page.total / pageSize),
      };
    }
    const previous = previousDemoRange(dates);
    return {
      ...dates,
      summary,
      previous: { ...previous, summary: profit(salesInRange(previous)) },
      groupBy: query.get("groupBy") || "day",
      buckets: [{ ...summary, ...dates, label: "Período", partial: false }],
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
