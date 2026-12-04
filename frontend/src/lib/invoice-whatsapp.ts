import { whatsAppChatUrl } from "./whatsapp";

type FiscalStatus = { environment: string; status: string; type: number };

export function shareableInvoice<T extends FiscalStatus>(
  documents: readonly T[] | undefined,
  saleStatus: string | undefined,
): T | undefined {
  if (saleStatus !== "Confirmada") return undefined;
  const authorized = documents?.filter(
    (document) =>
      document.environment === "production" && document.status === "authorized",
  );
  if (authorized?.some((document) => document.type === 13)) return undefined;
  return authorized?.find((document) => document.type === 11);
}

export function invoiceWhatsAppUrl(
  customerPhone: string,
  number: string,
): string | null {
  return whatsAppChatUrl(
    customerPhone,
    `Hola, te enviamos la Factura C ${number}. ¡Gracias por tu compra!`,
  );
}
