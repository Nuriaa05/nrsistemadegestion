import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";

export const Route = createFileRoute("/ventas_/pedidos")({
  head: () => ({ meta: [{ title: "Pedidos · NR Sistema de Gestión" }] }),
  component: lazyRouteComponent(
    () => import("./-pages/pedidos"),
    "PedidosPage",
  ),
});
