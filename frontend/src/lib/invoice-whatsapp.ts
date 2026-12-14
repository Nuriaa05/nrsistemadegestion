import { whatsAppChatUrl } from "./whatsapp";

type FiscalStatus = { environment: string; status: string; type: number };

export function shareableInvoice<T extends FiscalStatus>(
  documents: readonly T[] | undefined,
  saleStatus: string | undefined,
): T | undefined {
  if (saleStatus !== "Confirmada") return undefined;
  const production = documents?.filter(
    (document) => document.environment === "production",
  );
  if (
    production?.some(
      (document) => document.type === 13 && document.status !== "rejected",
    )
  )
    return undefined;
  return production?.find(
    (document) => document.type === 11 && document.status === "authorized",
  );
}

export function invoiceWhatsAppUrl(
  customerPhone: string,
  number: string,
  invoiceLink: string,
): string | null {
  return whatsAppChatUrl(
    customerPhone,
    invoiceWhatsAppMessage(number, invoiceLink),
  );
}

export function invoiceWhatsAppMessage(number: string, invoiceLink: string) {
  return `Hola, te enviamos la Factura C ${number}. Podés descargarla acá:\n${invoiceLink}\n¡Gracias por tu compra!`;
}
