import { randomBytes } from "node:crypto";
import type { SalesOrderSummary } from "./sales-orders.service";

const amount = new Intl.NumberFormat("es-AR", {
  style: "currency",
  currency: "ARS",
});
const date = new Intl.DateTimeFormat("es-AR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Argentina/Buenos_Aires",
});
const escape = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
const money = (cents: number) => amount.format(cents / 100);

export function printSalesOrder(
  order: SalesOrderSummary,
  business: { name: string; address: string; phone: string } | null,
) {
  const nonce = randomBytes(18).toString("base64");
  const number = escape(order.number);
  const shipping = order.shipping;
  const status =
    order.status === "Reserved"
      ? "Reservado"
      : order.status === "Cancelled"
        ? "Anulado"
        : "Entregado";
  const rounding = order.totalAmountCents - order.items.reduce(
    (sum, item) => sum + item.qty * item.unitPriceAmountCents, 0,
  );
  const rows = order.items
    .map(
      (item) =>
        `<tr><td>${escape(item.productName)}</td><td>${item.qty}</td><td>${money(item.unitPriceAmountCents)}</td><td>${money(item.qty * item.unitPriceAmountCents)}</td></tr>`,
    )
    .join("");
  return {
    nonce,
    html: `<!doctype html>
<html lang="es-AR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Orden de pedido PED-${number}</title>
<style>
body{font:15px system-ui,sans-serif;color:#17171b;max-width:820px;margin:30px auto;padding:0 24px}
header{border-bottom:2px solid;padding:12px 0 18px} h1{margin:0 0 8px} p{margin:4px 0}
section{margin-top:20px} table{width:100%;border-collapse:collapse} th,td{padding:10px 0;border-bottom:1px solid #bbb;text-align:right}
th:first-child,td:first-child{text-align:left} dl{max-width:350px;margin:16px 0 0 auto} dl div{display:flex;justify-content:space-between;gap:16px;padding:5px 0} dd{margin:0}
button{padding:8px 14px;font:inherit;cursor:pointer} footer{margin-top:24px}
@media print{body{margin:0 auto}button{display:none}tr{break-inside:avoid}}
</style></head><body>
<button id="print" type="button">Imprimir o guardar como PDF</button>
<header><h1>Orden de pedido PED-${number}</h1>
<p>${escape(business?.name || "NR Sistema de Gestión")}</p>
${business?.address ? `<p>${escape(business.address)}</p>` : ""}
${business?.phone ? `<p>${escape(business.phone)}</p>` : ""}
<p>${escape(date.format(order.createdAt))} · ${status}</p></header>
<section><p><strong>Cliente</strong> ${escape(order.customerName)}</p>
${order.customerPhone ? `<p><strong>Celular</strong> ${escape(order.customerPhone)}</p>` : ""}
${shipping?.address ? `<p><strong>Domicilio</strong> ${escape(shipping.address)}</p>` : ""}
${shipping?.postalCode ? `<p><strong>Código postal</strong> ${escape(shipping.postalCode)}</p>` : ""}
${shipping?.province ? `<p><strong>Provincia</strong> ${escape(shipping.province)}</p>` : ""}
${order.pickupDate ? `<p><strong>Fecha de retiro</strong> ${escape(order.pickupDate.split("-").reverse().join("/"))}</p>` : ""}
${order.notes ? `<p><strong>Observaciones</strong> ${escape(order.notes)}</p>` : ""}
${order.cancelReason ? `<p><strong>Motivo de anulación</strong> ${escape(order.cancelReason)}</p>` : ""}
${order.sale ? `<p><strong>Venta vinculada</strong> ${escape(order.sale.number)}${order.sale.status === "Anulada" ? " · anulada" : ""}</p>` : ""}
</section><section><table><thead><tr><th>Producto</th><th>Cantidad</th><th>Precio unitario</th><th>Importe</th></tr></thead>
<tbody>${rows}</tbody></table>
<dl>${rounding ? `<div><dt>Redondeo</dt><dd>${money(rounding)}</dd></div>` : ""}
<div><dt>Total</dt><dd>${money(order.totalAmountCents)}</dd></div>
<div><dt>Seña recibida · ${escape(order.depositPaymentMethod)}</dt><dd>${money(order.depositAmountCents)}</dd></div>
${order.status === "Reserved" ? `<div><dt><strong>Saldo pendiente</strong></dt><dd><strong>${money(order.balanceAmountCents)}</strong></dd></div>` : ""}
${order.balancePaymentMethod ? `<div><dt>Saldo cobrado · ${escape(order.balancePaymentMethod)}</dt><dd>${money(order.totalAmountCents - order.depositAmountCents)}</dd></div>` : ""}
${order.refundAmountCents ? `<div><dt>Seña devuelta · ${escape(order.refundPaymentMethod ?? "")}</dt><dd>${money(order.refundAmountCents)}</dd></div>` : ""}
</dl></section><footer>Comprobante interno de pedido</footer>
<script nonce="${nonce}">document.getElementById("print").addEventListener("click", () => window.print())</script>
</body></html>`,
  };
}
