import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import {
  createEmptySaleDraft,
  SaleDraftContext,
} from "@/components/sale-draft-context";
import { NuevaVenta } from "@/routes/-pages/nueva-venta";

vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: ReactNode }) => children,
}));

it("offers the customer search dialog and keeps payment controls in the closed dialog", () => {
  const client = new QueryClient();
  client.setQueryData(["products", "active"], []);
  client.setQueryData(["combos", "active"], []);
  client.setQueryData(["stock", "products"], []);
  client.setQueryData(["settings"], {
    business: { name: "NR", address: "", cuit: "", phone: "" },
    receipt: { header: "", footer: "" },
    paymentMethods: [
      { id: "cash", name: "Efectivo", enabled: true, cashHandling: true },
      { id: "bank", name: "Transferencia", enabled: true, cashHandling: false },
      { id: "card", name: "Tarjeta", enabled: true, cashHandling: false },
    ],
  });
  const draft = {
    ...createEmptySaleDraft(),
    paymentTerms: "DirectInstallments" as const,
    paymentMethodId: "cash",
  };
  const html = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <SaleDraftContext.Provider value={{ draft, setDraft: vi.fn() }}>
        <NuevaVenta />
      </SaleDraftContext.Provider>
    </QueryClientProvider>,
  );
  expect(html).toMatch(/<input[^>]*aria-label="Código del producto"/);
  expect(html).toMatch(
    /<button[^>]*aria-label="Buscar productos"[^>]*aria-haspopup="dialog"/,
  );
  expect(html).not.toContain('aria-label="Filtrar por rubro"');
  expect(html).not.toContain('aria-label="Filtrar por subrubro"');
  expect(html).toContain("Buscar cliente por nombre o teléfono");
  expect(html).toMatch(
    /<button(?=[^>]*id="sale-customer")(?=[^>]*aria-haspopup="dialog")[^>]*>/,
  );
  expect(html).not.toContain("Cliente · opcional");
  expect(html).toContain("Elegir medio de pago");
  expect(html).not.toContain("Transferencia");
  expect(html).not.toContain("Tarjeta");
  expect(html).not.toContain("Dinero recibido");
  expect(html).not.toContain(">Facturar</label>");
  expect(html).not.toContain("Lista y escala de venta");
  expect(html).not.toContain("lista de precios");
  expect(html).not.toContain("Condición de pago");
  expect(html).not.toContain("Cuotas directas");
  expect(html).not.toContain("Cuotas con tarjeta");
  client.clear();
});

it.each([
  { customerId: "cliente", customerName: "", showsCompletion: true },
  {
    customerId: "cliente",
    customerName: "Ana Ejemplo",
    showsCompletion: false,
  },
  { customerId: "", customerName: "", showsCompletion: false },
])(
  "ofrece completar el nombre solo para una ficha seleccionada sin nombre",
  ({ customerId, customerName, showsCompletion }) => {
    const client = new QueryClient();
    client.setQueryData(["products", "active"], []);
    client.setQueryData(["combos", "active"], []);
    client.setQueryData(["stock", "products"], []);
    client.setQueryData(["settings"], {
      business: { name: "NR", address: "", cuit: "", phone: "" },
      receipt: { header: "", footer: "" },
      paymentMethods: [],
    });
    const draft = {
      ...createEmptySaleDraft(),
      customerId,
      customerName,
      customerPhone: "3624123456",
    };
    const html = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <SaleDraftContext.Provider value={{ draft, setDraft: vi.fn() }}>
          <NuevaVenta />
        </SaleDraftContext.Provider>
      </QueryClientProvider>,
    );
    expect(html.includes("Completar nombre")).toBe(showsCompletion);
    expect(html).toContain("Elegir medio de pago");
    client.clear();
  },
);

it("pide modelos de corte para una lámina personalizada que consume un pack", () => {
  const client = new QueryClient();
  const sheet = {
    itemType: "Product" as const,
    id: "sheet",
    barcode: "",
    name: "Lámina genérica",
    category: "Accesorios",
    supplierId: "",
    cost: 100,
    marginPct: 100,
    price: 200,
    stock: 5,
    minStock: 1,
    requiresCutModel: true,
    filmPackId: "shared-pack",
    compatiblePhoneModel: null,
  };
  client.setQueryData(["products", "active"], [sheet]);
  client.setQueryData(["combos", "active"], []);
  client.setQueryData(["stock", "products"], []);
  client.setQueryData(["settings"], {
    business: { name: "NR", address: "", cuit: "", phone: "" },
    receipt: { header: "", footer: "" },
    paymentMethods: [],
  });
  const draft = {
    ...createEmptySaleDraft(),
    lines: [
      {
        product: sheet,
        qty: 2,
        cutModels: [
          { model: "iPhone 13", qty: 1 },
          { model: "Moto G54", qty: 1 },
        ],
      },
      {
        product: {
          ...sheet,
          id: "case",
          name: "Funda",
          requiresCutModel: false,
          filmPackId: null,
        },
        qty: 1,
        manualBasePriceAmountCents: 15_000,
      },
    ],
  };
  const html = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <SaleDraftContext.Provider value={{ draft, setDraft: vi.fn() }}>
        <NuevaVenta />
      </SaleDraftContext.Provider>
    </QueryClientProvider>,
  );
  expect(html.match(/Modelo de celular para el corte/g)).toHaveLength(1);
  expect(html).toContain('value="iPhone 13"');
  expect(html).toContain('value="Moto G54"');
  expect(html).toContain("2 de 2 láminas asignadas");
  expect(html).toContain("Precio c/IVA");
  expect(html).toMatch(/<th[^>]*>Subtotal<\/th>/);
  const cart = html.match(/<tbody>(.*?)<\/tbody>/)?.[1];
  expect(cart).toContain(">$242</span>");
  expect(cart).toContain(">$484</td>");
  expect(cart).toContain('aria-label="Editar precio base de Funda"');
  expect(cart).toContain(">$181,50</td>");
  expect(cart).toContain("Habitual $242");
  expect(html).toContain("Subtotal sin IVA");
  expect(html).toContain("Ajuste de precio (21%)");
  expect(html).toMatch(/data-testid="sale-total">\$666<\/span>/);
  client.clear();
});
