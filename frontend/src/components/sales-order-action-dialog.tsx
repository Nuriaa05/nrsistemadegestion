import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { SalesOrderPaymentSelect } from "@/components/sales-order-payment-select";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatAmountCentsAsARS as amount } from "@/lib/money";
import { salesOrders, type SalesOrder } from "@/lib/sales-orders";

export type SalesOrderAction = "complete" | "cancel" | "refund" | "pickup";

export function SalesOrderActionDialog({
  action,
  order,
  onClose,
  onSaved,
}: {
  action: SalesOrderAction;
  order: SalesOrder;
  onClose: () => void;
  onSaved: (order: SalesOrder & { automaticBilling?: string }) => void;
}) {
  const [paymentMethodId, setPaymentMethodId] = useState("");
  const [reason, setReason] = useState("");
  const [pickupDate, setPickupDate] = useState(order.pickupDate ?? "");
  const save = useMutation({
    mutationFn: () => {
      if (action === "pickup")
        return salesOrders.updatePickupDate(order.id, pickupDate || null);
      if (action === "cancel")
        return salesOrders.cancel(order.id, reason.trim());
      if (action === "refund")
        return salesOrders.refund(order.id, paymentMethodId);
      return salesOrders.complete(order.id, paymentMethodId || undefined);
    },
    onSuccess: onSaved,
  });
  const askPayment =
    action === "refund" ||
    (action === "complete" && order.balanceAmountCents > 0);
  const disabled =
    save.isPending ||
    (askPayment && !paymentMethodId) ||
    (action === "cancel" && !reason.trim());
  const title = {
    complete: "Entregar pedido",
    cancel: "Anular pedido",
    refund: "Registrar devolución",
    pickup: "Cambiar fecha de retiro",
  }[action];
  const description = {
    complete:
      order.balanceAmountCents > 0
        ? `Cobrá el saldo de ${amount(order.balanceAmountCents)} para registrar la entrega y generar la venta.`
        : "El pedido ya está pagado. Confirmá la entrega para generar la venta.",
    cancel:
      "Se liberarán los productos reservados. Podés registrar la devolución cuando entregues la seña.",
    pickup: "Podés dejar la fecha vacía. El pedido conserva su reserva.",
    refund: `Confirmá cuando hayas devuelto los ${amount(order.depositAmountCents)} de la seña.`,
  }[action];

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !save.isPending) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {title} PED-{order.number}
          </DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!disabled) save.mutate();
          }}
        >
          {askPayment && (
            <SalesOrderPaymentSelect
              value={paymentMethodId}
              onChange={setPaymentMethodId}
              disabled={save.isPending}
            />
          )}
          {action === "pickup" && (
            <div className="space-y-1.5">
              <Label htmlFor="pickup-date">Fecha de retiro</Label>
              <Input
                id="pickup-date"
                type="date"
                value={pickupDate}
                disabled={save.isPending}
                onChange={(event) => setPickupDate(event.target.value)}
              />
            </div>
          )}
          {action === "cancel" && (
            <div className="space-y-1.5">
              <Label htmlFor="cancel-order-reason">Motivo de anulación</Label>
              <Textarea
                id="cancel-order-reason"
                value={reason}
                required
                maxLength={500}
                disabled={save.isPending}
                onChange={(event) => setReason(event.target.value)}
              />
            </div>
          )}
          {save.isError && (
            <p className="text-sm text-destructive" role="alert">
              {save.error.message}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={save.isPending}
            >
              Volver
            </Button>
            <Button
              type="submit"
              disabled={disabled}
              variant={action === "cancel" ? "destructive" : "default"}
            >
              {save.isPending
                ? "Guardando…"
                : action === "pickup"
                  ? "Guardar fecha"
                  : title}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
