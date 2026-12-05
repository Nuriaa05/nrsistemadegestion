import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { StockInventoryTable } from "@/components/stock-inventory-table";
import type { Product } from "@/lib/contracts";
import { money } from "@/lib/collections-form";
import { StockPage } from "./-pages/stock";

vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: ReactNode }) => children,
  StatusBadge: ({ children }: { children: ReactNode }) => (
    <span>{children}</span>
  ),
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  useNavigate: () => vi.fn(),
  useSearch: () => ({}),
}));

it("shows physical, reserved, available, minimum and ideal stock in the inventory", () => {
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
  const productWithTarget = { ...product, idealStock: 20 };
  const html = renderToStaticMarkup(
    <StockInventoryTable
      products={[productWithTarget, { ...product, id: "p2" }]}
      classify={vi.fn()}
      increase={vi.fn()}
      adjust={vi.fn()}
      editLevels={vi.fn()}
    />,
  );

  for (const heading of [
    "Físico",
    "Reservado",
    "Disponible",
    "Mínimo",
    "Stock ideal",
    "Estado",
  ]) {
    expect(html).toContain(`>${heading}</th>`);
  }
  for (const count of [12, 9, 3, 4, 20]) {
    expect(html).toContain(`>${count}</td>`);
  }
  expect(html).toContain("Bajo stock");
  expect(html).toContain(">—</td>");
  expect(html).toContain("12345");
  expect(html).not.toContain(">A crédito</th>");
});

it.each([true, false])(
  "shows the physical stock and purchase valuation, with wholesale only when enabled (%s)",
  (wholesaleEnabled) => {
    const client = new QueryClient();
    client.setQueryData(["stock", "products"], []);
    client.setQueryData(["stock", "movements"], []);
    client.setQueryData(["stock", "summary"], {
      physicalStock: 1250,
      availableStock: 900,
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

    expect(html).toContain("Valorización");
    expect(html).toContain('aria-label="Tipo de valorización"');
    expect(html).toContain(money(320000));
    expect(html).toContain(">Por costo</span>");
    expect(html.indexOf('aria-label="Tipo de valorización"')).toBeLessThan(
      html.indexOf(money(320000)),
    );
    expect(html).toContain("Cantidad Stock");
    expect(html).toContain(">1.250</div>");
    expect(html).toContain(">0 productos</div>");
    expect(html).toContain("$0 para reponer");
    expect(html).not.toMatch(/Valor stock al costo|Valor minorista/);
    expect(html.includes("Valor mayorista")).toBe(wholesaleEnabled);
    expect(html).not.toMatch(/Gestionar deuda|Stock propio|>Deuda</);
    client.clear();
  },
);

it("estimates the purchase cost only for active products with available units below their minimum", () => {
  const client = new QueryClient();
  const products = [
    { availableStock: 2, minStock: 5, cost: 12000 },
    { availableStock: 1, minStock: 3, cost: 1000.25 },
    { availableStock: 0, minStock: 5, cost: 12000 },
    { availableStock: -1, minStock: 5, cost: 12000 },
    { availableStock: 2, minStock: 2, cost: 12000 },
    { availableStock: 2, minStock: 0, cost: 12000 },
    { availableStock: 1, minStock: 3, cost: 12000, archived: true },
  ].map(
    (product, index): Product => ({
      ...product,
      id: String(index),
      itemType: "Product",
      barcode: "",
      name: `Producto ${index}`,
      category: "Otros",
      supplierId: "",
      marginPct: 50,
      price: product.cost * 1.5,
      stock: product.availableStock + 10,
      reservedStock: 10,
    }),
  );
  client.setQueryData(["stock", "products"], products);
  client.setQueryData(["stock", "movements"], []);
  client.setQueryData(["stock", "summary"], { physicalStock: 77 });

  const html = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <StockPage />
    </QueryClientProvider>,
  );
  expect(html).toContain("Bajo mínimo");
  expect(html).toContain(">2 productos</div>");
  expect(html).toContain("~$38.000,50 para reponer");
  client.clear();
});
