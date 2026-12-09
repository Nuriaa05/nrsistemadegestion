import type {
  CombinedPaymentInput,
  CombinedPaymentMethodInput,
} from "@/lib/collections";
import type { PaymentCardSetting, PaymentMethodSetting } from "@/lib/contracts";
import { parsePesosToAmountCents } from "@/lib/money";
import { isCardPaymentMethod } from "@/lib/payment-methods";

export type CombinedMethodDraft = {
  methodId: string;
  cashReceived: string;
  cardId: string;
  planId: string;
  cardName: string;
  installments: string;
};
export type CombinedPaymentDraft = {
  firstAmount: string;
  methods: [CombinedMethodDraft, CombinedMethodDraft];
};

export function emptyCombinedMethod(methodId = ""): CombinedMethodDraft {
  return {
    methodId,
    cashReceived: "",
    cardId: "",
    planId: "",
    cardName: "",
    installments: "",
  };
}

export function getCombinedCardOptions(
  method: PaymentMethodSetting,
  cards: PaymentCardSetting[],
) {
  const compatible = ({ installmentCount }: { installmentCount: number }) =>
    method.supportsInstallments === true || installmentCount === 1;
  return {
    configured: cards.some((card) => card.plans.some(compatible)),
    options: cards
      .filter((card) => card.enabled)
      .map((card) => ({
        ...card,
        plans: card.plans.filter((plan) => plan.enabled && compatible(plan)),
      }))
      .filter((card) => card.plans.length > 0),
  };
}

export function prepareCombinedPayment(
  draft: CombinedPaymentDraft,
  methods: PaymentMethodSetting[],
  cards: PaymentCardSetting[],
  netAmountCents: number | undefined,
): { input?: CombinedPaymentInput; issue?: string; firstAmountCents?: number } {
  if (netAmountCents === undefined)
    return { issue: "Calculando el importe de la venta..." };
  let firstAmountCents: number;
  try {
    firstAmountCents = parsePesosToAmountCents(draft.firstAmount);
  } catch {
    return { issue: "Ingresá el importe asignado al primer medio." };
  }
  if (firstAmountCents <= 0 || firstAmountCents >= netAmountCents) {
    return { issue: "Asigná un importe mayor a cero a cada medio." };
  }
  const inputs: CombinedPaymentMethodInput[] = [];
  for (const entry of draft.methods) {
    const method = methods.find(({ id }) => id === entry.methodId);
    if (
      !method ||
      inputs.some(({ paymentMethodId }) => paymentMethodId === method.id)
    ) {
      return { firstAmountCents, issue: "Elegí dos medios de pago distintos." };
    }
    const input: CombinedPaymentMethodInput = { paymentMethodId: method.id };
    if (method.cashHandling && entry.cashReceived.trim()) {
      try {
        input.cashReceivedAmountCents = parsePesosToAmountCents(
          entry.cashReceived,
        );
        if (input.cashReceivedAmountCents > 2_147_483_647) throw new Error();
      } catch {
        return {
          firstAmountCents,
          issue: "Ingresá un importe válido de efectivo recibido.",
        };
      }
    }
    if (isCardPaymentMethod(method)) {
      const { configured, options } = getCombinedCardOptions(method, cards);
      if (configured) {
        const plan = options
          .find((card) => card.id === entry.cardId)
          ?.plans.find((plan) => plan.id === entry.planId);
        if (!plan)
          return {
            firstAmountCents,
            issue: `Elegí la tarjeta y el plan de ${method.name}.`,
          };
        input.cardPaymentPlanId = plan.id;
      } else {
        const installmentCount = method.supportsInstallments
          ? Number(entry.installments)
          : 1;
        if (
          !entry.cardName.trim() ||
          !Number.isInteger(installmentCount) ||
          installmentCount < 1 ||
          installmentCount > 120
        ) {
          return {
            firstAmountCents,
            issue: `Completá la tarjeta y las cuotas de ${method.name}.`,
          };
        }
        input.cardPayment = {
          cardName: entry.cardName.trim(),
          installmentCount,
        };
      }
    }
    inputs.push(input);
  }
  return { firstAmountCents, input: { firstAmountCents, methods: inputs } };
}
