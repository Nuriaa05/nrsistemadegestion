import { shippingDetailFields } from "@/lib/customer-details";
import { formatOrderPickupDate } from "@/lib/sales-order-follow-up";
import {
  createDemoCatalog,
  demoCatalogRequest,
  recordDemoStockMove,
} from "./demo-catalog";
import { createDemoCommerce, demoCommerceRequest } from "./demo-commerce";
import { DemoError, UNHANDLED, type DemoRequest } from "./demo-contracts";
import {
  createDemoTreasury,
  demoReportsRequest,
  demoTreasuryRequest,
} from "./demo-insights";

const storageKey = "nr-demo-v1";
const demoSessionToken = "nr-demo-ficticia";

function createState() {
  const catalog = createDemoCatalog();
  const commerce = createDemoCommerce(catalog);
  return { catalog, commerce, treasury: createDemoTreasury(), signedIn: false };
}

type DemoState = ReturnType<typeof createState>;
let current: DemoState | undefined;
let lastStored: string | null | undefined;

function state() {
  try {
    const saved = globalThis.localStorage?.getItem(storageKey);
    if (saved !== lastStored) {
      if (saved) current = JSON.parse(saved) as DemoState;
      lastStored = saved;
    }
  } catch {
    // Private browser sessions may decline local storage.
  }
  return (current ??= createState());
}

function save(next: DemoState) {
  current = next;
  try {
    const storage = globalThis.localStorage;
    if (storage) {
      const serialized = JSON.stringify(next);
      storage.setItem(storageKey, serialized);
      lastStored = serialized;
    }
  } catch {
    // The in-memory session remains usable.
  }
}

export function resetDemo() {
  save(createState());
}

function session(state: DemoState) {
  return state.signedIn
    ? { required: true, authenticated: true, csrfToken: demoSessionToken }
    : { required: true, authenticated: false };
}

function dispatch(demo: DemoState, request: DemoRequest): unknown {
  const { method, path, body } = request;
  if (path === "/auth/session" && method === "GET") return session(demo);
  if (path === "/auth/login" && method === "POST") {
    if (body.username !== "demo" || body.password !== "DemoNR2026") {
      throw new DemoError(
        401,
        "Para practicar, ingresá con demo y DemoNR2026.",
      );
    }
    demo.signedIn = true;
    return session(demo);
  }
  if (path === "/auth/logout" && method === "POST") {
    demo.signedIn = false;
    return undefined;
  }
  if (path.startsWith("/backups")) {
    if (method !== "GET")
      throw new DemoError(
        403,
        "En la demo no se importan ni se guardan bases de datos.",
      );
    if (path === "/backups/location")
      return { directory: "Datos ficticios del navegador" };
    if (path === "/backups/automation") return { enabled: false };
    return [];
  }
  if (path === "/billing/settings" && method !== "GET") {
    throw new DemoError(
      403,
      "La facturación de la demo es simulada. No cargues credenciales fiscales.",
    );
  }
  const { catalog, commerce, treasury } = demo;
  const catalogResult = demoCatalogRequest(catalog, request, commerce.sales);
  if (catalogResult !== UNHANDLED) return catalogResult;

  const before =
    method === "GET"
      ? null
      : new Map(
          catalog.products.map((product) => [
            product.id,
            product.physicalStock,
          ]),
        );
  const commerceResult = demoCommerceRequest(commerce, catalog, request);
  if (commerceResult !== UNHANDLED) {
    if (before) {
      for (const product of catalog.products) {
        const qty =
          product.physicalStock -
          (before.get(product.id) ?? product.physicalStock);
        if (qty)
          recordDemoStockMove(
            catalog,
            product,
            qty,
            "Venta",
            "",
            "Movimiento de demostración",
          );
      }
    }
    return commerceResult;
  }

  const treasuryResult = demoTreasuryRequest(treasury, commerce, request);
  if (treasuryResult !== UNHANDLED) return treasuryResult;
  const reportsResult = demoReportsRequest(catalog, commerce, request);
  if (reportsResult !== UNHANDLED) return reportsResult;

  if (method === "GET" && path.startsWith("/supplier-payables")) {
    const totals = {
      balanceCents: 0,
      overdueCents: 0,
      refundPendingCents: 0,
      dueThisMonthCents: 0,
      paidAmountCents: 0,
    };
    if (path === "/supplier-payables/summary") return totals;
    if (path.startsWith("/supplier-payables/account/")) {
      const supplier = catalog.suppliers.find(
        (item) => item.id === path.split("/").at(-1),
      );
      if (!supplier) throw new DemoError(404, "Proveedor no encontrado.");
      return { supplier, payables: [], ...totals };
    }
    return { items: [], total: 0, hasMore: false };
  }
  if (
    method === "GET" &&
    (path.startsWith("/collections") || path.startsWith("/card-settlements"))
  ) {
    if (path === "/collections/summary")
      return {
        customerDebtAmountCents: 0,
        overdueAmountCents: 0,
        monthCommitmentsAmountCents: 0,
        cardPendingAmountCents: 0,
        cardUnscheduledAmountCents: 0,
        collectedAmountCents: 0,
        refundedAmountCents: 0,
        pendingRefundAmountCents: 0,
      };
    return { items: [], total: 0, hasMore: false };
  }
  throw new DemoError(501, "Esta acción no está disponible en la demo.");
}

