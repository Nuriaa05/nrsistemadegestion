import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { useState } from "react";
import { AppShell, StatusBadge } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardFooter,
  CardHeader,
  CardToolbar,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  cashMovements,
  type CashMovement,
  type CashMovementBox,
  type CashMovementKind,
} from "@/lib/cash-sessions";
import { formatDateTimeAR } from "@/lib/formatters";
import { formatAmountCentsAsARS } from "@/lib/money";
import { cn } from "@/lib/utils";

const movementLabels: Record<CashMovementKind, string> = {
  Opening: "Apertura",
  CashSale: "Venta en efectivo",
  OrderDeposit: "Seña de pedido",
  OrderBalance: "Saldo de pedido",
  OrderRefund: "Devolución de seña",
  Closing: "Cierre",
  Transfer: "Transferencia",
  Expense: "Egreso",
};
const movementBoxes: Record<CashMovementKind, string> = {
  Opening: "Caja diaria",
  CashSale: "Caja diaria",
  OrderDeposit: "Caja diaria",
  OrderBalance: "Caja diaria",
  OrderRefund: "Caja diaria",
  Closing: "Caja diaria",
  Transfer: "Caja diaria → Caja administrativa",
  Expense: "Caja administrativa",
};

function signedAmount(movement: CashMovement, box: CashMovementBox | "all") {
  const amount = formatAmountCentsAsARS(movement.amountCents);
  if (
    movement.kind === "Expense" ||
    movement.kind === "OrderRefund" ||
    (movement.kind === "Transfer" && box === "Daily")
  )
    return `−${amount}`;
  if (
    movement.kind === "CashSale" ||
    movement.kind === "OrderDeposit" ||
    movement.kind === "OrderBalance" ||
    (movement.kind === "Transfer" && box === "Administrative")
  )
    return `+${amount}`;
  return amount;
}

export function MovimientosCajaPage() {
  const [box, setBox] = useState<CashMovementBox | "all">("all");
  const [kind, setKind] = useState<CashMovementKind | "all">("all");
  const [date, setDate] = useState("");
  const [page, setPage] = useState(0);
  const query = {
    page,
    box: box === "all" ? undefined : box,
    kind: kind === "all" ? undefined : kind,
    date: date || undefined,
  };
  const movements = useQuery({
    queryKey: ["cash-movements", query],
    queryFn: () => cashMovements.list(query),
    refetchInterval: 15_000,
  });
  const data = movements.data;

  return (
    <AppShell title="Movimientos de caja" subtitle="Tesorería">
      <Card>
        <CardHeader title="Historial de movimientos" />
        <CardToolbar className="grid grid-cols-1 gap-3 pt-0 md:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="movement-box">Caja</Label>
            <Select
              value={box}
              onValueChange={(value) => {
                setBox(value as CashMovementBox | "all");
                setPage(0);
              }}
            >
              <SelectTrigger id="movement-box">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas las cajas</SelectItem>
                <SelectItem value="Daily">Caja diaria</SelectItem>
                <SelectItem value="Administrative">
                  Caja administrativa
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="movement-kind">Tipo</Label>
            <Select
              value={kind}
              onValueChange={(value) => {
                setKind(value as CashMovementKind | "all");
                setPage(0);
              }}
            >
              <SelectTrigger id="movement-kind">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos los movimientos</SelectItem>
                {Object.entries(movementLabels).map(([value, label]) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="movement-date">Fecha</Label>
            <Input
              id="movement-date"
              type="date"
              value={date}
              onChange={(event) => {
                setDate(event.target.value);
                setPage(0);
              }}
            />
          </div>
        </CardToolbar>
        {movements.isError && (
          <div
            className="app-card-body flex items-center justify-between gap-3 text-sm"
            role="alert"
          >
            <p>No se pudieron consultar los movimientos.</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void movements.refetch()}
            >
              Reintentar
            </Button>
          </div>
        )}
        {!movements.isError && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[670px] text-sm">
              <thead className="border-b text-left">
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Fecha
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Caja
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Movimiento
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Concepto
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Importe
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {data?.history.map((movement) => (
                  <tr key={movement.id}>
                    <td className="px-3 py-3 whitespace-nowrap">
                      {formatDateTimeAR(movement.occurredAt)}
                    </td>
                    <td className="px-3 py-3">
                      {movementBoxes[movement.kind]}
                    </td>
                    <td className="px-3 py-3">
                      <StatusBadge
                        tone={
                          movement.kind === "Transfer" ? "success" : "muted"
                        }
                      >
                        {movementLabels[movement.kind]}
                      </StatusBadge>
                    </td>
                    <td className="px-3 py-3 wrap-anywhere">
                      {movement.description}
                      {movement.saleStatus && (
                        <span className="block text-xs text-muted-foreground">
                          {movement.saleStatus === "VoidedAfterClose"
                            ? "Anulada después del cierre"
                            : "Anulada"}
                        </span>
                      )}
                    </td>
                    <td
                      className={cn(
                        "px-3 py-3 text-right font-medium whitespace-nowrap tabular-nums",
                        movement.saleStatus === "Voided" &&
                          "text-muted-foreground line-through",
                      )}
                    >
                      {signedAmount(movement, box)}
                    </td>
                  </tr>
                ))}
                {(movements.isPending || data?.history.length === 0) && (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-3 py-8 text-center text-muted-foreground"
                    >
                      {movements.isPending
                        ? "Cargando movimientos…"
                        : "No hay movimientos para los filtros seleccionados."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
        {data && (page > 0 || data.hasMore) && (
          <CardFooter className="justify-end">
            <Button
              variant="outline"
              size="sm"
              disabled={page === 0}
              onClick={() => setPage(page - 1)}
            >
              <ArrowLeft aria-hidden="true" /> Anterior
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!data.hasMore}
              onClick={() => setPage(page + 1)}
            >
              Siguiente <ArrowRight aria-hidden="true" />
            </Button>
          </CardFooter>
        )}
      </Card>
    </AppShell>
  );
}
