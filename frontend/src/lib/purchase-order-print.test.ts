import { describe, expect, it } from "vitest";
import { buildPurchaseOrderHtml } from "./purchase-order-print";

describe("buildPurchaseOrderHtml", () => {
  const order = {
    supplierName: "Distribuidora A & B",
    date: "2026-12-09",
    documentNumber: "0001-00002034",
    status: "Registrada" as const,
    items: [
      { name: "FUNDA IPHONE 13", code: "00031", qty: 2 },
      { name: "CABLE DATOS MICROUSB", code: "00002", qty: 4 },
    ],
  };

  it("prints the supplier and quantities in a merchandise checklist", () => {
    const html = buildPurchaseOrderHtml(order);
    expect(html).toContain("Orden de compra");
    expect(html).toContain("Distribuidora A &amp; B");
    expect(html).toContain("09/12/2026");
    expect(html).toContain("0001-00002034");
    expect(html).toContain("Registrada");
    expect(html).toContain("Cantidad pedida");
    expect(html).toContain("Cantidad recibida");
    expect(html).toContain(
      "<td>00002</td><td>Cable Datos MicroUSB</td><td>4</td>",
    );
    expect(html.indexOf("Cable Datos MicroUSB")).toBeLessThan(
      html.indexOf("Funda iPhone 13"),
    );
  });

  it("escapes text from the draft and omits the empty supplier reference", () => {
    const html = buildPurchaseOrderHtml({
      ...order,
      documentNumber: " ",
      status: "Borrador",
      items: [{ name: 'Cargador <45W> "PRO"', code: "A&B", qty: 1 }],
    });
    expect(html).toContain("Borrador");
    expect(html).not.toContain("Factura o remito");
    expect(html).toContain("Cargador &lt;45W&gt; &quot;PRO&quot;");
    expect(html).toContain("A&amp;B");
  });
});
