import { renderToStaticMarkup } from "react-dom/server";
import { SaleReceiptDocument } from "@/components/sale-receipt-document";
import receiptStyles from "@/components/sale-receipt-document.css?raw";
import type { SaleReceiptResponse } from "./desktop-printer";

export function buildBrowserReceiptHtml(
  receipt: SaleReceiptResponse,
  comboTicketMode: "ComboLine" | "ComboWithComponents",
): string {
  const title = renderToStaticMarkup(
    <title>{`Comprobante ${receipt.sale.number}`}</title>,
  );
  const document = renderToStaticMarkup(
    <SaleReceiptDocument receipt={receipt} comboTicketMode={comboTicketMode} />,
  );

  return `<!doctype html>
<html lang="es-AR">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    ${title}
    <style>${receiptStyles}</style>
  </head>
  <body>${document}</body>
</html>`;
}
