import { describe, expect, it } from "vitest";
import { isOrderOverdue, orderWhatsAppUrl } from "./sales-order-follow-up";

const order = {
  status: "Reserved" as const,
  pickupDate: "2026-12-02",
  customerPhone: "3624123456",
  customerName: "María",
  number: "000123",
  balanceAmountCents: 125050,
};

describe("seguimiento de pedidos", () => {
  it("marca la demora al día siguiente en Argentina, solo mientras siga reservado", () => {
    expect(isOrderOverdue(order, "2026-12-02")).toBe(false);
    expect(isOrderOverdue(order, "2026-12-03")).toBe(true);
    expect(isOrderOverdue({ ...order, pickupDate: null }, "2026-12-03")).toBe(
      false,
    );
    expect(
      isOrderOverdue({ ...order, status: "Cancelled" }, "2026-12-03"),
    ).toBe(false);
  });

  it.each(["3624123456", "0362 15-412-3456", "+54 9 362 412-3456"])(
    "prepara el aviso con el número %s y el saldo del pedido",
    (customerPhone) => {
      const url = new URL(orderWhatsAppUrl({ ...order, customerPhone })!);
      expect(url.origin).toBe("https://wa.me");
      expect(url.pathname).toBe("/5493624123456");
      expect(url.searchParams.get("text")).toBe(
        "Hola, María. Te escribimos por tu pedido PED-000123.\n" +
          "Fecha de retiro acordada: 02/12/2026.\n" +
          "Saldo pendiente: $1.250,50.",
      );
    },
  );

  it("evita abrir un número incompleto o un pedido cerrado", () => {
    expect(orderWhatsAppUrl({ ...order, customerPhone: "4123456" })).toBeNull();
    expect(orderWhatsAppUrl({ ...order, status: "Completed" })).toBeNull();
  });
});
