import { formatDateAR } from "@/lib/formatters";
import {
  formatPurchaseProductName,
  purchaseProductOrder,
} from "@/lib/purchase-history";

export type PurchaseOrderPrintData = {
  supplierName: string;
  businessName?: string;
  date: string;
  documentNumber?: string | null;
  status: "Borrador" | "Registrada";
  items: { name: string; code?: string; qty: number }[];
};

const entities: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (character) => entities[character]);

export function buildPurchaseOrderHtml(order: PurchaseOrderPrintData): string {
  const reference = order.documentNumber?.trim();
  const date = formatDateAR(`${order.date}T12:00:00Z`);
  const rows = [...order.items]
    .sort((a, b) => purchaseProductOrder.compare(a.name, b.name))
    .map(
      ({ code, name, qty }) =>
        `<tr><td>${escapeHtml(code?.trim() || "—")}</td><td>${escapeHtml(formatPurchaseProductName(name))}</td><td>${escapeHtml(String(qty))}</td><td></td></tr>`,
    )
    .join("");

  return `<!doctype html>
<html lang="es-AR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Orden de compra</title>
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 20px; background: #f4f4f5; color: #18181b; font: 14px/1.45 Arial, sans-serif; }
    nav { max-width: 210mm; margin: 0 auto 12px; display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 8px; }
    button { font: inherit; border: 1px solid #d4d4d8; background: white; color: #18181b; cursor: pointer; padding: 8px 12px; border-radius: 6px; }
    button:focus-visible { outline: 2px solid #3d4ed8; }
    #print-purchase { background: #3d4ed8; color: white; }
    main { max-width: 210mm; margin: auto; padding: 12mm; background: white; }
    header { border-bottom: 2px solid #18181b; padding-bottom: 12px; margin-bottom: 16px; }
    h1 { font-size: 24px; margin: 0 0 8px; }
    h2 { font-size: 14px; margin: 0 0 6px; }
    p { margin: 0 0 4px; }
    dl { margin: 12px 0 0; display: grid; gap: 4px; }
    dl div { display: grid; grid-template-columns: minmax(100px, max-content) 1fr; gap: 8px; }
    dt { color: #52525b; }
    dd { margin: 0; font-weight: 600; overflow-wrap: anywhere; }
    table { width: 100%; table-layout: fixed; border-collapse: collapse; font-size: 13px; }
    th, td { border: 1px solid #a1a1aa; text-align: left; padding: 6px 8px; overflow-wrap: anywhere; }
    th:first-child { width: 18%; }
    th:nth-child(n+3) { width: 19%; }
    th:nth-child(n+3), td:nth-child(n+3) { text-align: center; font-variant-numeric: tabular-nums; }
    section { margin-top: 18px; }
    .notes-line { min-height: 22px; border-bottom: 1px solid #a1a1aa; }
    @media screen and (max-width: 600px) { body { padding: 10px; } main { padding: 12px; } }
    @media print {
      body, main { margin: 0; padding: 0; background: white; }
      nav { display: none; }
      thead { display: table-header-group; }
      header, tr, section { break-inside: avoid; }
    }
  </style>
</head>
<body>
  <nav aria-label="Opciones de impresión">
    <button type="button" id="print-purchase">Imprimir o guardar PDF</button>
    <button type="button" id="close-purchase">Cerrar</button>
  </nav>
  <main>
    <header>
      <p>${escapeHtml(order.businessName?.trim() || "NR Sistema de Gestión")}</p>
      <h1>Orden de compra</h1>
      <p>Control de mercadería</p>
      <dl>
        <div><dt>Proveedor</dt><dd>${escapeHtml(order.supplierName)}</dd></div>
        <div><dt>Fecha</dt><dd>${date}</dd></div>
        <div><dt>Estado</dt><dd>${escapeHtml(order.status)}</dd></div>
        ${reference ? `<div><dt>Factura o remito</dt><dd>${escapeHtml(reference)}</dd></div>` : ""}
      </dl>
    </header>
    <table aria-label="Mercadería de la orden de compra">
      <thead><tr><th scope="col">Código</th><th scope="col">Producto</th><th scope="col">Cantidad pedida</th><th scope="col">Cantidad recibida</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <section aria-labelledby="notes-heading">
      <h2 id="notes-heading">Observaciones</h2>
      <div class="notes-line"></div><div class="notes-line"></div>
    </section>
  </main>
</body>
</html>`;
}

export function openPurchaseOrderPrint(order: PurchaseOrderPrintData): void {
  const html = buildPurchaseOrderHtml(order);
  const popup = window.open("", "_blank", "width=920,height=820");
  if (!popup)
    throw new Error("Permití las ventanas emergentes para imprimir la orden.");

  popup.opener = null;
  popup.document.open();
  popup.document.write(html);
  popup.document.close();
  popup.document
    .getElementById("print-purchase")
    ?.addEventListener("click", () => popup.print());
  popup.document
    .getElementById("close-purchase")
    ?.addEventListener("click", () => popup.close());
  popup.focus();
}
