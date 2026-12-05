import { useDeferredValue, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Plus, Search, Trash2 } from "lucide-react";
import { SaleCustomerCombobox } from "@/components/sale-customer-combobox";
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
import { parseCashAmount } from "@/lib/cash-sessions";
import type { Product } from "@/lib/contracts";
import { formatAmountCentsAsARS as amount } from "@/lib/money";
import { stockRepository } from "@/lib/repositories/stock-repository";
import { salesOrders, type SalesOrder } from "@/lib/sales-orders";

type Line = { product: Product; qty: number };

export function NewSalesOrderDialog({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: (order: SalesOrder) => void;
}) {
  const [customer, setCustomer] = useState({ id: "", name: "", phone: "" });
  const [search, setSearch] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [deposit, setDeposit] = useState("");
  const [paymentMethodId, setPaymentMethodId] = useState("");
  const [notes, setNotes] = useState("");
  const [pickupDate, setPickupDate] = useState("");
  const [operationId] = useState(() => crypto.randomUUID());
  const searchTerm = useDeferredValue(search.trim().toLocaleLowerCase("es-AR"));
  const stock = useQuery({
    queryKey: ["stock", "products"],
    queryFn: () => stockRepository.getPhysicalStock(),
  });
  const candidates =
    stock.data
      ?.filter(
        (product) =>
          !product.archived &&
          product.saleEnabled !== false &&
          !product.isFilmPack &&
          !product.requiresCutModel &&
          (product.availableStock ?? 0) > 0 &&
          (product.name.toLocaleLowerCase("es-AR").includes(searchTerm) ||
            product.barcode.toLocaleLowerCase("es-AR").includes(searchTerm)),
      )
      .slice(0, 8) ?? [];
  const cart = {
    customerId: customer.id,
    items: lines.map(({ product, qty }) => ({ productId: product.id, qty })),
  };
  const validCart = Boolean(
    customer.id &&
    lines.length &&
    lines.every(
      (line) =>
        Number.isSafeInteger(line.qty) &&
        line.qty > 0 &&
        line.qty <= (line.product.availableStock ?? 0),
    ),
  );
  const quote = useQuery({
    queryKey: ["sales-orders", "quote", cart],
    queryFn: () => salesOrders.quote(cart),
    enabled: validCart,
    retry: false,
  });
  const subtotal = quote.data?.totalAmountCents;
  const depositAmountCents = parseCashAmount(deposit);
  const validDeposit =
    subtotal !== undefined &&
    depositAmountCents !== null &&
    depositAmountCents > 0 &&
    depositAmountCents <= subtotal;
  const save = useMutation({
    mutationFn: salesOrders.create,
    onSuccess: onSaved,
    onError: () => {
      void quote.refetch();
    },
  });

  function add(product: Product) {
    const existing = lines.find((line) => line.product.id === product.id);
    if (!existing) setLines([...lines, { product, qty: 1 }]);
    else if (existing.qty < (product.availableStock ?? 0))
      setLines(
        lines.map((line) =>
          line === existing ? { product, qty: existing.qty + 1 } : line,
        ),
      );
    setSearch("");
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !save.isPending) onClose();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Nuevo pedido</DialogTitle>
          <DialogDescription>
            Reservá productos disponibles y registrá la seña recibida.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (
              !validCart ||
              !quote.data ||
              !validDeposit ||
              !paymentMethodId ||
              save.isPending
            )
              return;
            save.mutate({
              ...cart,
              depositAmountCents,
              paymentMethodId,
              notes,
              pickupDate: pickupDate || undefined,
              operationId,
              expectedPricingFingerprint: quote.data.fingerprint,
            });
          }}
        >
          <fieldset disabled={save.isPending} className="min-w-0 space-y-4">
            <SaleCustomerCombobox
              customerId={customer.id}
              name={customer.name}
              phone={customer.phone}
              required
              onSelect={(id, name, phone) => setCustomer({ id, name, phone })}
            />
            <div className="space-y-2">
              <Label htmlFor="order-product-search">Agregar productos</Label>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  id="order-product-search"
                  className="pl-9"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Nombre o código"
                />
              </div>
              {stock.isPending && (
                <p className="text-sm text-muted-foreground">Cargando stock…</p>
              )}
              {stock.isError && (
                <p className="text-sm text-destructive" role="alert">
                  No se pudo consultar el stock.
                </p>
              )}
              {!stock.isPending && !stock.isError && !candidates.length && (
                <p className="text-sm text-muted-foreground">
                  No hay productos disponibles para esta búsqueda.
                </p>
              )}
              {candidates.length > 0 && (
                <ul className="max-h-36 divide-y overflow-y-auto rounded-md border">
                  {candidates.map((product) => {
                    const qty =
                      lines.find((line) => line.product.id === product.id)
                        ?.qty ?? 0;
                    return (
                      <li key={product.id}>
                        <button
                          type="button"
                          disabled={qty >= (product.availableStock ?? 0)}
                          onClick={() => add(product)}
                          className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted disabled:opacity-50"
                        >
                          <Plus
                            className="size-4 shrink-0"
                            aria-hidden="true"
                          />
                          <span className="flex-1">{product.name}</span>
                          <span className="whitespace-nowrap text-muted-foreground">
                            {product.availableStock} disp.
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
            {lines.length > 0 && (
              <ul className="divide-y rounded-md border">
                {lines.map((line) => {
                  const priced = quote.data?.items.find(
                    (item) => item.productId === line.product.id,
                  );
                  return (
                    <li
                      key={line.product.id}
                      className="flex items-center gap-2 px-3 py-2 text-sm"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="break-words">{line.product.name}</p>
                        {priced && (
                          <p className="text-xs text-muted-foreground">
                            {amount(priced.unitPriceAmountCents)} c/u
                          </p>
                        )}
                      </div>
                      <Input
                        type="number"
                        min={1}
                        max={line.product.availableStock}
                        step={1}
                        className="w-20"
                        aria-label={`Cantidad de ${line.product.name}`}
                        value={line.qty || ""}
                        onChange={(event) => {
                          const qty = Number(event.target.value);
                          setLines(
                            lines.map((item) =>
                              item === line ? { ...item, qty } : item,
                            ),
                          );
                        }}
                      />
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={`Quitar ${line.product.name}`}
                        onClick={() =>
                          setLines(lines.filter((item) => item !== line))
                        }
                      >
                        <Trash2 aria-hidden="true" />
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
            {quote.isError && (
              <p className="text-sm text-destructive" role="alert">
                {quote.error.message}
              </p>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="order-deposit">Seña recibida ($)</Label>
                <Input
                  id="order-deposit"
                  inputMode="decimal"
                  autoComplete="off"
                  required
                  value={deposit}
                  onChange={(event) => setDeposit(event.target.value)}
                />
              </div>
              <SalesOrderPaymentSelect
                value={paymentMethodId}
                onChange={setPaymentMethodId}
                disabled={save.isPending}
              />
            </div>
            {subtotal !== undefined && (
              <div
                className="flex flex-wrap justify-between gap-2 rounded-md bg-muted px-3 py-2 text-sm"
                aria-live="polite"
              >
                <span>
                  Total con IVA (21%) <strong>{amount(subtotal)}</strong>
                </span>
                {validDeposit && (
                  <span>
                    Saldo pendiente{" "}
                    <strong>{amount(subtotal - depositAmountCents)}</strong>
                  </span>
                )}
                {deposit && !validDeposit && (
                  <span className="text-destructive">
                    Ingresá una seña mayor a $0 y hasta el total.
                  </span>
                )}
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="order-pickup-date">
                Fecha de retiro (opcional)
              </Label>
              <Input
                id="order-pickup-date"
                type="date"
                value={pickupDate}
                onChange={(event) => setPickupDate(event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="order-notes">Observaciones (opcional)</Label>
              <Textarea
                id="order-notes"
                maxLength={500}
                rows={2}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
              />
            </div>
          </fieldset>
          {save.isError && (
            <p className="text-sm text-destructive" role="alert">
              {save.error.message}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={save.isPending}
              onClick={onClose}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={
                !validCart ||
                !quote.data ||
                quote.isFetching ||
                !validDeposit ||
                !paymentMethodId ||
                save.isPending
              }
            >
              {save.isPending ? "Guardando…" : "Guardar pedido"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
