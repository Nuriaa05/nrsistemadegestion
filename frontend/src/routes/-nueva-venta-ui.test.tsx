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

it("shows phone lookup and payment methods for a draft with old financing terms", () => {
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
  expect(html).toContain("Buscar cliente por teléfono");
  expect(html).toContain("Medio de pago");
  expect(html).toContain("Efectivo");
  expect(html).toContain("Transferencia");
  expect(html).toContain("Tarjeta");
  expect(html).toContain("Dinero recibido");
  expect(html).not.toContain("Condición de pago");
  expect(html).not.toContain("Cuotas directas");
  expect(html).not.toContain("Cuotas con tarjeta");
  client.clear();
});
