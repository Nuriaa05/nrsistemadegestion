import { randomBytes } from "node:crypto";
import QRCode from "qrcode";
import {
  CREDIT_NOTE_C,
  displayFiscalNumber,
  fiscalQr,
  fiscalRoundingAmountCents,
  readSnapshot,
} from "./fiscal-document";
import type { FiscalDocument } from "@prisma/client";

const currency = new Intl.NumberFormat("es-AR", {
  style: "currency",
  currency: "ARS",
});
export const fiscalAmount = (amount: number) => currency.format(amount / 100);
export const fiscalDateLabel = (date: string) =>
  date.split("-").reverse().join("/");

export type PrintableFiscalDocument = FiscalDocument & {
  number: number;
  cae: string;
};

export const fiscalDocumentTitle = (type: number) =>
  type === CREDIT_NOTE_C ? "Nota de crédito C" : "Factura C";

const recipientDocumentLabels: Record<number, string> = {
  80: "CUIT",
  86: "CUIL",
  87: "CDI",
  96: "DNI",
};
export const fiscalRecipientDocumentLabel = (type: number) =>
  recipientDocumentLabels[type] ?? "";
const escape = (value: unknown) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

export async function printFiscalDocument(document: PrintableFiscalDocument) {
  const data = readSnapshot(document.snapshot);
  const rounding = fiscalRoundingAmountCents(data);
  const { issuer, recipient } = data;
  const number = displayFiscalNumber(issuer.pointOfSale, document.number);
  const title = fiscalDocumentTitle(document.type);
  const qr = await QRCode.toDataURL(
    fiscalQr(data, document.type, document.number, document.cae),
    {
      errorCorrectionLevel: "M",
      margin: 4,
      width: 220,
    },
  );
  const nonce = randomBytes(18).toString("base64");
  const html = `<!doctype html>
<html lang="es-AR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(title)} ${escape(number)}</title>
<style>
body{font:15px system-ui;color:#161616;margin:24px auto;padding:0 24px;max-width:820px}
header{border-bottom:2px solid;padding-bottom:16px;display:flex;align-items:start;justify-content:space-between;gap:20px;flex-wrap:wrap}
h1,h2,p{margin:0 0 6px}h1{font-size:1.5rem}h2{font-size:1.1rem}
section,footer{margin-top:20px}table{width:100%;border-collapse:collapse}td,th{padding:9px 5px;border-bottom:1px solid #aaa;text-align:right}td:first-child,th:first-child{text-align:left}
tr{break-inside:avoid}footer{display:flex;align-items:center;gap:16px;break-inside:avoid}footer img{width:136px;height:136px}dl{margin:18px 0 0 auto;max-width:320px}dl div{display:flex;justify-content:space-between;gap:12px;padding:4px}
dd{margin:0}dl div:last-child{font-weight:bold;border-top:1px solid}
button{padding:10px 14px;margin-bottom:20px;cursor:pointer}.proof{border:2px solid;padding:10px;font-weight:bold;margin-bottom:14px}
@media print{body{margin:0;padding:0}button{display:none}@page{margin:14mm}}
</style>
</head>
<body>
<button type="button" id="print">Imprimir o guardar como PDF</button>
<script nonce="${nonce}">document.getElementById("print").addEventListener("click",()=>window.print());</script>
${document.environment === "homologation" ? '<p class="proof">HOMOLOGACIÓN · COMPROBANTE DE PRUEBA</p>' : ""}
<header>
<div>
<h2>${escape(issuer.name)}</h2>
<p>${escape(issuer.address)}</p>
<p>Responsable Monotributo</p>
<p>CUIT ${escape(issuer.cuit)}</p>
<p>Ingresos Brutos ${escape(issuer.grossIncome)}</p>
<p>Inicio de actividades ${escape(fiscalDateLabel(issuer.activityStart))}</p>
</div>
<div>
<h1>${escape(title)}</h1>
<p>Código ${escape(String(document.type).padStart(3, "0"))}</p>
<p>Punto de venta y número ${escape(number)}</p>
<p>Fecha de emisión ${escape(fiscalDateLabel(data.date))}</p>
</div>
</header>
<section aria-label="Datos del receptor">
<h2>${escape(recipient.name)}</h2>
<p>Condición frente al IVA · ${escape(recipient.vatDescription ?? "Consumidor final")}</p>
${recipient.documentType !== 99 ? `<p>${escape(fiscalRecipientDocumentLabel(recipient.documentType))} ${escape(recipient.documentNumber)}</p>` : ""}
${recipient.address ? `<p>${escape(recipient.address)}</p>` : ""}
<p>Condición de venta · ${escape(data.payment)}</p>
${data.associated ? `<p>Factura C asociada ${escape(displayFiscalNumber(data.associated.pointOfSale, data.associated.number))}</p>` : ""}
${document.cancelReason ? `<p>Motivo · ${escape(document.cancelReason)}</p>` : ""}
</section>
<section aria-label="Detalle del comprobante">
<table>
<thead><tr><th>Producto</th><th>Cant.</th><th>Precio unitario</th><th>Importe</th></tr></thead>
<tbody>${data.lines.map((line) => `<tr><td>${escape(line.productName)}</td><td>${escape(line.qty)}</td><td>${fiscalAmount(line.unitPriceAmountCents)}</td><td>${fiscalAmount(line.lineTotalAmountCents)}</td></tr>`).join("")}</tbody>
</table>
<dl>
<div><dt>Subtotal</dt><dd>${fiscalAmount(data.subtotalAmountCents)}</dd></div>
${data.discountAmountCents ? `<div><dt>Descuento</dt><dd>${fiscalAmount(-data.discountAmountCents)}</dd></div>` : ""}
${data.surchargeAmountCents ? `<div><dt>Recargo</dt><dd>${fiscalAmount(data.surchargeAmountCents)}</dd></div>` : ""}
${rounding ? `<div><dt>Redondeo</dt><dd>${fiscalAmount(rounding)}</dd></div>` : ""}
<div><dt>Total en pesos</dt><dd>${fiscalAmount(data.totalAmountCents)}</dd></div>
</dl>
</section>
<footer>
<img src="${qr}" alt="Código QR de ARCA">
<div><p><strong>CAE ${escape(document.cae)}</strong></p><p>Vencimiento del CAE ${escape(fiscalDateLabel(document.caeExpiresAt ?? ""))}</p></div>
</footer>
</body>
</html>`;
  return { html, nonce };
}
