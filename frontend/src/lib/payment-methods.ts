import type {
  PaymentCardPlanSetting,
  PaymentCardSetting,
  PaymentMethodSetting,
  Sale,
} from "@/lib/contracts";
import type { CardPayment } from "@/lib/collections";
import { basisPointsToPercentInput } from "@/lib/payment-pricing";

export function isCardPaymentMethod(method: PaymentMethodSetting) {
  return (
    !method.cashHandling &&
    (method.supportsInstallments === true ||
      /tarjeta|cr[eé]dito|d[eé]bito/i.test(method.name))
  );
}

export type CheckoutPaymentKind =
  | "cash"
  | "transfer"
  | "qr"
  | "debit"
  | "credit"
  | "installments"
  | "other";

export function getCheckoutPaymentKind(
  method: PaymentMethodSetting,
): CheckoutPaymentKind {
  const name = method.name
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
  if (method.cashHandling || /\befectivo\b/.test(name)) return "cash";
  if (isCardPaymentMethod(method)) {
    if (method.supportsInstallments) return "installments";
    return /\bdebito\b/.test(name) ? "debit" : "credit";
  }
  if (/\btransfer(?:encia)?\b/.test(name)) return "transfer";
  if (/\bqr\b/.test(name)) return "qr";
  return "other";
}

export function checkoutPaymentMethodLabel(
  method: PaymentMethodSetting,
): string {
  return method.name
    .replace(/\bcr[eé]dito\b/gi, "crédito")
    .replace(/\bd[eé]bito\b/gi, "débito");
}

export function getSinglePaymentCardPlan(
  cards: PaymentCardSetting[],
  cardName: string,
) {
  const name = cardName.trim().toLocaleLowerCase("es-AR");
  if (!name) return undefined;
  return cards
    .find(
      (card) =>
        card.enabled && card.name.trim().toLocaleLowerCase("es-AR") === name,
    )
    ?.plans.find((plan) => plan.enabled && plan.installmentCount === 1);
}

export function formatPaymentPlanOption({
  installmentCount,
  surchargeBasisPoints,
}: PaymentCardPlanSetting) {
  const surcharge =
    surchargeBasisPoints > 0
      ? `+${basisPointsToPercentInput(surchargeBasisPoints)}%`
      : "Sin recargo";
  return `${installmentCount} ${installmentCount === 1 ? "cuota" : "cuotas"} · ${surcharge}`;
}

export function formatCardPayment({
  cardName,
  installmentCount,
}: CardPayment): string {
  return `${cardName} · ${installmentCount} ${installmentCount === 1 ? "cuota" : "cuotas"}`;
}

export function getAvailablePaymentMethods(
  methods: PaymentMethodSetting[],
): PaymentMethodSetting[] {
  return methods.filter((method) => method.enabled);
}

export function resolveSelectedPaymentMethodId(
  currentId: string,
  methods: PaymentMethodSetting[],
): string {
  const available = getAvailablePaymentMethods(methods);

  if (available.some((method) => method.id === currentId)) {
    return currentId;
  }

  return available[0]?.id ?? "";
}

export function getPaymentFilterOptions(
  methods: PaymentMethodSetting[],
  sales: Sale[],
): string[] {
  const seen = new Set<string>();
  const options: string[] = [];

  for (const method of methods) {
    const name = method.name.trim();
    if (name && !seen.has(name)) {
      seen.add(name);
      options.push(name);
    }
  }

  for (const sale of sales) {
    const name = sale.payment.trim();
    if (name && !seen.has(name)) {
      seen.add(name);
      options.push(name);
    }
  }

  return options;
}
