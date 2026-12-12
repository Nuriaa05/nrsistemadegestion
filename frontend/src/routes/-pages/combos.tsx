import { Card, CardHeader } from "@/components/ui/card";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AppShell, StatusBadge } from "@/components/app-shell";
import { ProductCatalogDialog } from "@/components/product-catalog-dialog";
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
import type { Combo } from "@/lib/contracts";
import { formatARS } from "@/lib/formatters";
import { amountCentsToPesos, parsePesosToAmountCents } from "@/lib/money";
import { combosRepository, productsRepository } from "@/lib/repositories";
import { useProductCatalog } from "@/lib/use-product-catalog";
import { cn } from "@/lib/utils";
import {
  canShowLess,
  canShowMore,
  getNextVisibleCount,
  getVisibleItems,
} from "@/lib/visible-items";
import { Archive, ArchiveRestore, Pencil, Plus, Trash2 } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

const COMBOS_PREVIEW_LIMIT = 7;
const COMPONENTS_PREVIEW_LIMIT = 4;
const COMPONENT_ROW_CLASS =
  "grid grid-cols-[minmax(0,1fr)_3.75rem_5.5rem_2rem] items-center gap-1.5 sm:grid-cols-[minmax(0,1fr)_5rem_7rem_2rem] sm:gap-2";

type ComboForm = {
  id?: string;
  name: string;
  barcode: string;
  priceInput: string;
  items: Array<{ productId: string; qtyInput: string }>;
};

const EMPTY_FORM: ComboForm = {
  name: "",
  barcode: "",
  priceInput: "",
  items: [],
};

