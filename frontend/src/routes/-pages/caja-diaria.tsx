import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Banknote, LockKeyhole } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { AppShell, StatusBadge } from "@/components/app-shell";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardFooter, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  administrativeCashKey,
  cashSessions,
  cashSessionsKey,
  parseCashAmount,
  type CashSession,
} from "@/lib/cash-sessions";
import { formatDateTimeAR } from "@/lib/formatters";
import { formatAmountCentsAsARS } from "@/lib/money";

const amount = formatAmountCentsAsARS;
const electronicPayments = [
  { key: "transfer", label: "Transferencia bancaria" },
  { key: "debit", label: "Tarjeta de débito" },
  { key: "credit", label: "Tarjeta de crédito" },
] as const;

function differenceLabel(difference: number): string {
  if (difference === 0) return "Sin diferencia";
  return `${difference < 0 ? "Faltante" : "Sobrante"} de ${amount(Math.abs(difference))}`;
}

function ElectronicPaymentCells({ session }: { session: CashSession }) {
  return electronicPayments.map(({ key }) => {
    const { amountCents, unbilledAmountCents } = session.paymentTotals[key];
    return (
      <td key={key} className="px-3 py-3 text-right tabular-nums">
        {amount(amountCents)}
        {unbilledAmountCents > 0 && (
          <div className="text-xs text-muted-foreground">
            {amount(unbilledAmountCents)} sin factura autorizada
          </div>
        )}
      </td>
    );
  });
}

