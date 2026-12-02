import { useDeferredValue, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowRight,
  Ellipsis,
  Plus,
  Printer,
  RotateCcw,
  Truck,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { AppShell, StatusBadge } from "@/components/app-shell";
import { NewSalesOrderDialog } from "@/components/new-sales-order-dialog";
import {
  SalesOrderActionDialog,
  type SalesOrderAction,
} from "@/components/sales-order-action-dialog";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardFooter,
  CardHeader,
  CardToolbar,
} from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatDateTimeAR } from "@/lib/formatters";
import { formatAmountCentsAsARS as amount } from "@/lib/money";
import {
  type OrderStatus,
  salesOrders,
  type SalesOrder,
} from "@/lib/sales-orders";

const statusLabel: Record<OrderStatus, string> = {
  Reserved: "Reservado",
  Completed: "Entregado",
  Cancelled: "Anulado",
};
const statusTone = {
  Reserved: "warning",
  Completed: "success",
  Cancelled: "destructive",
} as const;

export function PedidosPage() {
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<OrderStatus | "all">("all");
  const [creating, setCreating] = useState(false);
  const [active, setActive] = useState<{
    order: SalesOrder;
    action: SalesOrderAction;
  } | null>(null);
  const searchTerm = useDeferredValue(search.trim());
  const query = {
    page,
    search: searchTerm,
    status: status === "all" ? undefined : status,
  };
  const orders = useQuery({
    queryKey: ["sales-orders", "list", query],
    queryFn: () => salesOrders.list(query),
  });
  const queryClient = useQueryClient();

  function refresh(order: SalesOrder) {
    const keys = [
      ["sales-orders"],
      ["stock"],
      ["cash-sessions"],
      ["cash-movements"],
      ...(order.sale
        ? [
            ["sales"],
            ["reports"],
            ["dashboard-summary"],
            ["history"],
            ["customers"],
          ]
        : []),
    ];
    for (const queryKey of keys)
      void queryClient.invalidateQueries({ queryKey });
  }

  return (
    <AppShell
      title="Pedidos"
      subtitle="Ventas"
      actions={
        <Button variant="outline" size="sm" asChild>
          <Link to="/ventas">
            <ArrowLeft aria-hidden="true" /> Ventas
          </Link>
        </Button>
      }
    >
      <Card>
        <CardHeader
          title="Órdenes de pedido"
          action={
            <Button size="sm" onClick={() => setCreating(true)}>
              <Plus aria-hidden="true" /> Nuevo pedido
            </Button>
          }
        />
        <CardToolbar className="grid gap-3 pt-0 sm:grid-cols-[minmax(0,1fr)_230px]">
          <Input
            aria-label="Buscar pedidos"
            placeholder="Número, cliente o celular"
            maxLength={80}
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(0);
            }}
          />
          <Select
            value={status}
            onValueChange={(value) => {
              setStatus(value as OrderStatus | "all");
              setPage(0);
            }}
          >
            <SelectTrigger aria-label="Estado del pedido">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos los estados</SelectItem>
              {Object.entries(statusLabel).map(([key, label]) => (
                <SelectItem key={key} value={key}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </CardToolbar>
        {orders.isError ? (
          <div
            className="app-card-body flex flex-wrap items-center gap-3 text-sm"
            role="alert"
          >
            <p>No se pudieron consultar los pedidos.</p>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void orders.refetch()}
            >
              Reintentar
            </Button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[770px] text-left text-sm">
              <thead className="border-y">
                <tr>
                  {[
                    "Pedido",
                    "Cliente",
                    "Estado",
                    "Total",
                    "Seña",
                    "Saldo",
                    "Acciones",
                  ].map((label, index) => (
                    <th
                      key={label}
                      scope="col"
                      className={`px-3 py-2 font-medium ${index >= 3 ? "text-right" : ""}`}
                    >
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {orders.data?.items.map((order) => (
                  <tr key={order.id}>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <div className="font-semibold">PED-{order.number}</div>
                      <div className="text-xs text-muted-foreground">
                        {formatDateTimeAR(order.createdAt)}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      {order.customerName}
                      {order.customerPhone && (
                        <div className="text-xs text-muted-foreground">
                          {order.customerPhone}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <StatusBadge tone={statusTone[order.status]}>
                        {statusLabel[order.status]}
                      </StatusBadge>
                      {order.sale && (
                        <div className="mt-1 text-xs text-muted-foreground">
                          Venta {order.sale.number}
                          {order.sale.status === "Anulada" ? " · anulada" : ""}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums">
                      {amount(order.totalAmountCents)}
                    </td>
                    <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums">
                      {amount(order.depositAmountCents)}
                      {order.refundAmountCents > 0 && (
                        <div className="text-xs text-muted-foreground">
                          Devuelta
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums">
                      {order.status === "Cancelled"
                        ? "—"
                        : amount(order.balanceAmountCents)}
                    </td>
                    <td className="px-3 py-3 text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label={`Acciones de pedido PED-${order.number}`}
                          >
                            <Ellipsis aria-hidden="true" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem asChild>
                            <a
                              href={salesOrders.receiptUrl(order.id)}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              <Printer aria-hidden="true" /> Imprimir orden
                            </a>
                          </DropdownMenuItem>
                          {order.status === "Reserved" && (
                            <>
                              <DropdownMenuItem
                                onSelect={() =>
                                  setActive({ order, action: "complete" })
                                }
                              >
                                <Truck aria-hidden="true" /> Entregar pedido
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onSelect={() =>
                                  setActive({ order, action: "cancel" })
                                }
                              >
                                <XCircle aria-hidden="true" /> Anular pedido
                              </DropdownMenuItem>
                            </>
                          )}
                          {order.status === "Cancelled" &&
                            !order.refundAmountCents && (
                              <DropdownMenuItem
                                onSelect={() =>
                                  setActive({ order, action: "refund" })
                                }
                              >
                                <RotateCcw aria-hidden="true" /> Registrar
                                devolución
                              </DropdownMenuItem>
                            )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </td>
                  </tr>
                ))}
                {(orders.isPending || orders.data?.items.length === 0) && (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-3 py-8 text-center text-muted-foreground"
                    >
                      {orders.isPending
                        ? "Cargando pedidos…"
                        : "No hay pedidos para los filtros seleccionados."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
        {(page > 0 || orders.data?.hasMore) && (
          <CardFooter className="justify-end">
            <Button
              size="sm"
              variant="outline"
              disabled={page === 0}
              onClick={() => setPage(page - 1)}
            >
              <ArrowLeft aria-hidden="true" /> Anterior
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!orders.data?.hasMore}
              onClick={() => setPage(page + 1)}
            >
              Siguiente <ArrowRight aria-hidden="true" />
            </Button>
          </CardFooter>
        )}
      </Card>
      {creating && (
        <NewSalesOrderDialog
          onClose={() => setCreating(false)}
          onSaved={(order) => {
            setCreating(false);
            setPage(0);
            setSearch("");
            setStatus("all");
            refresh(order);
            toast.success(`Pedido PED-${order.number} guardado.`);
          }}
        />
      )}
      {active && (
        <SalesOrderActionDialog
          {...active}
          onClose={() => setActive(null)}
          onSaved={(order) => {
            setActive(null);
            refresh(order);
            if (active.action === "complete") {
              toast.success(
                `Pedido entregado. Venta ${order.sale?.number ?? ""} generada.`,
              );
              if (order.automaticBilling === "skipped")
                toast.info(
                  "La venta está disponible para revisión fiscal en Ventas.",
                );
            } else {
              toast.success(
                active.action === "cancel"
                  ? "Pedido anulado."
                  : "Devolución registrada.",
              );
            }
          }}
        />
      )}
    </AppShell>
  );
}
