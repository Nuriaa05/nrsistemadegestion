import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";

export const Route = createFileRoute("/tesoreria/movimientos-caja")({
  head: () => ({
    meta: [{ title: "Movimientos de caja · NR Sistema de Gestión" }],
  }),
  component: lazyRouteComponent(
    () => import("./-pages/movimientos-caja"),
    "MovimientosCajaPage",
  ),
});
