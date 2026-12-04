import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { SaleCustomerCombobox } from "@/components/sale-customer-combobox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getMutationErrorMessage } from "@/lib/mutation-errors";
import { collectionsRepository } from "@/lib/repositories/collections-repository";

export function SaleCustomerFields({
  customerId,
  name,
  phone,
  required,
  wholesaleEnabled = false,
  onSelect,
  onDetailsChange,
}: {
  customerId: string;
  name: string;
  phone: string;
  required: boolean;
  wholesaleEnabled?: boolean;
  onSelect: (id: string, name: string, phone: string) => void;
  onDetailsChange: (name: string, phone: string) => void;
}) {
  return (
    <section
      className="space-y-3"
      aria-labelledby={required ? "sale-customer-title" : undefined}
    >
      {(required || wholesaleEnabled) && (
        <div>
          {required && (
            <h3 id="sale-customer-title" className="text-sm font-medium">
              Cliente · obligatorio
            </h3>
          )}
          <p className="text-xs text-muted-foreground">
            {required
              ? "Seleccioná o creá el cliente al que se le cobrarán las cuotas."
              : "Elegí un cliente para aplicar su lista de precios. Consumidor final usa General."}
          </p>
        </div>
      )}
      <SaleCustomerCombobox
        customerId={customerId}
        name={name}
        phone={phone}
        required={required}
        onSelect={onSelect}
      />
      {customerId && phone && !name.trim() ? (
        <CompleteCustomerName
          key={customerId}
          customerId={customerId}
          phone={phone}
          onSaved={onSelect}
        />
      ) : null}
      {!customerId && !required ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="sale-customer-name">Nombre del cliente</Label>
            <Input
              id="sale-customer-name"
              name="customerName"
              autoComplete="name"
              maxLength={100}
              value={name}
              onChange={(event) => onDetailsChange(event.target.value, phone)}
              placeholder="Opcional, para el comprobante"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sale-customer-phone">Celular del cliente</Label>
            <Input
              id="sale-customer-phone"
              name="customerPhone"
              type="tel"
              autoComplete="tel"
              maxLength={40}
              value={phone}
              onChange={(event) => onDetailsChange(name, event.target.value)}
              placeholder="Opcional"
            />
          </div>
        </div>
      ) : null}
    </section>
  );
}

function CompleteCustomerName({
  customerId,
  phone,
  onSaved,
}: {
  customerId: string;
  phone: string;
  onSaved: (id: string, name: string, phone: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const name = draft.trim();
  const client = useQueryClient();
  const saveName = useMutation({
    mutationFn: (name: string) =>
      collectionsRepository.saveCustomer({ id: customerId, name }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["customers"] });
      void client.invalidateQueries({
        queryKey: ["reports", "customer-purchases-list"],
      });
    },
    onError: (error) =>
      toast.error(
        getMutationErrorMessage(error, "No se pudo guardar el nombre."),
      ),
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (saveName.isPending) return;
        if (nextOpen) setDraft("");
        setOpen(nextOpen);
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm">
          Completar nombre
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Completar nombre</DialogTitle>
          <DialogDescription>
            El nombre se guardará en la ficha del celular {phone}.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!name || saveName.isPending) return;
            saveName.mutate(name, {
              onSuccess: (customer) => {
                setOpen(false);
                onSaved(customer.id, customer.name, customer.phone ?? "");
                toast.success("Nombre guardado.");
              },
            });
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="complete-sale-customer-name">Nombre</Label>
            <Input
              id="complete-sale-customer-name"
              autoComplete="name"
              maxLength={100}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              disabled={saveName.isPending}
              required
            />
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button
                type="button"
                variant="outline"
                disabled={saveName.isPending}
              >
                Cancelar
              </Button>
            </DialogClose>
            <Button type="submit" disabled={!name || saveName.isPending}>
              {saveName.isPending ? "Guardando…" : "Guardar nombre"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
