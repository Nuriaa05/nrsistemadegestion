import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Banknote } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { AppShell, StatusBadge } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardFooter, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  administrativeCash,
  administrativeCashKey,
  parseCashAmount,
} from "@/lib/cash-sessions";
import { createFinancialOperationResolver } from "@/lib/collections-form";
import { formatDateTimeAR } from "@/lib/formatters";
import { formatAmountCentsAsARS as amount } from "@/lib/money";

export function CajaAdministrativaPage() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(0);
  const [description, setDescription] = useState("");
  const [expenseAmount, setExpenseAmount] = useState("");
  const [resolveOperation, setResolveOperation] = useState(
    createFinancialOperationResolver,
  );
  const cash = useQuery({
    queryKey: [...administrativeCashKey, page],
    queryFn: () => administrativeCash.list(page),
    refetchInterval: 15_000,
  });
  const expense = useMutation({
    mutationFn: administrativeCash.expense,
    onSuccess: async () => {
      setDescription("");
      setExpenseAmount("");
      setPage(0);
      setResolveOperation(() => createFinancialOperationResolver());
      toast.success("Egreso registrado.");
      await queryClient.invalidateQueries({ queryKey: administrativeCashKey });
    },
    onError: async (error) => {
      toast.error(error.message);
      await queryClient.invalidateQueries({ queryKey: administrativeCashKey });
    },
  });
  const data = cash.data;
  const cents = parseCashAmount(expenseAmount);
  const concept = description.trim();
  const insufficient =
    data !== undefined && cents !== null && cents > data.balanceAmountCents;

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (
      !concept ||
      cents === null ||
      cents <= 0 ||
      insufficient ||
      expense.isPending ||
      cash.isError
    )
      return;
    const payload = { description: concept, amountCents: cents };
    expense.mutate({ ...payload, operationId: resolveOperation(payload) });
  };

  return (
    <AppShell title="Caja administrativa" subtitle="Tesorería">
      {cash.isPending && (
        <Card
          className="app-card-body text-sm text-muted-foreground"
          role="status"
        >
          Cargando caja administrativa…
        </Card>
      )}
      {cash.isError && (
        <Card
          className="app-card-body flex-row items-center justify-between gap-3 text-sm"
          role="alert"
        >
          <p>No se pudo consultar la caja administrativa.</p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void cash.refetch()}
          >
            Reintentar
          </Button>
        </Card>
      )}
      {data && (
        <>
          <div className="grid gap-5 lg:grid-cols-2">
            <Card metricColor="indigo">
              <CardHeader title="Saldo disponible" />
              <CardBody className="space-y-4">
                <p className="text-3xl font-semibold tabular-nums">
                  {amount(data.balanceAmountCents)}
                </p>
                <dl className="grid grid-cols-2 gap-3 border-t pt-4 text-sm">
                  <div>
                    <dt className="text-muted-foreground">
                      Transferencias recibidas
                    </dt>
                    <dd className="mt-1 font-medium tabular-nums">
                      {amount(data.incomeAmountCents)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">
                      Egresos registrados
                    </dt>
                    <dd className="mt-1 font-medium tabular-nums">
                      {amount(data.expenseAmountCents)}
                    </dd>
                  </div>
                </dl>
              </CardBody>
            </Card>

            <Card>
              <CardHeader title="Registrar egreso" />
              <CardBody>
                <form
                  aria-label="Registrar egreso"
                  onSubmit={submit}
                  className="space-y-3"
                >
                  <div className="space-y-1.5">
                    <Label htmlFor="admin-cash-concept">Concepto</Label>
                    <Input
                      id="admin-cash-concept"
                      placeholder="Pago a proveedor o servicio"
                      maxLength={200}
                      value={description}
                      onChange={(event) => setDescription(event.target.value)}
                      required
                      disabled={expense.isPending}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="admin-cash-amount">Importe</Label>
                    <Input
                      id="admin-cash-amount"
                      placeholder="0,00"
                      inputMode="decimal"
                      value={expenseAmount}
                      onChange={(event) => setExpenseAmount(event.target.value)}
                      required
                      disabled={expense.isPending}
                      aria-invalid={insufficient || undefined}
                      aria-describedby={
                        insufficient ? "admin-cash-balance-error" : undefined
                      }
                    />
                  </div>
                  {insufficient && (
                    <p
                      className="text-sm text-destructive"
                      id="admin-cash-balance-error"
                    >
                      El importe supera el saldo disponible.
                    </p>
                  )}
                  <Button
                    type="submit"
                    disabled={
                      !concept ||
                      cents === null ||
                      cents <= 0 ||
                      insufficient ||
                      expense.isPending ||
                      cash.isError
                    }
                  >
                    <Banknote aria-hidden="true" />{" "}
                    {expense.isPending ? "Guardando…" : "Guardar egreso"}
                  </Button>
                </form>
              </CardBody>
            </Card>
          </div>

          <Card>
            <CardHeader title="Historial de movimientos" />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead className="border-y text-left">
                  <tr>
                    <th scope="col" className="px-3 py-2 font-medium">
                      Fecha
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium">
                      Movimiento
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium">
                      Concepto
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-2 text-right font-medium"
                    >
                      Importe
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {data.history.map((movement) => {
                    const isTransfer = movement.kind === "Transfer";
                    return (
                      <tr key={movement.id}>
                        <td className="px-3 py-3 whitespace-nowrap">
                          {formatDateTimeAR(movement.createdAt)}
                        </td>
                        <td className="px-3 py-3">
                          <StatusBadge tone={isTransfer ? "success" : "muted"}>
                            {isTransfer ? "Transferencia" : "Egreso"}
                          </StatusBadge>
                        </td>
                        <td className="px-3 py-3 break-words">
                          {movement.description}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap text-right font-medium tabular-nums">
                          {isTransfer ? "+" : "−"}
                          {amount(movement.amountCents)}
                        </td>
                      </tr>
                    );
                  })}
                  {data.history.length === 0 && (
                    <tr>
                      <td
                        colSpan={4}
                        className="px-3 py-8 text-center text-muted-foreground"
                      >
                        Todavía no hay movimientos en la caja administrativa.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {(page > 0 || data.hasMore) && (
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
        </>
      )}
    </AppShell>
  );
}
