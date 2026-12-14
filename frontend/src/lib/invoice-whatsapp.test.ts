import { describe, expect, it } from "vitest";
import {
  invoiceWhatsAppMessage,
  invoiceWhatsAppUrl,
  shareableInvoice,
} from "./invoice-whatsapp";

const link = "https://nr.example.test/api/billing/shared-invoice#factura.firma";

describe("envío de facturas por WhatsApp", () => {
  it("prepara el chat con el comprobante y el celular del cliente", () => {
    const url = new URL(
      invoiceWhatsAppUrl("0362 15-412-3456", "00005-00000001", link)!,
    );
    expect(url.origin).toBe("https://wa.me");
    expect(url.pathname).toBe("/5493624123456");
    expect(url.searchParams.get("text")).toContain("Factura C 00005-00000001");
    const message = invoiceWhatsAppMessage("00005-00000001", link);
    expect(url.searchParams.get("text")).toEqual(message);
    expect(message.split("\n")).toContain(link);
  });

  it("pide un celular completo antes de habilitar el chat", () => {
    expect(invoiceWhatsAppUrl("", "00005-00000001", link)).toBeNull();
    expect(invoiceWhatsAppUrl("4123456", "00005-00000001", link)).toBeNull();
  });

  it("solo habilita compartir la factura autorizada de una venta vigente en producción", () => {
    const invoice = {
      type: 11,
      environment: "production",
      status: "authorized",
    };
    expect(shareableInvoice([invoice], "Confirmada")).toBe(invoice);
    expect(shareableInvoice([invoice], "Anulada")).toBeUndefined();
    expect(
      shareableInvoice(
        [{ ...invoice, environment: "homologation" }],
        "Confirmada",
      ),
    ).toBeUndefined();
    expect(
      shareableInvoice([{ ...invoice, status: "pending" }], "Confirmada"),
    ).toBeUndefined();
    expect(
      shareableInvoice([invoice, { ...invoice, type: 13 }], "Confirmada"),
    ).toBeUndefined();
  });
});
