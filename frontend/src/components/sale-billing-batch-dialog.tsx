import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  fiscalEnvironmentLabel,
  fiscalStatusLabel,
  issueSelectedInvoices,
  type BatchInvoiceResult,
  type BillingSettings,
} from "@/lib/billing";
import type { Sale } from "@/lib/contracts";
import { formatARS } from "@/lib/formatters";

const outcomeLabel: Record<BatchInvoiceResult["status"], string> = {
  ...fiscalStatusLabel,
  failed: "Error de emisión",
  "not-issued": "Sin enviar",
};

export function SaleBillingBatchDialog({
  sales,
  review,
  close,
}: {
  sales: Sale[];
  review: BillingSettings;
  close: () => void;
}) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: () =>
      issueSelectedInvoices(
        sales.map((sale) => sale.id),
        review,
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["sales"] });
      void queryClient.invalidateQueries({ queryKey: ["billing", "sale"] });
    },
  });
  const outcomes = new Map(
    mutation.data?.map((result) => [result.saleId, result]),
  );
  const issued = mutation.data?.filter(
    ({ status }) => status === "authorized",
  ).length;
  const issuer = review.profiles[review.environment]?.issuer;
  const date = review.issueDate.split("-").reverse().join("/");

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !mutation.isPending) close();
      }}
    >
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Facturación masiva</DialogTitle>
          <DialogDescription>
            {fiscalEnvironmentLabel[review.environment]} · {date}
            {issuer &&
              ` · Punto de venta ${String(issuer.pointOfSale).padStart(5, "0")}`}
          </DialogDescription>
        </DialogHeader>
        {!mutation.data && (
          <p className="text-sm">
            Se enviará una Factura C por venta a Consumidor Final sin
            identificar. Si una venta necesita datos fiscales del cliente,
            facturala desde su menú individual.
          </p>
        )}
        <div className="max-h-[45vh] overflow-y-auto rounded-md border">
          <ul className="divide-y">
            {sales.map((sale) => {
              const outcome = outcomes.get(sale.id);
              return (
                <li
                  key={sale.id}
                  className="flex justify-between gap-3 px-3 py-2 text-sm"
                >
                  <div className="min-w-0">
                    <p className="font-medium">Venta {sale.number}</p>
                    <p className="break-words text-muted-foreground">
                      {sale.customerName || "Sin cliente registrado"}
                    </p>
                    {outcome?.message && (
                      <p className="break-words text-muted-foreground">
                        {outcome.message}
                      </p>
                    )}
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="tabular-nums">{formatARS(sale.total)}</p>
                    {outcome && (
                      <p className="text-xs text-muted-foreground">
                        {outcomeLabel[outcome.status]}
                        {outcome.number && ` · ${outcome.number}`}
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
        {mutation.isPending && (
          <p role="status" className="text-sm">
            Emitiendo facturas de a una…
          </p>
        )}
        {issued !== undefined && (
          <div className="space-y-1 text-sm" role="status">
            <p className="font-medium">
              {issued} de {sales.length} facturas autorizadas.
            </p>
            {mutation.data?.some(
              ({ status }) => status === "pending" || status === "failed",
            ) && (
              <p>
                Revisá la facturación de la venta donde se detuvo el lote antes
                de continuar.
              </p>
            )}
          </div>
        )}
        <DialogFooter>
          <Button
            variant="outline"
            disabled={mutation.isPending}
            onClick={close}
          >
            {mutation.data ? "Cerrar" : "Cancelar"}
          </Button>
          {!mutation.data && (
            <Button
              disabled={mutation.isPending}
              onClick={() => mutation.mutate()}
            >
              {mutation.isPending
                ? "Emitiendo…"
                : `Emitir ${sales.length} ${sales.length === 1 ? "factura" : "facturas"}`}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
