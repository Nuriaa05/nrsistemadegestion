import { describe, expect, it } from "vitest";
import {
  emptyCombinedMethod,
  prepareCombinedPayment,
  type CombinedPaymentDraft,
} from "./combined-sale-payment";

const methods = [
  {
    id: "cash",
    name: "Efectivo",
    enabled: true,
    cashHandling: true,
    surchargeBasisPoints: 0,
  },
  {
    id: "transfer",
    name: "Transferencia",
    enabled: true,
    cashHandling: false,
    surchargeBasisPoints: 0,
  },
];

const draft: CombinedPaymentDraft = {
  firstAmount: "5000",
  methods: [emptyCombinedMethod("cash"), emptyCombinedMethod("transfer")],
};

describe("prepareCombinedPayment", () => {
  it.each(["10.000", "9.499,99"])(
    "explains the limit when the first amount is %s",
    (firstAmount) => {
      expect(
        prepareCombinedPayment({ ...draft, firstAmount }, methods, [], 949_999),
      ).toEqual({
        issue:
          "Ingresá un importe menor a $9.499,99 para dejar saldo al segundo medio.",
      });
    },
  );

  it("splits the payment without requiring an amount of cash received", () => {
    expect(prepareCombinedPayment(draft, methods, [], 949_999)).toEqual({
      firstAmountCents: 500_000,
      input: {
        firstAmountCents: 500_000,
        methods: [{ paymentMethodId: "cash" }, { paymentMethodId: "transfer" }],
      },
    });
  });

  it("keeps the cash received separate from the split amount", () => {
    const withChange: CombinedPaymentDraft = {
      ...draft,
      methods: [
        { ...draft.methods[0], cashReceived: "10.000" },
        draft.methods[1],
      ],
    };
    const { input } = prepareCombinedPayment(withChange, methods, [], 949_999);

    expect(input?.firstAmountCents).toBe(500_000);
    expect(input?.methods[0]).toEqual({
      paymentMethodId: "cash",
      cashReceivedAmountCents: 1_000_000,
    });
  });
});