export function CombosPage() {
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const combosQuery = useQuery({
    queryKey: ["combos", "all"],
    queryFn: () => combosRepository.findAll(true),
  });
  const productsQuery = useQuery({
    queryKey: ["products", "all"],
    queryFn: () => productsRepository.findAll(true),
    enabled: dialogOpen,
  });
  const saveComboMutation = useMutation({
    mutationFn: (combo: Parameters<typeof combosRepository.save>[0]) =>
      combosRepository.save(combo),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["combos"] });
    },
  });
  const archiveComboMutation = useMutation({
    mutationFn: ({ id, archived }: { id: string; archived: boolean }) =>
      combosRepository.setArchived(id, archived),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["combos"] });
    },
  });

  const [catalogOpen, setCatalogOpen] = useState(false);
  const catalogTrigger = useRef<HTMLButtonElement>(null);
  const [form, setForm] = useState<ComboForm>(EMPTY_FORM);
  const [componentList, setComponentList] = useState<HTMLDivElement | null>(
    null,
  );
  const [componentListHeight, setComponentListHeight] = useState<number>();
  const componentCount = form.items.length;
  const hasComponentOverflow = componentCount > COMPONENTS_PREVIEW_LIMIT;
  const [visibleCombosCount, setVisibleCombosCount] =
    useState(COMBOS_PREVIEW_LIMIT);

  useLayoutEffect(() => {
    if (!hasComponentOverflow || !componentList) return;

    const visibleRows = Array.from(componentList.children).slice(
      0,
      COMPONENTS_PREVIEW_LIMIT + 1,
    );
    const updateHeight = () =>
      setComponentListHeight(
        visibleRows.reduce(
          (height, row) => height + row.getBoundingClientRect().height,
          0,
        ),
      );

    updateHeight();
    const observer = new ResizeObserver(updateHeight);
    visibleRows.forEach((row) => observer.observe(row));
    return () => observer.disconnect();
  }, [componentCount, componentList, hasComponentOverflow]);
  const products = useMemo(
    () => productsQuery.data ?? [],
    [productsQuery.data],
  );
  const activeProducts = useMemo(
    () =>
      products.filter(
        (product) =>
          !product.archived && !product.filmPackId && !product.isFilmPack,
      ),
    [products],
  );
  const catalog = useProductCatalog(activeProducts, catalogOpen);
  const combos = useMemo(() => combosQuery.data ?? [], [combosQuery.data]);
  const visibleCombos = getVisibleItems(combos, visibleCombosCount);
  const productById = useMemo(
    () => new Map(products.map((product) => [product.id, product])),
    [products],
  );
  const componentItems = form.items.map(({ productId, qtyInput }) => ({
    productId,
    qty: Number(qtyInput),
  }));
  const formProductsTotal = componentItems.reduce((total, item) => {
    const product = productById.get(item.productId);
    return isValidComponentQty(item.qty)
      ? total + (product?.price ?? 0) * item.qty
      : total;
  }, 0);
  const formPrice = parsePriceOrZero(form.priceInput);
  const formDiscount = Math.max(0, formProductsTotal - formPrice);

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setDialogOpen(true);
  };

  const openEdit = (combo: Combo) => {
    setDialogOpen(true);
    setForm({
      id: combo.id,
      name: combo.name,
      barcode: combo.barcode,
      priceInput: toPriceInput(combo.price),
      items: combo.items.map((item) => ({
        productId: item.productId,
        qtyInput: String(item.qty),
      })),
    });
  };

  const closeDialog = () => {
    setCatalogOpen(false);
    catalog.dialogProps.onCategoryChange(undefined);
    setForm(EMPTY_FORM);
    setDialogOpen(false);
  };

  const openCatalog = () => {
    catalog.dialogProps.onSearchChange("");
    setCatalogOpen(true);
  };

  const addComponent = (product: { id: string }) => {
    setForm((current) => ({
      ...current,
      items: addComponentUnit(current.items, product.id),
    }));
    setCatalogOpen(false);
  };

  const saveCombo = async () => {
    const name = form.name.trim();
    if (!name) {
      toast.error("El combo necesita un nombre.");
      return;
    }

    if (form.items.length === 0) {
      toast.error("El combo necesita al menos un producto.");
      return;
    }

    if (componentItems.some(({ qty }) => !isValidComponentQty(qty))) {
      toast.error(
        "Ingresá una cantidad entera mayor a cero para cada producto.",
      );
      return;
    }

    let price: number;
    try {
      price = amountCentsToPesos(parsePesosToAmountCents(form.priceInput));
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "El precio no es válido.",
      );
      return;
    }

    if (price <= 0) {
      toast.error("El precio del combo debe ser mayor a cero.");
      return;
    }

    try {
      await saveComboMutation.mutateAsync({
        id: form.id,
        name,
        barcode: form.barcode,
        price,
        items: componentItems,
      });
      toast.success(form.id ? "Combo actualizado." : "Combo creado.");
      closeDialog();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "No se pudo guardar el combo.",
      );
    }
  };

  if (combosQuery.isLoading) {
    return (
      <AppShell title="Combos" subtitle="Productos agrupados para venta">
        <Card className="app-card-body text-sm text-muted-foreground">
          Cargando combos...
        </Card>
      </AppShell>
    );
  }

  if (combosQuery.error) {
    return (
      <AppShell title="Combos" subtitle="Productos agrupados para venta">
        <Card className="app-card-body text-sm text-destructive">
          No se pudieron cargar los combos.
        </Card>
      </AppShell>
    );
  }

  return (
    <AppShell
      title="Combos"
      subtitle="Armados desde productos activos"
      actions={
        <Button onClick={openCreate}>
          <Plus /> Nuevo combo
        </Button>
      }
    >
      <Card className="overflow-hidden">
        <CardHeader title="Combos" />
        <div
          className={
            visibleCombosCount > COMBOS_PREVIEW_LIMIT
              ? "max-h-[640px] overflow-auto"
              : "overflow-x-auto"
          }
        >
          <table className="w-full min-w-[640px] text-sm">
            <thead className="sticky top-0 z-10 text-left text-sm text-foreground border-b border-border bg-card">
              <tr>
                <th className="app-table-heading font-medium">Combo</th>
                <th className="app-table-heading font-medium">Componentes</th>
                <th className="app-table-heading font-medium text-right">
                  Valor
                </th>
                <th className="app-table-heading font-medium text-right">
                  Precio
                </th>
                <th className="app-table-heading font-medium text-right">
                  Descuento
                </th>
                <th className="app-table-heading font-medium text-right">
                  Acciones
                </th>
              </tr>
            </thead>
            <tbody>
              {visibleCombos.length === 0 && (
                <tr>
                  <td
                    colSpan={6}
                    className="px-5 py-10 text-center text-muted-foreground"
                  >
                    Todavia no hay combos cargados.
                  </td>
                </tr>
              )}
              {visibleCombos.map((combo) => (
                <tr
                  key={combo.id}
                  className="border-b border-border/60 last:border-0"
                >
                  <td className="px-5 py-3">
                    <div className="font-medium">{combo.name}</div>
                    <div className="text-xs text-muted-foreground font-mono">
                      {combo.barcode || "Sin código"}
                    </div>
                    {combo.archived && (
                      <div className="mt-1">
                        <StatusBadge tone="muted">Archivado</StatusBadge>
                      </div>
                    )}
                  </td>
                  <td className="px-5 py-3 text-muted-foreground">
                    {combo.items
                      .map((item) => `${item.qty}x ${item.productName}`)
                      .join(" + ")}
                  </td>
                  <td className="px-5 py-3 text-right tabular-nums text-muted-foreground">
                    {formatARS(combo.productsTotal)}
                  </td>
                  <td className="px-5 py-3 text-right tabular-nums font-medium">
                    {formatARS(combo.price)}
                  </td>
                  <td className="px-5 py-3 text-right tabular-nums">
                    {formatARS(combo.discount)}
                  </td>
                  <td className="px-5 py-3">
                    <div className="flex justify-end gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openEdit(combo)}
                      >
                        <Pencil /> Editar
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={archiveComboMutation.isPending}
                        onClick={() =>
                          void archiveComboMutation.mutateAsync({
                            id: combo.id,
                            archived: !combo.archived,
                          })
                        }
                      >
                        {combo.archived ? (
                          <>
                            <ArchiveRestore /> Restaurar
                          </>
                        ) : (
                          <>
                            <Archive /> Archivar
                          </>
                        )}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {(canShowMore(visibleCombosCount, combos.length) ||
          canShowLess(
            visibleCombosCount,
            COMBOS_PREVIEW_LIMIT,
            combos.length,
          )) && (
          <div className="border-t border-border px-5 py-3 flex justify-center">
            {canShowMore(visibleCombosCount, combos.length) ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  setVisibleCombosCount((current) =>
                    getNextVisibleCount(
                      current,
                      COMBOS_PREVIEW_LIMIT,
                      combos.length,
                    ),
                  )
                }
              >
                Ver mas
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setVisibleCombosCount(COMBOS_PREVIEW_LIMIT)}
              >
                Ver menos
              </Button>
            )}
          </div>
        )}
      </Card>

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          if (!open) closeDialog();
        }}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {form.id ? "Editar combo" : "Nuevo combo"}
            </DialogTitle>
            <DialogDescription>
              Seleccioná productos activos y definí el precio final del combo.
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Field label="Nombre">
              <Input
                value={form.name}
                onChange={(event) =>
                  setForm({ ...form, name: event.target.value })
                }
              />
            </Field>
            <Field label="Código opcional">
              <Input
                value={form.barcode}
                onChange={(event) =>
                  setForm({ ...form, barcode: event.target.value })
                }
              />
            </Field>
            <Field label="Precio del combo">
              <Input
                value={form.priceInput}
                onChange={(event) =>
                  setForm({ ...form, priceInput: event.target.value })
                }
                placeholder="Ej. 2500,50"
              />
            </Field>
            <div className="grid grid-cols-2 gap-3 rounded-md border border-border bg-muted/30 p-3 text-sm">
              <div>
                <div className="text-xs text-muted-foreground">
                  Valor productos
                </div>
                <div className="font-medium tabular-nums">
                  {formatARS(formProductsTotal)}
                </div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">Descuento</div>
                <div className="font-medium tabular-nums">
                  {formatARS(formDiscount)}
                </div>
              </div>
            </div>
          </div>

          <div className="min-w-0 rounded-md border border-border p-3 space-y-3">
            <div className="flex flex-wrap items-center justify-end gap-2">
              {productsQuery.isLoading && (
                <span role="status" className="text-sm text-muted-foreground">
                  Cargando productos…
                </span>
              )}
              {productsQuery.isLoadingError && (
                <>
                  <span role="status" className="text-sm text-destructive">
                    No se pudo cargar el catálogo.
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => void productsQuery.refetch()}
                  >
                    Reintentar
                  </Button>
                </>
              )}
              <Button
                ref={catalogTrigger}
                type="button"
                variant="outline"
                aria-haspopup="dialog"
                disabled={!activeProducts.length}
                onClick={openCatalog}
              >
                <Plus /> Agregar producto
              </Button>
            </div>

            <div
              ref={setComponentList}
              role="region"
              aria-label="Productos del combo"
              tabIndex={hasComponentOverflow ? 0 : undefined}
              className={cn(
                "divide-y divide-border",
                hasComponentOverflow &&
                  "overflow-y-auto overscroll-y-contain focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              )}
              style={{
                maxHeight: hasComponentOverflow
                  ? componentListHeight
                  : undefined,
              }}
            >
              {form.items.length === 0 ? (
                <div className="py-6 text-center text-sm text-muted-foreground">
                  Agregá al menos un producto activo.
                </div>
              ) : (
                <div
                  className={cn(
                    COMPONENT_ROW_CLASS,
                    "pb-2 text-xs text-muted-foreground",
                    hasComponentOverflow && "sticky top-0 z-10 bg-card",
                  )}
                >
                  <span>Producto</span>
                  <span>Cantidad</span>
                  <span className="text-right">Precio unitario</span>
                </div>
              )}
              {form.items.map((item) => {
                const product = productById.get(item.productId);
                const productName = product?.name ?? "Producto no disponible";

                return (
                  <div
                    key={item.productId}
                    className={cn(COMPONENT_ROW_CLASS, "py-2")}
                  >
                    <div className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]">
                      {productName}
                    </div>
                    <Input
                      type="number"
                      min={1}
                      step={1}
                      aria-label={`Cantidad de ${productName}`}
                      aria-invalid={!isValidComponentQty(Number(item.qtyInput))}
                      value={item.qtyInput}
                      onChange={(event) => {
                        const qtyInput = event.target.value;
                        setForm((current) => ({
                          ...current,
                          items: current.items.map((component) =>
                            component.productId === item.productId
                              ? { ...component, qtyInput }
                              : component,
                          ),
                        }));
                      }}
                    />
                    <span className="text-right text-xs tabular-nums sm:text-sm">
                      {product ? formatARS(product.price) : "—"}
                    </span>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label={`Quitar ${productName}`}
                      className="h-8 w-8 text-muted-foreground hover:text-destructive"
                      onClick={() =>
                        setForm((current) => ({
                          ...current,
                          items: current.items.filter(
                            (component) =>
                              component.productId !== item.productId,
                          ),
                        }))
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                );
              })}
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={closeDialog}>
              Cancelar
            </Button>
            <Button
              onClick={() => void saveCombo()}
              disabled={
                saveComboMutation.isPending || productsQuery.data === undefined
              }
            >
              Guardar combo
            </Button>
          </DialogFooter>
          <ProductCatalogDialog
            {...catalog.dialogProps}
            open={catalogOpen}
            onOpenChange={setCatalogOpen}
            returnFocus={() => catalogTrigger.current?.focus()}
            onSearchSubmit={() => {
              if (catalog.submitItem) addComponent(catalog.submitItem);
            }}
            description="Seleccioná un producto para el combo."
            amountHeading="Precio de lista"
            getAmount={(product) => product.price}
            onSelect={addComponent}
          />
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}

function isValidComponentQty(qty: number): boolean {
  return Number.isInteger(qty) && qty >= 1 && qty <= 2_147_483_647;
}

function addComponentUnit(
  items: ComboForm["items"],
  productId: string,
): ComboForm["items"] {
  const existing = items.find((item) => item.productId === productId);

  if (!existing) {
    return [...items, { productId, qtyInput: "1" }];
  }

  const qty = Number(existing.qtyInput);
  const nextQty = isValidComponentQty(qty) ? qty + 1 : 1;
  return items.map((item) =>
    item.productId === productId
      ? { ...item, qtyInput: String(nextQty) }
      : item,
  );
}

function parsePriceOrZero(input: string): number {
  try {
    return amountCentsToPesos(parsePesosToAmountCents(input));
  } catch {
    return 0;
  }
}

function toPriceInput(price: number): string {
  return Number.isInteger(price)
    ? String(price)
    : String(price).replace(".", ",");
}
