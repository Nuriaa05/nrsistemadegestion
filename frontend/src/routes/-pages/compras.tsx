import { useSearch } from "@tanstack/react-router";
import { PurchaseFinanceFields } from "@/components/purchase-finance-fields";
import { ProductCatalogDialog } from "@/components/product-catalog-dialog";
import { PurchaseHistory } from "@/components/purchase-history";
import { PurchaseSupplierInput } from "@/components/purchase-supplier-input";
import { useProductCatalog } from "@/lib/use-product-catalog";
import {
  emptyPurchaseFinance,
  purchaseFinanceError,
} from "@/lib/supplier-credit";
import { invalidateInventoryQueries } from "@/lib/inventory-cache";
import { Card, CardBody, CardToolbar, CardFooter } from "@/components/ui/card";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import {
  type LocalSettings,
  type Product,
  type Purchase,
  type PurchaseStatus,
} from "@/lib/contracts";
import { formatARS, formatDateInputAR } from "@/lib/formatters";
import {
  productsRepository,
  purchasesRepository,
  suppliersRepository,
} from "@/lib/repositories";
import { getMutationErrorMessage } from "@/lib/mutation-errors";
import { openPurchaseOrderPrint } from "@/lib/purchase-order-print";
import { getPurchaseSupplierOptions } from "@/lib/purchase-suppliers";
import { ArrowDown, Plus, Trash2, TrendingUp } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { amountCentsToPesos, parsePesosToAmountCents } from "@/lib/money";
import { toast } from "sonner";
import {
  createEmptyPurchaseDraft,
  discardPurchaseDraft,
  formatPurchaseCostInput,
} from "@/lib/purchase-draft";

type Item = {
  productId: string;
  name?: string;
  qty: number;
  cost: string;
};

function parseCostInput(input: string): number {
  const trimmed = input.trim();
  if (!trimmed) return 0;

  try {
    return amountCentsToPesos(parsePesosToAmountCents(trimmed));
  } catch {
    return 0;
  }
}

function costInputFromProduct(product?: Product): string {
  return formatPurchaseCostInput(product?.cost ?? 0);
}

function hasPaymentTracking(purchase: Purchase): boolean {
  return (
    purchase.paymentCondition === "Credito" ||
    purchase.paymentCondition === "Pagada"
  );
}