export function CajaDiariaPage() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(0);
  const [opening, setOpening] = useState("");
  const [counted, setCounted] = useState("");
  const [closing, setClosing] = useState<{
    id: string;
    counted: number;
    opening: number;
  } | null>(null);
  const sessions = useQuery({
    queryKey: [...cashSessionsKey, page],
    queryFn: () => cashSessions.list(page),
    refetchInterval: 15_000,
  });
  const active = sessions.data?.active;
  const history = sessions.data?.history ?? [];
  const openingAmount = parseCashAmount(opening);
  const countedAmount = parseCashAmount(counted);
  const retained =
    active && countedAmount !== null
      ? Math.min(active.openingAmountCents, countedAmount)
      : null;

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: cashSessionsKey });
  const open = useMutation({
    mutationFn: cashSessions.open,
    onSuccess: async () => {
      setOpening("");
      setCounted("");
      setPage(0);
      toast.success("Caja abierta.");
      await refresh();
    },
    onError: async (error) => {
      toast.error(error.message);
      await refresh();
    },
  });
  const close = useMutation({
    mutationFn: ({ id, counted }: { id: string; counted: number }) =>
      cashSessions.close(id, counted),
    onSuccess: async (closed) => {
      setClosing(null);
      setCounted("");
      setPage(0);
      toast.success("Cierre de caja guardado.", {
        description: closed.transferredAmountCents
          ? `${amount(closed.transferredAmountCents)} transferidos a Caja administrativa.`
          : differenceLabel(closed.differenceAmountCents ?? 0),
      });
      await Promise.all([
        refresh(),
        queryClient.invalidateQueries({ queryKey: administrativeCashKey }),
      ]);
    },
    onError: async (error) => {
      setClosing(null);
      toast.error(error.message);
      await refresh();
    },
  });
  const busy = open.isPending || close.isPending;

  const openCash = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (openingAmount !== null && !active && !busy) open.mutate(openingAmount);
  };
  const reviewClose = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (active && countedAmount !== null && !busy) {
      setClosing({
        id: active.id,
        counted: countedAmount,
        opening: active.openingAmountCents,
      });
    }
  };

  return (
    <AppShell
      title="Caja diaria"
      subtitle="Tesorería"
      actions={
        sessions.data && (
          <StatusBadge tone={active ? "success" : "muted"}>
            {active ? "Caja abierta" : "Caja cerrada"}
          </StatusBadge>
        )
      }
    >
      {sessions.isPending && (
        <Card
          className="app-card-body text-sm text-muted-foreground"
          role="status"
        >
          Cargando caja diaria…
        </Card>
      )}
      {sessions.isError && (
        <Card
          className="app-card-body flex-row items-center justify-between gap-3 text-sm"
          role="alert"
        >
          <p>No se pudo consultar la caja diaria.</p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void sessions.refetch()}
          >
            Reintentar
          </Button>
        </Card>
      )}
      {sessions.data && (
        <>
          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <CardHeader title="Apertura de caja" />
              <CardBody>
                {active ? (
                  <dl className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <dt className="text-sm text-muted-foreground">
                        Fecha de apertura
                      </dt>
                      <dd className="mt-1 font-medium">
                        {formatDateTimeAR(active.openedAt)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-sm text-muted-foreground">
                        Fondo de cambio
                      </dt>
                      <dd className="mt-1 text-lg font-semibold tabular-nums">
                        {amount(active.openingAmountCents)}
                      </dd>
                    </div>
                  </dl>
                ) : (
                  <form
                    aria-label="Apertura de caja"
                    onSubmit={openCash}
                    className="space-y-3"
                  >
                    <div className="space-y-1.5">
                      <Label htmlFor="cash-opening">Fondo de cambio</Label>
                      <Input
                        id="cash-opening"
                        inputMode="decimal"
                        placeholder="0,00"
                        value={opening}
                        onChange={(event) => setOpening(event.target.value)}
                        required
                        disabled={busy}
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Ingresá el efectivo que vas a reservar para dar cambio
                      durante el turno.
                    </p>
                    <Button
                      type="submit"
                      disabled={
                        openingAmount === null || busy || sessions.isError
                      }
                    >
                      <Banknote aria-hidden="true" /> Abrir caja
                    </Button>
                  </form>
                )}
              </CardBody>
            </Card>

            <Card>
              <CardHeader title="Cierre de caja" />
              <CardBody>
                {active ? (
                  <form
                    aria-label="Cierre de caja"
                    onSubmit={reviewClose}
                    className="space-y-4"
                  >
                    <dl className="grid gap-3 sm:grid-cols-3">
                      <div>
                        <dt className="text-sm text-muted-foreground">
                          Ventas en efectivo
                        </dt>
                        <dd className="mt-1 font-medium tabular-nums">
                          {amount(active.cashSalesAmountCents)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-sm text-muted-foreground">
                          Pedidos en efectivo
                        </dt>
                        <dd className="mt-1 font-medium tabular-nums">
                          {amount(active.cashOrderNetAmountCents)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-sm text-muted-foreground">
                          Efectivo esperado
                        </dt>
                        <dd className="mt-1 text-lg font-semibold tabular-nums">
                          {amount(active.expectedAmountCents)}
                        </dd>
                      </div>
                    </dl>
                    <div className="space-y-2 border-t border-border pt-3">
                      <table className="w-full text-left text-sm">
                        <thead className="text-xs text-muted-foreground">
                          <tr>
                            <th scope="col" className="pb-1 font-medium">
                              Medio de pago
                            </th>
                            <th
                              scope="col"
                              className="pb-1 pl-2 text-right font-medium"
                            >
                              Total
                            </th>
                            <th
                              scope="col"
                              className="pb-1 pl-2 text-right font-medium"
                            >
                              Ventas sin factura autorizada
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {electronicPayments.map(({ key, label }) => (
                            <tr key={key}>
                              <th scope="row" className="py-1 font-medium">
                                {label}
                              </th>
                              <td className="py-1 pl-2 text-right font-medium tabular-nums">
                                {amount(active.paymentTotals[key].amountCents)}
                              </td>
                              <td className="py-1 pl-2 text-right tabular-nums">
                                {amount(
                                  active.paymentTotals[key].unbilledAmountCents,
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
                      <div>
                        <p className="text-sm font-medium">Total de caja</p>
                        <p className="text-xs text-muted-foreground">
                          Cobros de ventas y pedidos por todos los medios, sin
                          fondo de cambio.
                        </p>
                      </div>
                      <p className="shrink-0 text-lg font-semibold tabular-nums">
                        {amount(active.totalCollectedAmountCents)}
                      </p>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="cash-counted">Efectivo contado</Label>
                      <Input
                        id="cash-counted"
                        inputMode="decimal"
                        placeholder="0,00"
                        value={counted}
                        onChange={(event) => setCounted(event.target.value)}
                        required
                        disabled={busy}
                      />
                    </div>
                    {countedAmount !== null && retained !== null && (
                      <div className="space-y-1 text-sm" role="status">
                        <p className="text-muted-foreground">
                          {differenceLabel(
                            countedAmount - active.expectedAmountCents,
                          )}
                        </p>
                        <dl className="grid grid-cols-2 gap-2 rounded-md bg-muted/40 p-3">
                          <div>
                            <dt>Queda para cambio</dt>
                            <dd className="font-semibold">
                              {amount(retained)}
                            </dd>
                          </div>
                          <div>
                            <dt>A Caja administrativa</dt>
                            <dd className="font-semibold">
                              {amount(countedAmount - retained)}
                            </dd>
                          </div>
                        </dl>
                        {retained < active.openingAmountCents && (
                          <p className="text-muted-foreground">
                            Faltan{" "}
                            {amount(active.openingAmountCents - retained)} para
                            completar el fondo de cambio.
                          </p>
                        )}
                      </div>
                    )}
                    <Button
                      type="submit"
                      disabled={
                        countedAmount === null || busy || sessions.isError
                      }
                    >
                      <LockKeyhole aria-hidden="true" /> Cerrar caja
                    </Button>
                  </form>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Abrí la caja para registrar un cierre.
                  </p>
                )}
              </CardBody>
            </Card>
          </div>

          <Card>
            <CardHeader title="Consulta de aperturas y cierres" />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1240px] text-sm">
                <thead className="border-y text-left">
                  <tr>
                    <th scope="col" className="px-3 py-2 font-medium">
                      Apertura
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium">
                      Cierre
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-2 text-right font-medium"
                    >
                      Fondo de cambio
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-2 text-right font-medium"
                    >
                      Ventas en efectivo
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-2 text-right font-medium"
                    >
                      Pedidos en efectivo
                    </th>
                    {electronicPayments.map(({ key, label }) => (
                      <th
                        key={key}
                        scope="col"
                        className="px-3 py-2 text-right font-medium"
                      >
                        {label}
                      </th>
                    ))}
                    <th
                      scope="col"
                      className="px-3 py-2 text-right font-medium"
                    >
                      Total de caja
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-2 text-right font-medium"
                    >
                      Esperado
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-2 text-right font-medium"
                    >
                      Contado
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-2 text-right font-medium"
                    >
                      Diferencia
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-2 text-right font-medium"
                    >
                      A Caja administrativa
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {page === 0 && active && (
                    <tr className="bg-muted/30">
                      <td className="px-3 py-3">
                        {formatDateTimeAR(active.openedAt)}
                      </td>
                      <td className="px-3 py-3">
                        <StatusBadge tone="success">Abierta</StatusBadge>
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {amount(active.openingAmountCents)}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {amount(active.cashSalesAmountCents)}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {amount(active.cashOrderNetAmountCents)}
                      </td>
                      <ElectronicPaymentCells session={active} />
                      <td className="px-3 py-3 text-right font-medium tabular-nums">
                        {amount(active.totalCollectedAmountCents)}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {amount(active.expectedAmountCents)}
                      </td>
                      <td className="px-3 py-3 text-right text-muted-foreground">
                        —
                      </td>
                      <td className="px-3 py-3 text-right text-muted-foreground">
                        —
                      </td>
                      <td className="px-3 py-3 text-right text-muted-foreground">
                        —
                      </td>
                    </tr>
                  )}
                  {history.map((session) => (
                    <tr key={session.id}>
                      <td className="px-3 py-3">
                        {formatDateTimeAR(session.openedAt)}
                      </td>
                      <td className="px-3 py-3">
                        {session.closedAt
                          ? formatDateTimeAR(session.closedAt)
                          : "—"}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {amount(session.openingAmountCents)}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {amount(session.cashSalesAmountCents)}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {amount(session.cashOrderNetAmountCents)}
                      </td>
                      <ElectronicPaymentCells session={session} />
                      <td className="px-3 py-3 text-right font-medium tabular-nums">
                        {amount(session.totalCollectedAmountCents)}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {amount(session.expectedAmountCents)}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {session.countedAmountCents === null
                          ? "—"
                          : amount(session.countedAmountCents)}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {session.differenceAmountCents === null
                          ? "—"
                          : differenceLabel(session.differenceAmountCents)}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {session.transferredAmountCents === null
                          ? "—"
                          : amount(session.transferredAmountCents)}
                        {!!session.changeShortfallCents && (
                          <div className="text-xs text-muted-foreground">
                            Faltan {amount(session.changeShortfallCents)} para
                            cambio
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                  {history.length === 0 && !(page === 0 && active) && (
                    <tr>
                      <td
                        colSpan={13}
                        className="px-3 py-8 text-center text-muted-foreground"
                      >
                        Todavía no hay registros de caja.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {(page > 0 || sessions.data.hasMore) && (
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
                  disabled={!sessions.data.hasMore}
                  onClick={() => setPage(page + 1)}
                >
                  Siguiente <ArrowRight aria-hidden="true" />
                </Button>
              </CardFooter>
            )}
          </Card>
        </>
      )}

      <AlertDialog
        open={closing !== null}
        onOpenChange={(open) => {
          if (!open && !close.isPending) setClosing(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirmar cierre de caja</AlertDialogTitle>
            <AlertDialogDescription>
              {closing && (
                <>
                  Contaste {amount(closing.counted)}. Quedarán{" "}
                  {amount(Math.min(closing.counted, closing.opening))} para
                  cambio.{" "}
                  {closing.counted > closing.opening
                    ? `Se transferirán ${amount(closing.counted - closing.opening)} a Caja administrativa.`
                    : "La transferencia será de $0."}
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={close.isPending}>
              Volver
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={close.isPending}
              onClick={(event) => {
                event.preventDefault();
                if (closing) close.mutate(closing);
              }}
            >
              {close.isPending ? "Cerrando…" : "Confirmar cierre"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppShell>
  );
}
