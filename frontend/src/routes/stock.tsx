import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";

export const Route = createFileRoute("/stock")({
  head: () => ({ meta: [{ title: "Stock · Nuevo comercio" }] }),
  validateSearch: (search: Record<string, unknown>): { alertas?: true } =>
    search.alertas === true ? { alertas: true } : {},
  component: lazyRouteComponent(() => import("./-pages/stock"), "StockPage"),
});
