import type {
  PaymentTerms,
  DirectPlanInput,
  CardPlanInput,
} from "@/lib/collections";
import type { DeliveryStatus } from "@/lib/contracts";
import { parsePesosToAmountCents } from "@/lib/money";

export type SaleQuoteKeyLine = {
  itemType: "Product" | "Combo";
  itemId: string;
  qty: number;
  manualBasePriceAmountCents?: number;
};

export function parseOptionalCashInput(input: string): number | undefined {
  return input.trim() ? parsePesosToAmountCents(input) : undefined;
}

export function buildSaleQuoteKey(input: {
  customerId?: string;
  paymentTerms?: PaymentTerms;
  directPlan?: DirectPlanInput;
  cardPlan?: CardPlanInput;
  lines: SaleQuoteKeyLine[];
  paymentMethodId: string;
  couponCode: string;
  cashReceivedInput: string;
  deliveryStatus: DeliveryStatus;
  allowNegativeStock: boolean;
}) {
  const lines = input.lines
    .map(
      (line) =>
        [
          line.itemType,
          line.itemId,
          line.qty,
          line.manualBasePriceAmountCents ?? null,
        ] as const,
    )
    .sort((first, second) =>
      `${first[0]}:${first[1]}`.localeCompare(`${second[0]}:${second[1]}`),
    );
  const couponCode = input.couponCode.trim().toUpperCase() || null;
  const cashReceived = normalizeCashForKey(input.cashReceivedInput);

  return [
    "sale-quote",
    ...lines,
    input.paymentMethodId.trim(),
    couponCode,
    cashReceived,
    input.deliveryStatus,
    input.allowNegativeStock,
    input.customerId ?? null,
    input.paymentTerms ?? "Immediate",
    input.directPlan ?? null,
    input.cardPlan ?? null,
  ] as const;
}

function normalizeCashForKey(input: string): number | string | null {
  if (!input.trim()) {
    return null;
  }

  try {
    return parsePesosToAmountCents(input);
  } catch {
    return input.trim();
  }
}

export function resolveSaleOperationId(
  previousFingerprint: string,
  fingerprint: string,
  operationId: string,
  createId: () => string = () => crypto.randomUUID(),
): string {
  return previousFingerprint && previousFingerprint !== fingerprint
    ? createId()
    : operationId;
}
