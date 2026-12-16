import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Plus, Search, Trash2 } from "lucide-react";
import { ProductCatalogDialog } from "@/components/product-catalog-dialog";
import { SaleCustomerCombobox } from "@/components/sale-customer-combobox";
import { SalesOrderPaymentSelect } from "@/components/sales-order-payment-select";
import { ShippingFields } from "@/components/shipping-fields";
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
import type { ShippingDetails } from "@/lib/customer-details";
import { formatAmountCentsAsARS as amount } from "@/lib/money";
import { priceListsRepository } from "@/lib/repositories/price-lists-repository";
import { stockRepository } from "@/lib/repositories/stock-repository";
import { filterSaleCatalogItems } from "@/lib/sale-cart";
import { getResolvedItemPrice } from "@/lib/sale-wholesale";
import { salesOrders, type SalesOrder } from "@/lib/sales-orders";
import { useProductCatalog } from "@/lib/use-product-catalog";

type Line = { product: Product; qty: number };
type OrderCustomer = {
  id: string;
  name: string;
  phone: string;
  shipping: ShippingDetails;
};
const SEARCH_PREVIEW_LIMIT = 8;

export function NewSalesOrderDialog({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: (order: SalesOrder) => void;
}) {
  const [customer, setCustomer] = useState<OrderCustomer>({
    id: "",
    name: "",
    phone: "",
    shipping: {},
  });
  const [search, setSearch] = useState("");
  const [catalogOpen, setCatalogOpen] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [deposit, setDeposit] = useState("");
  const [paymentMethodId, setPaymentMethodId] = useState("");
  const [notes, setNotes] = useState("");
  const [pickupDate, setPickupDate] = useState("");
  const [operationId] = useState(() => crypto.randomUUID());
  const stock = useQuery({
    queryKey: ["stock", "products"],
    queryFn: () => stockRepository.getPhysicalStock(),
  });
  const candidates = useMemo(() => {
    const selected = new Map(
      lines.map(({ product, qty }) => [product.id, qty]),
    );
    return (stock.data ?? []).filter(
      (product) =>
        !product.archived &&
        product.saleEnabled !== false &&
        !product.isFilmPack &&
        !product.requiresCutModel &&
        (product.availableStock ?? 0) >
          Math.max(0, selected.get(product.id) ?? 0),
    );
  }, [lines, stock.data]);
  const directMatches = useMemo(
    () => filterSaleCatalogItems(candidates, search),
    [candidates, search],
  );
  const catalog = useProductCatalog(candidates, catalogOpen);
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
  const visibleCatalogItems = catalog.dialogProps.items;
  const catalogPricing = {
    customerId: customer.id || undefined,
    items: (validCart ? cart.items : []).map(({ productId, qty }) => ({
      itemType: "Product" as const,
      itemId: productId,
      qty,
    })),
    catalogItems: visibleCatalogItems.map(({ itemType, id }) => ({
      itemType,
      itemId: id,
    })),
  };
  const catalogPrices = useQuery({
    queryKey: ["sale-catalog-prices", catalogPricing],
    queryFn: () => priceListsRepository.preview(catalogPricing),
    enabled: catalogOpen && visibleCatalogItems.length > 0,
    retry: false,
  });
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
    setLines((current) => {
      const existing = current.find((line) => line.product.id === product.id);
      const qty = Math.max(0, existing?.qty ?? 0) + 1;
      if (qty > (product.availableStock ?? 0)) return current;
      return existing
        ? current.map((line) => (line === existing ? { product, qty } : line))
        : [...current, { product, qty }];
    });
    setSearch("");
    setCatalogOpen(false);
    if (!catalogOpen) searchInput.current?.focus();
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
              shipping: customer.shipping,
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
              includeShipping
              onSelect={(id, name, phone, shipping) =>
                setCustomer((current) => ({
                  id,
                  name,
                  phone,
                  shipping: current.id === id ? current.shipping : shipping,
                }))
              }
            />
            {customer.id && (
              <ShippingFields
                value={customer.shipping}
                onChange={(shipping) =>
                  setCustomer((current) => ({ ...current, shipping }))
                }
              />
            )}
            <div className="space-y-2">
              <Label htmlFor="order-product-search">Agregar productos</Label>
              <div className="flex items-center gap-2">
                <Input
                  id="order-product-search"
                  ref={searchInput}
                  className="min-w-0 flex-1"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter" || event.nativeEvent.isComposing)
                      return;
                    event.preventDefault();
                    const product =
                      directMatches.find(
                        (item) => item.barcode === search.trim(),
                      ) ??
                      (directMatches.length === 1
                        ? directMatches[0]
                        : undefined);
                    if (product) add(product);
                  }}
                  placeholder="Nombre o código"
                  autoComplete="off"
                  disabled={!stock.isSuccess}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="shrink-0 text-accent"
                  aria-label="Buscar productos"
                  aria-haspopup="dialog"
                  aria-expanded={catalogOpen}
                  disabled={!stock.isSuccess || !candidates.length}
                  onClick={() => {
                    catalog.dialogProps.onSearchChange(search);
                    catalog.dialogProps.onCategoryChange(undefined);
                    setCatalogOpen(true);
                  }}
                >
                  <Search aria-hidden="true" />
                </Button>
              </div>
              {stock.isPending && (
                <p className="text-sm text-muted-foreground">Cargando stock…</p>
              )}
              {stock.isError && (
                <p className="text-sm text-destructive" role="alert">
                  No se pudo consultar el stock.
                </p>
              )}
              {stock.isSuccess && search.trim() && !directMatches.length && (
                <p className="text-sm text-muted-foreground" role="status">
                  No hay productos disponibles para esta búsqueda.
                </p>
              )}
              {stock.isSuccess && !search.trim() && !candidates.length && (
                <p className="text-sm text-muted-foreground">
                  No hay productos disponibles para agregar al pedido.
                </p>
              )}
              {stock.isSuccess && directMatches.length > 0 && (
                <ul className="max-h-36 divide-y overflow-y-auto rounded-md border">
                  {directMatches
                    .slice(0, SEARCH_PREVIEW_LIMIT)
                    .map((product) => (
                      <li key={product.id}>
                        <button
                          type="button"
                          onClick={() => add(product)}
                          className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted focus-visible:bg-muted"
                        >
                          <Plus
                            className="size-4 shrink-0"
                            aria-hidden="true"
                          />
                          <span className="min-w-0 flex-1 break-words">
                            {product.name}
                          </span>
                          <span className="whitespace-nowrap text-muted-foreground">
                            {product.availableStock} disp.
                          </span>
                        </button>
                      </li>
                    ))}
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
        <ProductCatalogDialog
          {...catalog.dialogProps}
          open={catalogOpen}
          onOpenChange={setCatalogOpen}
          returnFocus={() => searchInput.current?.focus()}
          onSearchSubmit={() => {
            if (catalog.submitItem) add(catalog.submitItem);
          }}
          description="Seleccioná un producto para reservarlo en el pedido."
          amountHeading="Precio c/IVA"
          getAmount={(product) =>
            getResolvedItemPrice(
              catalogPrices.data?.catalogPrices,
              product.itemType,
              product.id,
              true,
            )?.price
          }
          pricesLoading={catalogPrices.isPending}
          pricesError={catalogPrices.isError}
          onSelect={add}
        />
      </DialogContent>
    </Dialog>
  );
}
