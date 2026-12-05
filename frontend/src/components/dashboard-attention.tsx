import { useQuery } from "@tanstack/react-query";
import { Link, linkOptions } from "@tanstack/react-router";
import {
  ArrowUpRight,
  Banknote,
  Check,
  Package,
  Truck,
  Wallet,
} from "lucide-react";
import { StatusBadge } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { supplierPayablesRepository } from "@/lib/repositories/supplier-payables-repository";
import { salesOrders } from "@/lib/sales-orders";
import { cn } from "@/lib/utils";

export function DashboardAttention({
  deliveries,
  stockAlerts,
}: {
  deliveries: number;
  stockAlerts: number;
}) {
  const collections = useQuery({
    queryKey: ["sales-orders", "pending-balance-count"],
    queryFn: salesOrders.pendingBalanceCount,
  });
  const payments = useQuery({
    queryKey: ["supplier-payables", "all"],
    queryFn: supplierPayablesRepository.all,
    select: (payables) =>
      new Set(
        payables
          .filter((payable) => payable.balanceCents > 0)
          .map((payable) => payable.supplierId),
      ).size,
  });
  const entries = [
    {
      label: "Alertas de stock",
      count: stockAlerts,
      icon: Package,
      link: linkOptions({ to: "/stock", search: { alertas: true } }),
    },
    {
      label: "Cobros pendientes",
      description: "Pedidos con saldo pendiente",
      count: collections.data,
      icon: Banknote,
      link: linkOptions({
        to: "/ventas/pedidos",
        search: { estado: "PendingBalance" },
      }),
    },
    {
      label: "Entregas pendientes",
      count: deliveries,
      icon: Truck,
      link: linkOptions({ to: "/ventas", search: { entrega: "Pendiente" } }),
    },
    {
      label: "Pagos pendientes",
      description: "Proveedores con deuda",
      count: payments.data,
      icon: Wallet,
      link: linkOptions({ to: "/proveedores", search: { saldo: "debt" } }),
    },
  ];

  const loading = collections.isPending || payments.isPending;
  const hasError = collections.isError || payments.isError;

  return (
    <Card className="dashboard-card overflow-hidden">
      <CardHeader title="Para atender" />
      <ul
        role="list"
        className="grid flex-1 grid-rows-4 divide-y divide-border border-t border-border"
      >
        {entries.map(({ label, description, count, icon: Icon, link }) => (
          <li key={label}>
            <Link
              {...link}
              className={cn(
                "flex h-full min-h-14 items-center gap-3 px-5 py-3 text-sm hover:bg-muted/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
                count === 0 && "text-muted-foreground",
              )}
            >
              <Icon
                className="size-4 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{label}</span>
                {description && (
                  <span className="block text-xs text-muted-foreground">
                    {description}
                  </span>
                )}
              </span>
              <StatusBadge tone={count ? "warning" : "muted"}>
                <span className="tabular-nums">
                  {count?.toLocaleString("es-AR") ?? "—"}
                </span>
                {count === 0 && (
                  <>
                    <Check className="ml-1 size-3" aria-hidden="true" />
                    <span className="sr-only">Al día</span>
                  </>
                )}
              </StatusBadge>
              <ArrowUpRight
                className="size-4 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
            </Link>
          </li>
        ))}
      </ul>
      {hasError ? (
        <div
          className="flex flex-wrap items-center gap-2 border-t border-border px-5 py-3 text-sm"
          role="status"
        >
          No se pudieron consultar todos los pendientes de Tesorería.
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              if (collections.isError) void collections.refetch();
              if (payments.isError) void payments.refetch();
            }}
          >
            Reintentar
          </Button>
        </div>
      ) : loading ? (
        <p className="sr-only" role="status">
          Consultando pendientes de Tesorería…
        </p>
      ) : null}
    </Card>
  );
}
