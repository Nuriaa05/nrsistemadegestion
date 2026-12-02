import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";

export const Route = createFileRoute("/tesoreria/caja-administrativa")({
  head: () => ({
    meta: [{ title: "Caja administrativa · NR Sistema de Gestión" }],
  }),
  component: lazyRouteComponent(
    () => import("./-pages/caja-administrativa"),
    "CajaAdministrativaPage",
  ),
});
