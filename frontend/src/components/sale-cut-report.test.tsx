import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { formatAmountCentsAsARS } from "@/lib/money";
import { buildReportDateRange } from "@/lib/report-exports";
import { SaleCutReport } from "./sale-cut-report";

it("ofrece los dos criterios y ordena primero por láminas vendidas", () => {
  const client = new QueryClient();
  const dates = buildReportDateRange("2026-12-01", "2026-12-04");
  client.setQueryData(
    ["reports", "sale-cuts", dates],
    [
      {
        productId: "uv",
        productName: "Lámina UV",
        model: "Modelo UV",
        sold: 2,
        discarded: 0,
        revenueAmountCents: 32_000,
      },
      {
        productId: "mate",
        productName: "Lámina mate",
        model: "Modelo mate",
        sold: 5,
        discarded: 0,
        revenueAmountCents: 20_000,
      },
    ],
  );
  const html = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <SaleCutReport dates={dates} />
    </QueryClientProvider>,
  );
  expect(html).toMatch(/aria-pressed="true"[^>]*>Más vendidos/);
  expect(html).toContain("01/12/2026 al 04/12/2026");
  expect(html).toMatch(/aria-pressed="false"[^>]*>Más ingresos/);
  expect(html.indexOf("Modelo mate")).toBeLessThan(html.indexOf("Modelo UV"));
  expect(html).toContain(formatAmountCentsAsARS(32_000));
  client.clear();
});
