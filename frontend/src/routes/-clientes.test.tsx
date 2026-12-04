import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { Route } from "./clientes-cobranzas";

vi.mock("@/components/app-shell", () => ({
  AppShell: ({
    title,
    actions,
    children,
  }: {
    title: string;
    actions: ReactNode;
    children: ReactNode;
  }) => (
    <main>
      <h1>{title}</h1>
      {actions}
      {children}
    </main>
  ),
}));

it("opens the customer directory with contact details and without payment actions", async () => {
  const client = new QueryClient();
  const customerPage = {
    items: [
      {
        id: "customer-1",
        name: "Cliente de prueba",
        phone: "3624 000000",
        phoneModel: "Samsung Galaxy A55",
        notes: "Prefiere contacto por mensaje",
        active: true,
        balanceAmountCents: 150000,
      },
      { id: "customer-2", name: "", phone: "3624 000001", active: true },
    ],
    total: 2,
    hasMore: false,
  };
  client.setQueryData(["customers", "directory", "", false, 0], customerPage);
  const Page = Route.options.component!;
  await Page.preload?.();
  const html = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <Page />
    </QueryClientProvider>,
  );
  expect(html).toContain("<h1>Clientes</h1>");
  expect(html).toContain("Nuevo cliente");
  expect(html).toContain("3624 000000");
  expect(html).toContain("Samsung Galaxy A55");
  expect(html).toContain("Prefiere contacto por mensaje");
  expect(html).toMatch(/<tr[^>]*><td[^>]*>—<\/td><td[^>]*>3624 000001<\/td>/);
  expect(html).not.toMatch(
    /Cobrar|Ver cuenta|Deuda del cliente|Acreditaciones|Reintegros/,
  );
  client.clear();
});
