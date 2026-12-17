import { apiClient, getApiBaseUrl } from "@/lib/api-client";
import { demoPrintUrl } from "@/lib/demo/demo-api";
import type { Sale } from "@/lib/contracts";

export type FiscalEnvironment = "homologation" | "production";
export type FiscalIssuer = {
  cuit: string;
  name: string;
  address: string;
  grossIncome: string;
  activityStart: string;
  pointOfSale: number;
};
type IssuerProfile = {
  enabled: boolean;
  issuer: FiscalIssuer;
  hasCredentials: boolean;
};
export type BillingSettings = {
  environment: FiscalEnvironment;
  enabled: boolean;
  automatic: boolean;
  issueDate: string;
  recipientIdentificationLimitCents: number;
  profiles: Record<FiscalEnvironment, IssuerProfile | null>;
};
type SaveSettings = {
  environment: FiscalEnvironment;
  enabled: boolean;
  issuer: FiscalIssuer;
  certificate?: string;
  privateKey?: string;
  confirmProduction?: boolean;
};
export type FiscalRecipient = {
  vatCondition: number;
  documentType: number;
  documentNumber: string;
  name?: string;
  address?: string;
};
export type AutomaticBillingResult = {
  environment?: FiscalEnvironment;
  status: "authorized" | "pending" | "rejected" | "failed" | "skipped";
  number?: string | null;
  message?: string | null;
};

export const unidentifiedConsumer: FiscalRecipient = {
  vatCondition: 5,
  documentType: 99,
  documentNumber: "0",
};

export function invoiceForEnvironment(
  documents:
    | { type: number; status: string; environment: string }[]
    | undefined,
  environment: FiscalEnvironment | undefined,
) {
  return documents?.find(
    (document) => document.type === 11 && document.environment === environment,
  );
}
export type FiscalDocument = {
  id: string;
  status: "pending" | "rejected" | "authorized";
  environment: FiscalEnvironment;
  type: 11 | 13;
  number: string | null;
  cae: string | null;
  caeExpiresAt: string | null;
  message: string | null;
  snapshot: { recipient: FiscalRecipient };
  cancellationPending?: boolean;
};
export type SaleBillingStatus = {
  environment: FiscalEnvironment;
  enabled: boolean;
  issuer: FiscalIssuer | null;
  date: string;
  customerName: string | null;
  saleStatus: string;
  totalAmountCents: number;
  requiresRecipientId: boolean;
  subtotalAmountCents: number;
  discountAmountCents: number;
  surchargeAmountCents: number;
  lines: { productName: string; qty: number; lineTotalAmountCents: number }[];
  documents: FiscalDocument[];
};

export const fiscalEnvironmentLabel = {
  homologation: "Homologación",
  production: "Producción",
};

export const fiscalStatusLabel = {
  pending: "Pendiente de verificación",
  rejected: "Rechazada por ARCA",
  authorized: "Autorizada",
};

export const billing = {
  settings: () => apiClient.get<BillingSettings>("/billing/settings"),
  save: (settings: SaveSettings) =>
    apiClient.patch<BillingSettings>("/billing/settings", settings),
  setAutomatic: (environment: FiscalEnvironment, automatic: boolean) =>
    apiClient.patch<BillingSettings>("/billing/automatic", {
      environment,
      automatic,
    }),
  testConnection: () =>
    apiClient.post<{ ok: true; pointOfSale: number }>(
      "/billing/test-connection",
      {},
    ),
  sale: (id: string) =>
    apiClient.get<SaleBillingStatus>(
      `/billing/sales/${encodeURIComponent(id)}`,
    ),
  conditions: () =>
    apiClient.get<{ id: number; name: string }[]>(
      "/billing/recipient-conditions",
    ),
  lookupRecipient: (environment: FiscalEnvironment, cuit: string) =>
    apiClient.post<{
      cuit: string;
      name: string;
      address: string | null;
      vatCondition: number | null;
    }>("/billing/recipient-lookup", { environment, cuit }),
  issue: (
    id: string,
    operationId: string,
    environment: FiscalEnvironment,
    issueDate: string,
    recipient: FiscalRecipient,
  ) =>
    apiClient.post<FiscalDocument>(
      `/billing/sales/${encodeURIComponent(id)}/invoice`,
      { operationId, environment, issueDate, recipient },
    ),
  credit: (
    id: string,
    operationId: string,
    environment: FiscalEnvironment,
    issueDate: string,
    reason: string,
  ) =>
    apiClient.post<FiscalDocument>(
      `/billing/sales/${encodeURIComponent(id)}/credit-note`,
      { operationId, environment, issueDate, reason },
    ),
  reconcile: (id: string) =>
    apiClient.post<FiscalDocument>(
      `/billing/documents/${encodeURIComponent(id)}/reconcile`,
      {},
    ),
  shareInvoice: (id: string) =>
    apiClient.post<{ url: string; expiresAt: string }>(
      `/billing/documents/${encodeURIComponent(id)}/share`,
      {},
    ),
  pdfUrl: (id: string) =>
    `${getApiBaseUrl()}/billing/documents/${encodeURIComponent(id)}/pdf`,
  printUrl: (id: string) =>
    import.meta.env.MODE === "demo"
      ? demoPrintUrl("fiscal", id)
      : `${getApiBaseUrl()}/billing/documents/${encodeURIComponent(id)}/print`,
};

type InvoiceReview = Pick<BillingSettings, "environment" | "issueDate">;
export type BatchInvoiceResult = {
  saleId: string;
  status: FiscalDocument["status"] | "failed" | "not-issued";
  number?: string | null;
  message?: string | null;
};

export async function issueSelectedInvoices(
  sales: ReadonlyArray<Pick<Sale, "id" | "customerName">>,
  review: InvoiceReview,
): Promise<BatchInvoiceResult[]> {
  const results: BatchInvoiceResult[] = [];
  let interrupted = false;
  for (const { id: saleId, customerName } of sales) {
    if (interrupted) {
      results.push({ saleId, status: "not-issued" });
      continue;
    }
    try {
      const issued = await billing.issue(
        saleId,
        crypto.randomUUID(),
        review.environment,
        review.issueDate,
        {
          ...unidentifiedConsumer,
          name: customerName?.trim() || undefined,
        },
      );
      results.push({
        saleId,
        status: issued.status,
        number: issued.number,
        message: issued.message,
      });
      interrupted = issued.status === "pending";
    } catch (error) {
      results.push({
        saleId,
        status: "failed",
        message:
          error instanceof Error
            ? error.message
            : "No se pudo completar la emisión.",
      });
      interrupted = true;
    }
  }
  return results;
}