export function ComprasPage() {
  const queryClient = useQueryClient();
  const productsQuery = useQuery({
    queryKey: ["products", "active"],
    queryFn: () => productsRepository.findActive(),
  });
  const suppliersQuery = useQuery({
    queryKey: ["suppliers"],
    queryFn: () => suppliersRepository.findAll(),
  });
  const purchasesQuery = useQuery({
    queryKey: ["purchases"],
    queryFn: () => purchasesRepository.findAll(),
  });
  const invalidateOperationalQueries = () => {
    void queryClient.invalidateQueries({ queryKey: ["purchases"] });
    invalidateInventoryQueries(queryClient);
    void queryClient.invalidateQueries({ queryKey: ["supplier-payables"] });
  };
  const createPurchaseMutation = useMutation({
    mutationFn: purchasesRepository.create,
    onSuccess: invalidateOperationalQueries,
  });
  const updatePurchaseMutation = useMutation({
    mutationFn: purchasesRepository.update,
    onSuccess: invalidateOperationalQueries,
  });
  const updateDocumentMutation = useMutation({
    mutationFn: ({
      id,
      documentNumber,
    }: {
      id: string;
      documentNumber: string;
    }) => purchasesRepository.updateDocumentNumber(id, documentNumber),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["purchases"] }),
  });
  const registerPurchaseMutation = useMutation({
    mutationFn: (id: string) => purchasesRepository.register(id),
    onSuccess: invalidateOperationalQueries,
  });
  const cancelPurchaseMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      purchasesRepository.cancel(id, reason),
    onSuccess: invalidateOperationalQueries,
  });
  const deletePurchaseMutation = useMutation({
    mutationFn: (id: string) => purchasesRepository.deleteDraft(id),
    onSuccess: invalidateOperationalQueries,
  });
  const list = useMemo(() => purchasesQuery.data ?? [], [purchasesQuery.data]);
  const purchaseProducts = useMemo(
    () => (productsQuery.data ?? []).filter((product) => !product.filmPackId),
    [productsQuery.data],
  );
  const suppliers = useMemo(
    () => suppliersQuery.data ?? [],
    [suppliersQuery.data],
  );
  const purchaseSuppliers = useMemo(
    () => getPurchaseSupplierOptions(suppliers),
    [suppliers],
  );

  // Draft form (top)
  const purchaseSearch = useSearch({ from: "/compras" });
  const [supplier, setSupplier] = useState(purchaseSearch.proveedor ?? "");
  const [date, setDate] = useState(formatDateInputAR());
  const [documentNumber, setDocumentNumber] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [clearOpen, setClearOpen] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  // History interactions
  const [editing, setEditing] = useState<Purchase | null>(null);
  const [editingDocument, setEditingDocument] = useState<Purchase | null>(null);
  const [cancelling, setCancelling] = useState<Purchase | null>(null);
  const [deleting, setDeleting] = useState<Purchase | null>(null);
  const editSupplierOptions = useMemo(
    () => getPurchaseSupplierOptions(suppliers, editing?.supplierId),
    [editing?.supplierId, suppliers],
  );

  const isLoading =
    productsQuery.isLoading ||
    suppliersQuery.isLoading ||
    purchasesQuery.isLoading;
  const hasLoadingError = Boolean(
    productsQuery.error || suppliersQuery.error || purchasesQuery.error,
  );

  const total = items.reduce((s, i) => s + i.qty * parseCostInput(i.cost), 0);
  const monthlyPurchases = purchasesRepository.findByMonth(list);
  const monthTotal = purchasesRepository.getActiveTotal(monthlyPurchases);
  const monthCount = purchasesRepository.getActiveCount(monthlyPurchases);
  const printOrder = (purchase: Purchase) => {
    const productsById = new Map(
      purchaseProducts.map((product) => [product.id, product]),
    );
    try {
      openPurchaseOrderPrint({
        supplierName:
          suppliers.find(({ id }) => id === purchase.supplierId)?.name ?? "—",
        businessName: queryClient.getQueryData<LocalSettings>(["settings"])
          ?.business?.name,
        date: purchase.date,
        documentNumber: purchase.documentNumber,
        status: purchase.status === "Pendiente" ? "Borrador" : "Registrada",
        items: purchase.items.map((item) => {
          const product = productsById.get(item.productId);
          return {
            code: product?.barcode,
            name: item.name || product?.name || "Producto",
            qty: item.qty,
          };
        }),
      });
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "No se pudo abrir la orden de compra.",
      );
    }
  };

  const resetDraft = () => {
    const draft = createEmptyPurchaseDraft();

    setSupplier(draft.supplierId);
    setDate(formatDateInputAR());
    setDocumentNumber("");
    setItems(draft.items);
  };

  const discardDraft = () => {
    const draft = discardPurchaseDraft();
    setSupplier(draft.supplierId);
    setDate(formatDateInputAR());
    setDocumentNumber("");
    setItems(draft.items);
  };

  const savePurchase = async (status: PurchaseStatus) => {
    if (createPurchaseMutation.isPending) return;
    if (
      !supplier ||
      !items.length ||
      items.some(
        (item) =>
          !Number.isInteger(item.qty) || item.qty < 1 || !item.cost.trim(),
      )
    ) {
      toast.error(
        "Elegí proveedor y productos con cantidades enteras y costos válidos.",
      );
      return;
    }
    try {
      await createPurchaseMutation.mutateAsync({
        supplierId: supplier,
        date,
        documentNumber,
        items: items.map((it) => ({
          productId: it.productId,
          qty: it.qty,
          cost: amountCentsToPesos(parsePesosToAmountCents(it.cost)),
        })),
        status,
      });
      resetDraft();
      toast.success(
        status === "Registrada" ? "Compra registrada." : "Borrador guardado.",
      );
    } catch (error) {
      toast.error(
        getMutationErrorMessage(error, "No se pudo guardar la compra."),
      );
    }
  };

  const applyEdit = async (updated: Purchase) => {
    setSavingEdit(true);
    try {
      await updatePurchaseMutation.mutateAsync({
        ...updated,
        items: updated.items.map((item) => ({
          productId: item.productId,
          qty: item.qty,
          cost: item.cost,
        })),
      });
      if (updated.status === "Registrada")
        await registerPurchaseMutation.mutateAsync(updated.id);
      setEditing(null);
      toast.success(
        updated.status === "Registrada"
          ? "Compra registrada."
          : "Borrador actualizado.",
      );
    } catch (error) {
      toast.error(
        getMutationErrorMessage(error, "No se pudo guardar la compra."),
      );
    } finally {
      setSavingEdit(false);
    }
  };

  const registerSavedDraft = async (purchase: Purchase) => {
    if (hasPaymentTracking(purchase)) {
      setEditing(purchase);
      return;
    }

    try {
      await registerPurchaseMutation.mutateAsync(purchase.id);
      toast.success("Compra registrada.");
    } catch (error) {
      toast.error(
        getMutationErrorMessage(error, "No se pudo registrar la compra."),
      );
    }
  };

  const saveDocumentNumber = async (id: string, documentNumber: string) => {
    try {
      await updateDocumentMutation.mutateAsync({ id, documentNumber });
      setEditingDocument(null);
      toast.success("Comprobante actualizado.");
    } catch (error) {
      toast.error(
        getMutationErrorMessage(error, "No se pudo actualizar el comprobante."),
      );
    }
  };

  const cancelPurchase = async (p: Purchase, reason: string) => {
    try {
      await cancelPurchaseMutation.mutateAsync({ id: p.id, reason });
      setCancelling(null);
      toast.success("Compra anulada.");
    } catch (error) {
      toast.error(
        getMutationErrorMessage(error, "No se pudo anular la compra."),
      );
    }
  };

  const deletePurchase = async (p: Purchase) => {
    await deletePurchaseMutation.mutateAsync(p.id);
    setDeleting(null);
  };

  if (isLoading) {
    return (
      <AppShell title="Compras" subtitle="Registro de mercadería recibida">
        <Card className="app-card-body text-sm text-muted-foreground">
          Cargando compras...
        </Card>
      </AppShell>
    );
  }

  if (hasLoadingError) {
    return (
      <AppShell title="Compras" subtitle="Registro de mercadería recibida">
        <Card className="app-card-body text-sm text-destructive">
          No se pudieron cargar las compras.
        </Card>
      </AppShell>
    );
  }

  return (
    <AppShell title="Compras" subtitle="Registro de mercadería recibida">
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Card>
          <CardToolbar className="flex items-center justify-between">
            <h2 className="font-semibold app-card-title">Nueva compra</h2>
            <Button
              size="sm"
              variant="ghost"
              className="text-muted-foreground hover:text-destructive"
              onClick={() => setClearOpen(true)}
            >
              <Trash2 /> Descartar borrador
            </Button>
          </CardToolbar>

          <CardBody className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label
                htmlFor="new-purchase-supplier"
                className="text-xs text-muted-foreground"
              >
                Proveedor
              </Label>
              <PurchaseSupplierInput
                id="new-purchase-supplier"
                value={supplier}
                onChange={setSupplier}
                suppliers={purchaseSuppliers}
              />
            </div>
            <div className="space-y-1.5">
              <Label
                htmlFor="new-purchase-date"
                className="text-xs text-muted-foreground"
              >
                Fecha de compra
              </Label>
              <Input
                id="new-purchase-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
            <PurchaseDocumentNumberField
              id="new-purchase-document"
              value={documentNumber}
              onChange={setDocumentNumber}
              disabled={createPurchaseMutation.isPending}
            />
          </CardBody>

          <ItemsEditor
            items={items}
            products={purchaseProducts}
            onChange={setItems}
            disabled={createPurchaseMutation.isPending}
          />

          <CardFooter className="flex flex-wrap items-center justify-between gap-4 bg-muted/30">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <ArrowDown className="h-3.5 w-3.5 text-success" />
              La mercadería se suma al stock cuando registrás la compra. Podés
              guardar un borrador y registrarlo más tarde.
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="text-right">
                <div className="text-xs text-muted-foreground">Total</div>
                <div className="text-xl font-semibold tabular-nums">
                  {formatARS(total)}
                </div>
              </div>
              <Button
                variant="outline"
                disabled={
                  items.length === 0 ||
                  !supplier ||
                  createPurchaseMutation.isPending
                }
                onClick={() => void savePurchase("Pendiente")}
              >
                Guardar borrador
              </Button>
              <Button
                disabled={
                  items.length === 0 ||
                  !supplier ||
                  createPurchaseMutation.isPending
                }
                onClick={() => void savePurchase("Registrada")}
              >
                Registrar compra
              </Button>
            </div>
          </CardFooter>
        </Card>

        <Card metricColor="violet" className="app-card-body">
          <h2 className="flex items-center gap-2 font-semibold mb-2 app-card-title">
            <TrendingUp
              className="size-4 text-violet-700 dark:text-violet-300"
              aria-hidden="true"
            />
            Resumen del mes
          </h2>
          <div className="text-2xl font-semibold tabular-nums">
            {formatARS(monthTotal)}
          </div>
          <div className="text-xs text-muted-foreground mb-4">
            {monthCount} {monthCount === 1 ? "compra" : "compras"} (sin
            anuladas)
          </div>
          <div className="text-xs text-muted-foreground border-t border-border pt-3 space-y-2">
            <p>Podés editar las compras pendientes antes de registrarlas.</p>
            <p>
              Al anular una compra registrada, se revierte el ingreso de stock y
              se conserva el motivo en el historial.
            </p>
          </div>
        </Card>
      </div>

      <PurchaseHistory
        purchases={list}
        suppliers={suppliers}
        registering={registerPurchaseMutation.isPending}
        onPrint={printOrder}
        onEdit={setEditing}
        onEditDocument={setEditingDocument}
        onRegister={(purchase) => void registerSavedDraft(purchase)}
        onCancel={setCancelling}
        onDelete={setDeleting}
      />

      {editingDocument && (
        <EditPurchaseDocumentDialog
          key={editingDocument.id}
          purchase={editingDocument}
          onClose={() => setEditingDocument(null)}
          onSave={saveDocumentNumber}
          saving={updateDocumentMutation.isPending}
        />
      )}

      <AlertDialog open={clearOpen} onOpenChange={setClearOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Descartar borrador</AlertDialogTitle>
            <AlertDialogDescription>
              Se limpiarán todos los productos cargados en la nueva compra. Esta
              acción no se puede deshacer.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Volver</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                discardDraft();
                setClearOpen(false);
              }}
            >
              Descartar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <EditPurchaseDialog
        purchase={editing}
        products={purchaseProducts}
        suppliers={editSupplierOptions}
        onCancel={() => setEditing(null)}
        onSave={applyEdit}
        saving={savingEdit}
      />
      <CancelPurchaseDialog
        purchase={cancelling}
        suppliers={suppliers}
        onCancel={() => setCancelling(null)}
        onConfirm={cancelPurchase}
        saving={cancelPurchaseMutation.isPending}
      />

      <AlertDialog
        open={deleting !== null}
        onOpenChange={(o) => {
          if (!o) setDeleting(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminar borrador</AlertDialogTitle>
            <AlertDialogDescription>
              Se eliminará la compra pendiente del {deleting?.date} a «
              {suppliers.find((s) => s.id === deleting?.supplierId)?.name}
              ». Como no fue registrada, no afecta al stock.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleting && void deletePurchase(deleting)}
            >
              Eliminar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppShell>
  );
}

