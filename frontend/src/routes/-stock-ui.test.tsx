import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { StockInventoryTable } from "@/components/stock-inventory-table";
import type { Product } from "@/lib/contracts";
import { StockPage } from "./-pages/stock";

vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: ReactNode }) => children,
  StatusBadge: ({ children }: { children: ReactNode }) => (
    <span>{children}</span>
  ),
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}));

it("shows physical, reserved, available and minimum stock in the inventory", () => {
  const product: Product = {
    id: "p1",
    itemType: "Product",
    name: "Producto de prueba",
    barcode: "12345",
    category: "Otros",
    supplierId: "supplier",
    cost: 250,
    marginPct: 100,
    price: 500,
    stock: 12,
    reservedStock: 9,
    availableStock: 3,
    minStock: 4,
  };
  const html = renderToStaticMarkup(
    <StockInventoryTable
      products={[product]}
      classify={vi.fn()}
      increase={vi.fn()}
      adjust={vi.fn()}
      minimum={vi.fn()}
    />,
  );

  for (const heading of [
    "Físico",
    "Reservado",
    "Disponible",
    "Mínimo",
    "Estado",
  ]) {
    expect(html).toContain(`>${heading}</th>`);
  }
  for (const count of [12, 9, 3, 4]) {
    expect(html).toContain(`>${count}</td>`);
  }
  expect(html).toContain("Bajo stock");
  expect(html).toContain("12345");
  expect(html).not.toContain(">A crédito</th>");
});

it.each([true, false])(
  "shows the wholesale valuation only when enabled (%s)",
  (wholesaleEnabled) => {
    const client = new QueryClient();
    client.setQueryData(["stock", "products"], []);
    client.setQueryData(["stock", "movements"], []);
    client.setQueryData(["stock", "summary"], {
      totalValueCents: 320000,
      retailValueCents: 500000,
      wholesaleEnabled,
      wholesaleValueCents: 400000,
      supplierDebtCents: 100000,
      netRetailValueCents: 400000,
    });
    const html = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <StockPage />
      </QueryClientProvider>,
    );

    expect(html).toContain("Valor stock al costo");
    expect(html).toContain("Valor minorista");
    expect(html.includes("Valor mayorista")).toBe(wholesaleEnabled);
    expect(html).not.toMatch(/Gestionar deuda|Stock propio|>Deuda</);
    client.clear();
  },
);
