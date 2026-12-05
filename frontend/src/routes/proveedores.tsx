import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";

export const Route = createFileRoute("/proveedores")({
  head: () => ({ meta: [{ title: "Proveedores · Nuevo comercio" }] }),
  validateSearch: ({
    saldo,
  }: Record<string, unknown>): { saldo?: "debt" | "overdue" | "clear" } =>
    saldo === "debt" || saldo === "overdue" || saldo === "clear"
      ? { saldo }
      : {},
  component: lazyRouteComponent(
    () => import("./-pages/proveedores"),
    "ProveedoresPage",
  ),
});