function ItemsEditor({
  items,
  products,
  onChange,
  disabled,
  insideDialog = false,
}: {
  items: Item[];
  products: Product[];
  onChange: (i: Item[]) => void;
  disabled?: boolean;
  insideDialog?: boolean;
}) {
  const [catalogTarget, setCatalogTarget] = useState<"add" | number | null>(
    null,
  );
  const trigger = useRef<HTMLButtonElement | null>(null);
  const catalog = useProductCatalog(products, catalogTarget !== null);
  const productsById = useMemo(
    () => new Map(products.map((product) => [product.id, product])),
    [products],
  );
  const openCatalog = (target: "add" | number, button: HTMLButtonElement) => {
    trigger.current = button;
    catalog.setSearch("");
    catalog.resetPage();
    setCatalogTarget(target);
  };
  const selectProduct = (product: Product) => {
    const line = {
      productId: product.id,
      name: product.name,
      cost: costInputFromProduct(product),
    };
    if (catalogTarget === "add") onChange([...items, { ...line, qty: 1 }]);
    else if (catalogTarget !== null) {
      onChange(
        items.map((item, index) =>
          index === catalogTarget && item.productId !== product.id
            ? { ...item, ...line }
            : item,
        ),
      );
    }
    setCatalogTarget(null);
  };

  return (
    <>
      <div
        className={cn(
          "flex flex-wrap items-center justify-between gap-2",
          insideDialog
            ? "border-b border-border bg-muted/30 px-3 py-2"
            : "app-card-body pb-2 pt-0",
        )}
      >
        <h3 className="text-sm font-semibold">Productos</h3>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled || !products.length}
          aria-haspopup="dialog"
          onClick={(event) => openCatalog("add", event.currentTarget)}
        >
          <Plus /> Agregar producto
        </Button>
      </div>
      <div
        role="region"
        aria-label="Productos de la compra"
        tabIndex={0}
        className="max-h-[min(45dvh,22rem)] overflow-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <table className="w-full min-w-[560px] text-sm">
          <thead className="sticky top-0 z-10 bg-card text-left text-sm text-foreground shadow-[inset_0_-1px_0_var(--border)]">
            <tr>
              <th className="app-table-heading font-medium">Producto</th>
              <th className="app-table-heading font-medium text-right w-24">
                Cantidad
              </th>
              <th className="app-table-heading font-medium text-right w-36">
                Costo unit.
              </th>
              <th className="app-table-heading font-medium text-right w-36">
                Subtotal
              </th>
              <th className="w-10"></th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 && (
              <tr>
                <td
                  colSpan={5}
                  className="px-5 py-6 text-center text-muted-foreground text-sm"
                >
                  Sin productos cargados.
                </td>
              </tr>
            )}
            {items.map((it, i) => (
              <tr key={i} className="border-b border-border/60 last:border-0">
                <td className="px-5 py-2.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="-mx-2 h-8 max-w-full justify-start px-2"
                    aria-haspopup="dialog"
                    disabled={disabled || !products.length}
                    onClick={(event) => openCatalog(i, event.currentTarget)}
                  >
                    <span className="truncate">
                      {productsById.get(it.productId)?.name ??
                        it.name ??
                        "Producto"}
                    </span>
                  </Button>
                </td>
                <td className="px-5 py-2.5">
                  <Input
                    className="h-8 text-right"
                    type="number"
                    value={it.qty}
                    onChange={(e) =>
                      onChange(
                        items.map((x, j) =>
                          j === i ? { ...x, qty: Number(e.target.value) } : x,
                        ),
                      )
                    }
                  />
                </td>
                <td className="px-5 py-2.5">
                  <Input
                    className="h-8 text-right"
                    inputMode="decimal"
                    value={it.cost}
                    onChange={(e) =>
                      onChange(
                        items.map((x, j) =>
                          j === i ? { ...x, cost: e.target.value } : x,
                        ),
                      )
                    }
                  />
                </td>
                <td className="px-5 py-2.5 text-right tabular-nums font-medium">
                  {formatARS(it.qty * parseCostInput(it.cost))}
                </td>
                <td className="px-2">
                  <button
                    onClick={() => onChange(items.filter((_, j) => j !== i))}
                    className="h-7 w-7 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 inline-flex items-center justify-center"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ProductCatalogDialog
        {...catalog.dialogProps}
        open={catalogTarget !== null}
        onOpenChange={(open) => {
          if (!open) setCatalogTarget(null);
        }}
        returnFocus={() => trigger.current?.focus()}
        onSearchSubmit={() => {
          if (catalog.submitItem) selectProduct(catalog.submitItem);
        }}
        description="Seleccioná un producto para la compra."
        amountHeading="Costo unit."
        getAmount={(product) => product.cost}
        getStock={(product) => product.stock}
        onSelect={selectProduct}
      />
    </>
  );
}

function PurchaseDocumentNumberField({
  id,
  value,
  onChange,
  disabled,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        N° de comprobante (opcional)
      </Label>
      <Input
        id={id}
        maxLength={80}
        placeholder="Factura o remito"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

function EditPurchaseDocumentDialog({
  purchase,
  onClose,
  onSave,
  saving,
}: {
  purchase: Purchase;
  onClose: () => void;
  onSave: (id: string, documentNumber: string) => Promise<void>;
  saving: boolean;
}) {
  const [value, setValue] = useState(purchase.documentNumber ?? "");
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Editar N° de comprobante</DialogTitle>
          <DialogDescription>
            Ingresá el número de factura o remito del proveedor.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!saving) void onSave(purchase.id, value);
          }}
        >
          <PurchaseDocumentNumberField
            id="purchase-document-number"
            value={value}
            onChange={setValue}
            disabled={saving}
          />
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={saving}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={saving}>
              Guardar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EditPurchaseDialog({
  purchase,
  products,
  suppliers,
  onCancel,
  onSave,
  saving,
}: {
  purchase: Purchase | null;
  products: Product[];
  suppliers: { id: string; name: string }[];
  onCancel: () => void;
  onSave: (p: Purchase) => Promise<void>;
  saving: boolean;
}) {
  const [supplierId, setSupplierId] = useState("");
  const [date, setDate] = useState("");
  const [documentNumber, setDocumentNumber] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [finance, setFinance] = useState(emptyPurchaseFinance);

  useEffect(() => {
    if (purchase) {
      setSupplierId(purchase.supplierId);
      setFinance({
        ...emptyPurchaseFinance(),
        paymentCondition: purchase.paymentCondition ?? "SinSeguimiento",
        dueDate: purchase.dueDate,
        paymentDate: purchase.paymentDate,
        paymentMethod: purchase.paymentMethod,
        paymentReference: purchase.paymentReference,
      });
      setDate(purchase.date);
      setDocumentNumber(purchase.documentNumber ?? "");
      setItems(
        purchase.items.map((i) => ({
          productId: i.productId,
          name: i.name,
          qty: i.qty,
          cost: formatPurchaseCostInput(i.cost),
        })),
      );
    }
  }, [purchase]);

  if (!purchase) return null;
  const tracksPayment = hasPaymentTracking(purchase);
  const total = items.reduce((s, i) => s + i.qty * parseCostInput(i.cost), 0);

  const save = (status: PurchaseStatus) => {
    const error = tracksPayment
      ? purchaseFinanceError(finance, status === "Registrada")
      : null;
    if (error) {
      toast.error(error);
      return;
    }
    if (
      !supplierId ||
      items.some(
        (item) =>
          !Number.isInteger(item.qty) || item.qty < 1 || !item.cost.trim(),
      )
    ) {
      toast.error("Revisá proveedor, cantidades y costos.");
      return;
    }
    try {
      items.forEach((item) => parsePesosToAmountCents(item.cost));
    } catch {
      toast.error("Revisá los costos en pesos.");
      return;
    }
    void onSave({
      ...purchase,
      ...(tracksPayment ? finance : {}),
      supplierId,
      date,
      documentNumber,
      items: items.map((it) => ({
        productId: it.productId,
        name:
          products.find((product) => product.id === it.productId)?.name ??
          it.name ??
          "",
        qty: it.qty,
        cost: parseCostInput(it.cost),
      })),
      total,
      status,
    });
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) onCancel();
      }}
    >
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Editar compra pendiente</DialogTitle>
          <DialogDescription>
            Ajustá proveedor, fecha, cantidades o costos antes de registrar la
            compra.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 py-2">
          <div className="space-y-1.5">
            <Label
              htmlFor="edit-purchase-supplier"
              className="text-xs text-muted-foreground"
            >
              Proveedor
            </Label>
            <PurchaseSupplierInput
              id="edit-purchase-supplier"
              value={supplierId}
              onChange={setSupplierId}
              suppliers={suppliers}
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Fecha</Label>
            <Input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
          <PurchaseDocumentNumberField
            id="edit-purchase-document"
            value={documentNumber}
            onChange={setDocumentNumber}
            disabled={saving}
          />
        </div>
        {tracksPayment && (
          <PurchaseFinanceFields value={finance} onChange={setFinance} />
        )}
        <div className="border border-border rounded-md overflow-hidden">
          <ItemsEditor
            items={items}
            products={products}
            onChange={setItems}
            disabled={saving}
            insideDialog
          />
        </div>
        <div className="flex items-center justify-between mt-2">
          <div className="text-xs text-muted-foreground">Total</div>
          <div className="text-lg font-semibold tabular-nums">
            {formatARS(total)}
          </div>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onCancel}>
            Cancelar
          </Button>
          <Button
            variant="outline"
            disabled={items.length === 0 || saving}
            onClick={() => save("Pendiente")}
          >
            Guardar cambios
          </Button>
          <Button
            disabled={items.length === 0 || saving}
            onClick={() => save("Registrada")}
          >
            Guardar y registrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CancelPurchaseDialog({
  purchase,
  suppliers,
  onCancel,
  onConfirm,
  saving,
}: {
  purchase: Purchase | null;
  suppliers: { id: string; name: string }[];
  onCancel: () => void;
  onConfirm: (p: Purchase, reason: string) => Promise<void>;
  saving: boolean;
}) {
  const [reason, setReason] = useState("");
  useEffect(() => {
    if (purchase) setReason("");
  }, [purchase]);
  return (
    <AlertDialog
      open={purchase !== null}
      onOpenChange={(o) => {
        if (!o) onCancel();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Anular compra</AlertDialogTitle>
          <AlertDialogDescription>
            {purchase && (
              <>
                Se devolverá el stock ingresado por la compra del{" "}
                {purchase.date} a «
                {suppliers.find((s) => s.id === purchase.supplierId)?.name}» (
                {formatARS(purchase.total)}). El registro se conserva marcado
                como anulado.
                {purchase.payable?.payments.some(
                  (payment) => !payment.reversedAt,
                )
                  ? " El pago se conserva y queda un reintegro pendiente en Proveedores → Cuenta hasta que recibas el dinero."
                  : ""}
              </>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="space-y-1.5 py-1">
          <Label className="text-xs text-muted-foreground">
            {purchase?.payable ? "Motivo" : "Motivo (opcional)"}
          </Label>
          <Textarea
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={200}
            placeholder="Ej. Mercadería devuelta al proveedor, error de carga…"
          />
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction
            disabled={saving || (!!purchase?.payable && !reason.trim())}
            onClick={(event) => {
              event.preventDefault();
              if (purchase) void onConfirm(purchase, reason.trim());
            }}
          >
            {saving ? "Anulando..." : "Confirmar anulación"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
