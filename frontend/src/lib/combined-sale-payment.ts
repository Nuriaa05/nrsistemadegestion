import type {
  CombinedPaymentInput,
  CombinedPaymentMethodInput,
} from "@/lib/collections";
import type { PaymentCardSetting, PaymentMethodSetting } from "@/lib/contracts";
import { formatAmountCentsAsARS, parsePesosToAmountCents } from "@/lib/money";
import {
  checkoutPaymentMethodLabel,
  getSinglePaymentCardPlan,
  isCardPaymentMethod,
} from "@/lib/payment-methods";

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

export function getInstallmentCardOptions(cards: PaymentCardSetting[]) {
  const compatible = ({ installmentCount }: { installmentCount: number }) =>
    installmentCount > 1;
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
  if (netAmountCents < 2)
    return {
      issue: "El importe de la venta es demasiado bajo para dividirlo.",
    };
  let firstAmountCents: number;
  try {
    firstAmountCents = parsePesosToAmountCents(draft.firstAmount);
  } catch {
    return { issue: "Ingresá el importe asignado al primer medio." };
  }
  if (firstAmountCents <= 0) {
    return { issue: "Ingresá un importe mayor a cero para el primer medio." };
  }
  if (firstAmountCents >= netAmountCents) {
    return {
      issue: `Ingresá un importe menor a ${formatAmountCentsAsARS(netAmountCents)} para dejar saldo al segundo medio.`,
    };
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
    if (method.supportsInstallments && isCardPaymentMethod(method)) {
      const { configured, options } = getInstallmentCardOptions(cards);
      if (configured) {
        const plan = options
          .find((card) => card.id === entry.cardId)
          ?.plans.find((plan) => plan.id === entry.planId);
        if (!plan)
          return {
            firstAmountCents,
            issue: `Elegí la tarjeta y el plan de ${checkoutPaymentMethodLabel(method)}.`,
          };
        input.cardPaymentPlanId = plan.id;
      } else {
        const installmentCount = Number(entry.installments);
        if (
          !entry.cardName.trim() ||
          !Number.isInteger(installmentCount) ||
          installmentCount < 2 ||
          installmentCount > 120
        ) {
          return {
            firstAmountCents,
            issue: `Completá la tarjeta y las cuotas de ${checkoutPaymentMethodLabel(method)}.`,
          };
        }
        input.cardPayment = {
          cardName: entry.cardName.trim(),
          installmentCount,
        };
      }
    } else if (isCardPaymentMethod(method) && entry.cardName.trim()) {
      const plan = getSinglePaymentCardPlan(cards, entry.cardName);
      if (plan) input.cardPaymentPlanId = plan.id;
      else
        input.cardPayment = {
          cardName: entry.cardName.trim(),
          installmentCount: 1,
        };
    }
    inputs.push(input);
  }
  return { firstAmountCents, input: { firstAmountCents, methods: inputs } };
}
