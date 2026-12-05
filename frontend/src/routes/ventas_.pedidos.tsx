import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";
import type { OrderFilter } from "@/lib/sales-orders";

export const Route = createFileRoute("/ventas_/pedidos")({
  head: () => ({ meta: [{ title: "Pedidos · NR Sistema de Gestión" }] }),
  validateSearch: ({
    estado,
  }: Record<string, unknown>): { estado?: OrderFilter } =>
    estado === "Reserved" ||
    estado === "Completed" ||
    estado === "Cancelled" ||
    estado === "Overdue" ||
    estado === "PendingBalance"
      ? { estado }
      : {},
  component: lazyRouteComponent(
    () => import("./-pages/pedidos"),
    "PedidosPage",
  ),
});
