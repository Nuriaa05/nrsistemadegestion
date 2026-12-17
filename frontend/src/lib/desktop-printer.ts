import { apiClient, getApiBaseUrl } from "@/lib/api-client";
import type { SaleFinance, PaymentTerms } from "@/lib/collections";
import type { SaleCutModel } from "@/lib/contracts";
import type { ShippingDetails } from "@/lib/customer-details";
import type { PricingSnapshot } from "@/lib/price-lists";

export type PrinterMode = "system-dialog" | "silent";
export type PrintSource = "new-sale" | "history";

export type PrinterSettings = {
  mode: PrinterMode;
  deviceName: string | null;
  paperWidthMm: 58;
};

export type PrinterSummary = {
  name: string;
  displayName?: string;
  recommended?: boolean;
};

export type PrinterBridge = {
  printSaleReceipt: (request: {
    saleId: string;
    source: PrintSource;
  }) => Promise<{ ok: true }>;
  saveSaleReceiptPdf?: (request: {
    saleId: string;
    source: PrintSource;
  }) => Promise<SaveReceiptPdfResult>;
};

export type SaveReceiptPdfResult =
  | {
      ok: true;
      filePath: string;
    }
  | {
      ok: false;
      canceled: true;
    };

type SaleReceiptItem = {
  itemType?: "Product" | "Combo";
  productName?: string;
  name: string;
  qty: number;
  unitPriceAmountCents: number;
  lineTotalAmountCents: number;
  cutModels?: SaleCutModel[];
  components?: Array<{
    productName?: string;
    name?: string;
    qty: number;
  }>;
};

export type SaleReceiptResponse = {
  wholesaleEnabled?: boolean;
  business: {
    name: string;
    address: string;
    cuit: string;
    phone: string;
  };
  receipt: {
    header: string;
    footer: string;
  };
  sale: {
    id: string;
    number: string;
    date: string;
    deliveryStatus: string;
    status?: "Confirmada" | "Anulada";
    payment: string;
    customerName?: string | null;
    customerPhone?: string | null;
    pricingSnapshot?: PricingSnapshot | null;
    paymentTerms?: PaymentTerms | null;
    finance?: SaleFinance;
    couponCode: string | null;
    surchargeBasisPoints: number;
  };
  shipping?: ShippingDetails | null;
  items: SaleReceiptItem[];
  totals: {
    subtotalAmountCents: number;
    discountAmountCents: number;
    netAmountCents: number;
    surchargeAmountCents: number;
    totalAmountCents: number;
    cashReceivedAmountCents: number | null;
    changeAmountCents: number | null;
  };
  legend: string;
};

type ApiSettingsResponse = {
  comboTicketMode?: "ComboLine" | "ComboWithComponents";
};

export const SYSTEM_DIALOG_SELECTION = "system-dialog";

export function getPrinterSelectionValue(
  settings: PrinterSettings | undefined,
  _printers: PrinterSummary[],
): string {
  if (!settings) {
    return SYSTEM_DIALOG_SELECTION;
  }

  return settings.deviceName?.trim() || SYSTEM_DIALOG_SELECTION;
}

export function toPrinterSettingsPayload(selection: string): PrinterSettings {
  if (selection === SYSTEM_DIALOG_SELECTION || !selection.trim()) {
    return {
      mode: "system-dialog",
      deviceName: null,
      paperWidthMm: 58,
    };
  }

  return {
    mode: "system-dialog",
    deviceName: selection.trim(),
    paperWidthMm: 58,
  };
}

export async function printReceiptBySaleId({
  saleId,
  source,
  printerBridge,
}: {
  saleId: string;
  source: PrintSource;
  printerBridge?: PrinterBridge;
}): Promise<void> {
  if (!saleId.trim()) {
    throw new Error("No hay comprobante para imprimir.");
  }

  if (printerBridge) {
    await printerBridge.printSaleReceipt({ saleId: saleId.trim(), source });
    return;
  }

  await printReceiptInBrowser(saleId.trim());
}

export async function saveReceiptPdfBySaleId({
  saleId,
  source,
  printerBridge,
}: {
  saleId: string;
  source: PrintSource;
  printerBridge?: PrinterBridge;
}): Promise<SaveReceiptPdfResult> {
  if (!saleId.trim()) {
    throw new Error("No hay comprobante para guardar.");
  }

  if (!printerBridge?.saveSaleReceiptPdf) {
    throw new Error("Guardar PDF está disponible en la aplicación desktop.");
  }

  return printerBridge.saveSaleReceiptPdf({ saleId: saleId.trim(), source });
}

async function printReceiptInBrowser(saleId: string): Promise<void> {
  const printWindow = window.open("", "_blank", "width=880,height=720");

  if (!printWindow) {
    throw new Error("No se pudo abrir la vista de impresión del comprobante.");
  }

  try {
    const [receipt, settings, { buildBrowserReceiptHtml }] = await Promise.all([
      fetchSaleReceipt(saleId),
      fetchJson<ApiSettingsResponse>(`${getApiBaseUrl()}/settings`).catch(
        (): ApiSettingsResponse => ({}),
      ),
      import("./sale-receipt-print"),
    ]);
    printWindow.document.write(
      buildBrowserReceiptHtml(receipt, settings.comboTicketMode ?? "ComboLine"),
    );
    printWindow.document.close();
    printWindow.focus();
    printWindow.print();
  } finally {
    printWindow.close();
  }
}

export function fetchSaleReceipt(id: string): Promise<SaleReceiptResponse> {
  return fetchJson(
    `${getApiBaseUrl()}/sales/${encodeURIComponent(id)}/receipt`,
  );
}

async function fetchJson<T>(url: string): Promise<T> {
  if (import.meta.env.MODE === "demo") {
    return apiClient.get<T>(url.slice(getApiBaseUrl().length));
  }
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} al consultar ${url}`);
  }

  return response.json() as Promise<T>;
}
