import { describe, expect, it } from "vitest";

import type { PaymentMethodSetting, Sale } from "@/lib/contracts";
import {
  getAvailablePaymentMethods,
  getCheckoutPaymentKind,
  getSinglePaymentCardPlan,
  formatPaymentPlanOption,
  getPaymentFilterOptions,
  resolveSelectedPaymentMethodId,
} from "./payment-methods";

const method = (
  id: string,
  name: string,
  enabled = true,
): PaymentMethodSetting => ({
  id,
  name,
  enabled,
  surchargeBasisPoints: 0,
  cashHandling: false,
});

const sale = (payment: string): Sale => ({
  id: `sale-${payment}`,
  number: "000001",
  date: "2026-06-28T12:00:00.000Z",
  items: [],
  total: 100,
  payment,
  delivery: "Entregado",
  status: "Confirmada",
});

describe("payment method helpers", () => {
  it("groups enabled methods by what the cashier selects, including legacy labels", () => {
    expect(getCheckoutPaymentKind(method("a", "Efectivo"))).toBe("cash");
    expect(getCheckoutPaymentKind(method("b", "Transferencia bancaria"))).toBe(
      "transfer",
    );
    expect(getCheckoutPaymentKind(method("c", "Mercado Pago QR"))).toBe("qr");
    expect(getCheckoutPaymentKind(method("d", "Tarjeta Debito"))).toBe("debit");
    expect(getCheckoutPaymentKind(method("e", "Tarjeta Credito un pago"))).toBe(
      "credit",
    );
    expect(
      getCheckoutPaymentKind({
        ...method("f", "Tarjeta en cuotas"),
        supportsInstallments: true,
      }),
    ).toBe("installments");
    expect(getCheckoutPaymentKind(method("g", "Otro medio"))).toBe("other");
  });

  it("finds an enabled one-payment plan by card name and labels installment surcharges", () => {
    const single = {
      id: "one",
      installmentCount: 1,
      surchargeBasisPoints: 0,
      commissionBasisPoints: 150,
      enabled: true,
    };
    const plan = {
      ...single,
      id: "three",
      installmentCount: 3,
      surchargeBasisPoints: 250,
    };
    const cards = [
      { id: "tuya", name: "Tuya", enabled: true, plans: [plan, single] },
    ];
    expect(getSinglePaymentCardPlan(cards, "  TUYA ")).toEqual(single);
    expect(getSinglePaymentCardPlan(cards, "")).toBeUndefined();
    expect(formatPaymentPlanOption(plan)).toBe("3 cuotas · +2,5%");
  });

  it("uses enabled configured payment methods for new sales", () => {
    const methods = [
      method("pm1", "Efectivo"),
      method("pm2", "Mercado Pago"),
      method("pm3", "Tarjeta", false),
    ];

    expect(
      getAvailablePaymentMethods(methods).map((item) => item.name),
    ).toEqual(["Efectivo", "Mercado Pago"]);
  });

  it("keeps the selected method only while it is enabled", () => {
    const methods = [method("pm1", "Efectivo"), method("pm2", "Mercado Pago")];

    expect(resolveSelectedPaymentMethodId("pm2", methods)).toBe("pm2");
    expect(resolveSelectedPaymentMethodId("pm3", methods)).toBe("pm1");
  });

  it("builds sale filters from configured methods and historical sales", () => {
    const methods = [method("pm2", "Mercado Pago")];
    const sales = [sale("Efectivo"), sale("Mercado Pago")];

    expect(getPaymentFilterOptions(methods, sales)).toEqual([
      "Mercado Pago",
      "Efectivo",
    ]);
  });
});