export function demoFetch(url: string, init: RequestInit = {}): Response {
  try {
    const { pathname, searchParams } = new URL(url);
    const path = pathname.replace(/^\/api(?=\/|$)/, "");
    const method = init.method ?? "GET";
    if (
      path.startsWith("/backups/import") ||
      (typeof init.body === "object" && init.body !== null)
    ) {
      throw new DemoError(
        403,
        "La demo trabaja únicamente con datos ficticios.",
      );
    }
    const body = typeof init.body === "string" ? JSON.parse(init.body) : {};
    const draft = method === "GET" ? state() : structuredClone(state());
    const value = dispatch(draft, { method, path, body, query: searchParams });
    if (method !== "GET") save(draft);
    return value === undefined
      ? new Response(null, { status: 204 })
      : Response.json(value);
  } catch (error) {
    return Response.json(
      {
        message:
          error instanceof DemoError
            ? error.message
            : "No se pudo completar esta operación de demo.",
        ...(error instanceof DemoError && "code" in error
          ? { code: error.code }
          : {}),
      },
      { status: error instanceof DemoError ? error.status : 400 },
    );
  }
}

function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ] ?? char,
  );
}

const ars = new Intl.NumberFormat("es-AR", {
  style: "currency",
  currency: "ARS",
});

export function demoPrintUrl(kind: "fiscal" | "order", id: string) {
  const { commerce } = state();
  const fiscal = kind === "fiscal" ? commerce.fiscalDocuments[id] : undefined;
  const sale = fiscal
    ? commerce.sales.find((entry) => entry.id === fiscal.saleId)
    : undefined;
  const order =
    kind === "order"
      ? commerce.orders.find((entry) => entry.id === id)
      : undefined;
  const title =
    kind === "order"
      ? "Orden de pedido"
      : fiscal?.document.type === 13
        ? "Nota de crédito C"
        : "Factura C";
  const lines =
    order?.items.map((line) => ({
      name: line.productName,
      qty: line.qty,
      price: line.unitPriceAmountCents,
    })) ??
    sale?.items.map((line) => ({
      name: line.name || line.productName,
      qty: line.qty,
      price: line.unitPriceAmountCents,
    })) ??
    [];
  const recipient = fiscal?.document.snapshot.recipient;
  const customer = recipient?.name ?? order?.customerName ?? "Consumidor final";
  const shipping = shippingDetailFields
    .map(({ key, label }) => {
      const value = order?.shipping?.[key];
      return value
        ? `<p><strong>${label}</strong> ${escapeHtml(value)}</p>`
        : "";
    })
    .join("");
  const number = fiscal?.document.number ?? order?.number ?? "DEMO";
  const total = sale?.totalAmountCents ?? order?.totalAmountCents ?? 0;
  const html = `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title} de muestra</title>
    <style>body{font:16px system-ui;max-width:750px;margin:40px auto;padding:0 20px;color:#172033}
    aside{border:2px solid #3948d4;padding:12px;font-weight:bold}table{width:100%;border-collapse:collapse}td,th{text-align:left;padding:10px;border-bottom:1px solid #ddd}</style>
    <aside>DEMOSTRACIÓN · SIN VALIDEZ FISCAL</aside><h1>${title} de muestra</h1>
    <p>NR Sistema de Gestión · ${escapeHtml(number)}</p><p>${escapeHtml(customer)}</p>
    ${recipient?.address ? `<p>${escapeHtml(recipient.address)}</p>` : ""}
    ${shipping}
    ${order?.pickupDate ? `<p>Fecha de retiro ${escapeHtml(formatOrderPickupDate(order.pickupDate))}</p>` : ""}
    <table><thead><tr><th>Producto</th><th>Cant.</th><th>Precio unitario</th></tr></thead>
    <tbody>${lines.map((line) => `<tr><td>${escapeHtml(line.name)}</td><td>${line.qty}</td><td>${ars.format(line.price / 100)}</td></tr>`).join("")}</tbody></table>
    <h2>Total ${ars.format(total / 100)}</h2>${order ? `<p>Seña ${ars.format(order.depositAmountCents / 100)}</p>` : ""}<p>Comprobante generado con datos ficticios.</p></html>`;
  return URL.createObjectURL(
    new Blob([html], { type: "text/html;charset=utf-8" }),
  );
}
