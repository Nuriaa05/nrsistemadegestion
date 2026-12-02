import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";

export const Route = createFileRoute("/tesoreria/caja-diaria")({
  head: () => ({ meta: [{ title: "Caja diaria · NR Sistema de Gestión" }] }),
  component: lazyRouteComponent(
    () => import("./-pages/caja-diaria"),
    "CajaDiariaPage",
  ),
});
