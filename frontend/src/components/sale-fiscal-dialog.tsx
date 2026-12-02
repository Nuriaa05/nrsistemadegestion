import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  billing,
  fiscalEnvironmentLabel,
  fiscalStatusLabel,
  type FiscalDocument,
  type FiscalRecipient,
  type SaleBillingStatus,
} from "@/lib/billing";
import type { Sale } from "@/lib/contracts";
import { formatARS } from "@/lib/formatters";

const amount = (cents: number) => formatARS(cents / 100);
const dateAr = (date: string) => date.split("-").reverse().join("/");
const selectStyle = "h-9 rounded-md border bg-background px-2 text-sm";

function InvoiceReview({
  details,
  previous,
  busy,
  submit,
}: {
  details: SaleBillingStatus;
  previous?: FiscalDocument;
  busy: boolean;
  submit: (recipient: FiscalRecipient) => void;
}) {
  const initial = previous?.snapshot.recipient;
  const [condition, setCondition] = useState(initial?.vatCondition ?? 5);
  const [documentType, setDocumentType] = useState(initial?.documentType ?? 99);
  const requiresId = details.requiresRecipientId;
  const type =
    condition !== 5
      ? 80
      : requiresId && documentType === 99
        ? 96
        : documentType;
  const identified = type !== 99;
  const conditions = useQuery({
    queryKey: ["billing", "recipient-conditions", details.environment],
    queryFn: billing.conditions,
    retry: false,
  });
  const valid = conditions.data?.some(({ id }) => id === condition);
  function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    submit({
      vatCondition: condition,
      documentType: type,
      documentNumber: identified ? String(data.get("number") ?? "") : "0",
      name: identified ? String(data.get("name") ?? "") : undefined,
      address: identified ? String(data.get("address") ?? "") : undefined,
    });
  }
  return (
    <form onSubmit={confirm} className="space-y-4">
      <div className="rounded-md border p-3 text-sm">
        <p className="font-semibold">{details.issuer?.name}</p>
        <p className="text-muted-foreground">
          CUIT {details.issuer?.cuit} · Punto de venta{" "}
          {String(details.issuer?.pointOfSale).padStart(5, "0")} ·{" "}
          {dateAr(details.date)}
        </p>
        <div className="mt-3 space-y-1 border-t pt-2">
          {details.lines.map((line, index) => (
            <div className="flex justify-between gap-2" key={index}>
              <span>
                {line.qty} × {line.productName}
              </span>
              <span className="shrink-0">
                {amount(line.lineTotalAmountCents)}
              </span>
            </div>
          ))}
          {(details.discountAmountCents > 0 ||
            details.surchargeAmountCents > 0) && (
            <div className="flex justify-between gap-2">
              <span>Subtotal</span>
              <span>{amount(details.subtotalAmountCents)}</span>
            </div>
          )}
          {details.discountAmountCents > 0 && (
            <div className="flex justify-between gap-2">
              <span>Descuento</span>
              <span>{amount(-details.discountAmountCents)}</span>
            </div>
          )}
          {details.surchargeAmountCents > 0 && (
            <div className="flex justify-between gap-2">
              <span>Recargo</span>
              <span>{amount(details.surchargeAmountCents)}</span>
            </div>
          )}
          <div className="flex justify-between gap-2 border-t pt-1 font-semibold">
            <span>Total</span>
            <span>{amount(details.totalAmountCents)}</span>
          </div>
        </div>
      </div>
      {conditions.isPending && (
        <p className="text-sm text-muted-foreground">
          Consultando condiciones de IVA…
        </p>
      )}
      {conditions.error && (
        <div className="space-y-2 text-sm" role="alert">
          <p className="text-destructive">{conditions.error.message}</p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void conditions.refetch()}
          >
            Volver a consultar
          </Button>
        </div>
      )}
      {conditions.data && (
        <fieldset className="grid gap-3 sm:grid-cols-2" disabled={busy}>
          <div className="grid gap-2">
            <Label htmlFor="fiscal-recipient-condition">
              Condición frente al IVA
            </Label>
            <select
              id="fiscal-recipient-condition"
              className={selectStyle}
              value={valid ? condition : ""}
              onChange={(event) => setCondition(Number(event.target.value))}
              required
            >
              {!valid && <option value="">Seleccioná una condición</option>}
              {conditions.data.map((entry) => (
                <option value={entry.id} key={entry.id}>
                  {entry.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="fiscal-recipient-doc">Tipo de documento</Label>
            <select
              id="fiscal-recipient-doc"
              className={selectStyle}
              value={type}
              onChange={(event) => setDocumentType(Number(event.target.value))}
              required
            >
              {condition === 5 && !requiresId && (
                <option value={99}>Sin identificar</option>
              )}
              <option value={80}>CUIT</option>
              {condition === 5 && (
                <>
                  <option value={96}>DNI</option>
                  <option value={86}>CUIL</option>
                  <option value={87}>CDI</option>
                </>
              )}
            </select>
          </div>
          {identified && (
            <>
              <div className="grid gap-2">
                <Label htmlFor="fiscal-recipient-number">
                  Número de documento
                </Label>
                <Input
                  id="fiscal-recipient-number"
                  name="number"
                  inputMode="numeric"
                  maxLength={16}
                  required
                  defaultValue={
                    initial?.documentNumber !== "0"
                      ? initial?.documentNumber
                      : undefined
                  }
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="fiscal-recipient-name">
                  Nombre o razón social
                </Label>
                <Input
                  id="fiscal-recipient-name"
                  name="name"
                  maxLength={150}
                  required
                  defaultValue={
                    initial?.documentType !== 99
                      ? (initial?.name ?? details.customerName ?? "")
                      : (details.customerName ?? "")
                  }
                />
              </div>
              <div className="grid gap-2 sm:col-span-2">
                <Label htmlFor="fiscal-recipient-address">Domicilio</Label>
                <Input
                  id="fiscal-recipient-address"
                  name="address"
                  maxLength={230}
                  required
                  defaultValue={initial?.address}
                />
              </div>
            </>
          )}
        </fieldset>
      )}
      <div className="flex justify-end">
        <Button type="submit" disabled={busy || !valid}>
          {busy ? "Enviando…" : "Emitir factura C"}
        </Button>
      </div>
    </form>
  );
}

function DocumentEntry({
  document,
  canFinish,
  busy,
  reconcile,
}: {
  document: FiscalDocument;
  canFinish: boolean;
  busy: boolean;
  reconcile: () => void;
}) {
  return (
    <div className="space-y-2 rounded-md border p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">
          {document.type === 11 ? "Factura C" : "Nota de crédito C"}{" "}
          {document.number}
        </p>
        <span className="text-muted-foreground">
          {fiscalEnvironmentLabel[document.environment]} ·{" "}
          {fiscalStatusLabel[document.status]}
        </span>
      </div>
      {document.message && <p role="status">{document.message}</p>}
      {document.cae && (
        <p>
          CAE {document.cae} · Vence {dateAr(document.caeExpiresAt ?? "")}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {document.status === "authorized" && (
          <Button asChild type="button" size="sm" variant="outline">
            <a
              href={billing.printUrl(document.id)}
              target="_blank"
              rel="noopener noreferrer"
            >
              Ver para imprimir
            </a>
          </Button>
        )}
        {(document.status === "pending" || canFinish) && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={reconcile}
          >
            {canFinish ? "Completar anulación" : "Verificar con ARCA"}
          </Button>
        )}
      </div>
    </div>
  );
}

export function SaleFiscalDialog({
  sale,
  close,
}: {
  sale: Sale;
  close: () => void;
}) {
  const client = useQueryClient();
  const [reason, setReason] = useState("");
  const status = useQuery({
    queryKey: ["billing", "sale", sale.id],
    queryFn: () => billing.sale(sale.id),
    retry: false,
  });
  const action = useMutation({
    mutationFn: (run: () => Promise<FiscalDocument>) => run(),
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ["billing", "sale", sale.id] }),
        client.invalidateQueries({ queryKey: ["sales"] }),
        client.invalidateQueries({ queryKey: ["stock"] }),
        client.invalidateQueries({ queryKey: ["dashboard-summary"] }),
        client.invalidateQueries({ queryKey: ["reports"] }),
      ]);
    },
  });
  const details = status.data;
  const documents = details?.documents ?? [];
  const active = documents.filter(
    (document) => document.environment === details?.environment,
  );
  const invoice = active.find((document) => document.type === 11);
  const credit = active.find((document) => document.type === 13);
  const confirmed = details?.saleStatus === "Confirmada";
  const pending = documents.some((document) => document.status === "pending");
  const canIssue =
    details?.enabled &&
    details.issuer &&
    confirmed &&
    details.totalAmountCents > 0;
  const productionIssued = documents.some(
    (document) =>
      document.type === 11 &&
      document.environment === "production" &&
      document.status === "authorized",
  );
  const canCredit =
    canIssue &&
    invoice?.status === "authorized" &&
    (!credit || credit.status === "rejected") &&
    (!productionIssued || details?.environment === "production");

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !action.isPending) close();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Facturación de la venta {sale.number}</DialogTitle>
          <DialogDescription>
            {details
              ? `${fiscalEnvironmentLabel[details.environment]} · ${amount(details.totalAmountCents)}`
              : "Comprobantes electrónicos de ARCA"}
          </DialogDescription>
        </DialogHeader>
        {status.isPending && <p className="text-sm">Cargando facturación…</p>}
        {status.error && (
          <p className="text-sm text-destructive" role="alert">
            {status.error.message}
          </p>
        )}
        {details && (
          <div className="space-y-3">
            {documents.map((document) => (
              <DocumentEntry
                key={document.id}
                document={document}
                busy={action.isPending}
                canFinish={
                  confirmed &&
                  document.type === 13 &&
                  document.status === "authorized"
                }
                reconcile={() =>
                  action.mutate(() => billing.reconcile(document.id))
                }
              />
            ))}
            {!details.enabled && (
              <p className="text-sm text-muted-foreground">
                Habilitá la emisión en Configuración → Facturación.
              </p>
            )}
            {confirmed && details.totalAmountCents <= 0 && (
              <p className="text-sm">
                La factura tiene que tener un total mayor a cero.
              </p>
            )}
            {canIssue &&
              (!invoice || invoice.status === "rejected") &&
              !pending && (
                <InvoiceReview
                  key={invoice?.id ?? sale.id}
                  details={details}
                  previous={invoice}
                  busy={action.isPending}
                  submit={(recipient) =>
                    action.mutate(() =>
                      billing.issue(
                        sale.id,
                        crypto.randomUUID(),
                        details.environment,
                        details.date,
                        recipient,
                      ),
                    )
                  }
                />
              )}
            {canCredit && !pending && (
              <form
                className="space-y-3 border-t pt-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  action.mutate(() =>
                    billing.credit(
                      sale.id,
                      crypto.randomUUID(),
                      details.environment,
                      details.date,
                      reason,
                    ),
                  );
                }}
              >
                <p className="text-sm">
                  La nota de crédito por {amount(details.totalAmountCents)} está
                  asociada a la factura {invoice?.number}. La venta se anulará
                  cuando ARCA la autorice.
                </p>
                <div className="grid gap-2">
                  <Label htmlFor="fiscal-credit-reason">
                    Motivo de anulación
                  </Label>
                  <Textarea
                    id="fiscal-credit-reason"
                    value={reason}
                    maxLength={300}
                    rows={2}
                    required
                    onChange={(event) => setReason(event.target.value)}
                  />
                </div>
                <Button
                  type="submit"
                  variant="destructive"
                  disabled={action.isPending || !reason.trim()}
                >
                  {action.isPending ? "Enviando…" : "Emitir nota de crédito C"}
                </Button>
              </form>
            )}
          </div>
        )}
        {action.error && (
          <p className="text-sm text-destructive" role="alert">
            {action.error.message}
          </p>
        )}
        {action.data?.cancellationPending && (
          <p className="text-sm" role="status">
            ARCA autorizó la nota. Completá la anulación en este comprobante.
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
