import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";
export const Route = createFileRoute("/clientes-cobranzas")({
  head: () => ({ meta: [{ title: "Clientes · Nuevo comercio" }] }),
  component: lazyRouteComponent(
    () => import("./-pages/clientes"),
    "ClientesPage",
  ),
});
