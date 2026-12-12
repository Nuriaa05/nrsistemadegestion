import { PriceListsEditor } from "@/components/price-lists-editor";
import { ProductImportDialog } from "@/components/product-import-dialog";
import {
  Card,
  CardHeader,
  CardToolbar,
  CardFooter,
} from "@/components/ui/card";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AppShell, StatusBadge } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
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
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import { type CategorySetting, type Product } from "@/lib/contracts";
import { formatARS } from "@/lib/formatters";
import { invalidateInventoryQueries } from "@/lib/inventory-cache";
import {
  canShowLess,
  canShowMore,
  getNextVisibleCount,
  getVisibleItems,
  PAGE_LIST_INCREMENT,
} from "@/lib/visible-items";
import {
  productsRepository,
  settingsRepository,
  stockRepository,
  suppliersRepository,
} from "@/lib/repositories";
import type { ProductSaveInput } from "@/lib/repositories/products-repository";
import {
  Archive,
  ArchiveRestore,
  Check,
  ChevronsUpDown,
  Copy,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import {
  amountCentsToPesos,
  formatAmountCentsAsARS,
  parsePesosToAmountCents,
} from "@/lib/money";
import { getMutationErrorMessage } from "@/lib/mutation-errors";
import {
  calculateMarginPctFromSalePrice,
  calculateSalePriceFromMargin,
  parseOptionalFilmPrice,
} from "@/lib/product-pricing";
import { filterProductsForList } from "@/lib/product-visibility";
import { toast } from "sonner";

const MIN_PHYSICAL_STOCK = -2_147_483_648;
const MAX_PHYSICAL_STOCK = 2_147_483_647;

type ProductEditor =
  | { mode: "create" }
  | {
      mode: "edit" | "duplicate";
      product: Product;
    };

export function ProductosPage() {
  const queryClient = useQueryClient();
  const productsQuery = useQuery({
    queryKey: ["products", "all"],
    queryFn: () => productsRepository.findAll(true),
  });
  const settingsQuery = useQuery({
    queryKey: ["settings"],
    queryFn: () => settingsRepository.getSettings(),
  });
  const suppliersQuery = useQuery({
    queryKey: ["suppliers"],
    queryFn: () => suppliersRepository.findAll(),
  });
  const saveProductMutation = useMutation({
    mutationFn: (product: ProductSaveInput) => productsRepository.save(product),
    onSuccess: (_, product) => {
      invalidateInventoryQueries(queryClient);
      if (product.filmPackId) {
        void queryClient.invalidateQueries({ queryKey: ["price-preview"] });
        void queryClient.invalidateQueries({ queryKey: ["sale-price"] });
        void queryClient.invalidateQueries({ queryKey: ["sale-quote"] });
      }
    },
  });
  const archiveProductMutation = useMutation({
    mutationFn: ({ id, archived }: { id: string; archived: boolean }) =>
      productsRepository.setArchived(id, archived),
    onSuccess: () => {
      invalidateInventoryQueries(queryClient);
    },
  });
  const createCategoryMutation = useMutation({
    mutationFn: (name: string) => settingsRepository.createCategory(name),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["settings"] });
    },
  });
  const createSupplierMutation = useMutation({
    mutationFn: (name: string) =>
      suppliersRepository.save({
        name,
        phone: "-",
        email: "",
        active: true,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["suppliers"] });
    },
  });
  const [tab, setTab] = useState<"catalog" | "lists">("catalog");
  const [listsOpened, setListsOpened] = useState(false);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("Todas");
  const [subcategoryFilterId, setSubcategoryFilterId] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<ProductEditor | null>(null);
  const [archiving, setArchiving] = useState<Product | null>(null);
  const [visibleProductsCount, setVisibleProductsCount] =
    useState(PAGE_LIST_INCREMENT);

  const items = useMemo(() => productsQuery.data ?? [], [productsQuery.data]);
  const wholesaleEnabled = settingsQuery.data?.wholesaleEnabled === true;
  const showingLists = wholesaleEnabled && tab === "lists";
  const catOptions = settingsQuery.data?.categories ?? [];
  const supplierOptions =
    suppliersQuery.data?.map((supplier) => ({
      id: supplier.id,
      name: supplier.name,
    })) ?? [];
  const categories = ["Todas", ...catOptions.map((category) => category.name)];
  const subcategoryFilters = catOptions
    .filter((category) => cat === "Todas" || category.name === cat)
    .flatMap((category) =>
      (category.subcategories ?? []).map((subcategory) => ({
        id: subcategory.id,
        label:
          cat === "Todas"
            ? `${category.name} / ${subcategory.name}`
            : subcategory.name,
      })),
    );
  const activeSubcategoryFilter = subcategoryFilters.some(
    (subcategory) => subcategory.id === subcategoryFilterId,
  )
    ? subcategoryFilterId
    : "";

  const filtered = useMemo(
    () =>
      filterProductsForList(items, {
        query: q,
        category: cat,
        subcategoryId: activeSubcategoryFilter,
        showArchived,
      }),
    [items, q, cat, activeSubcategoryFilter, showArchived],
  );

  useEffect(() => {
    setVisibleProductsCount(PAGE_LIST_INCREMENT);
  }, [q, cat, activeSubcategoryFilter, showArchived]);

  const visibleProducts = useMemo(
    () => getVisibleItems(filtered, visibleProductsCount),
    [filtered, visibleProductsCount],
  );

  const handleSave = async (data: ProductSaveInput) => {
    try {
      await saveProductMutation.mutateAsync(data);
      setEditing(null);
    } catch (error) {
      toast.error(
        getMutationErrorMessage(error, "No se pudo guardar el producto."),
      );
    }
  };

  const toggleArchive = async (p: Product) => {
    await archiveProductMutation.mutateAsync({
      id: p.id,
      archived: !p.archived,
    });
    setArchiving(null);
  };

  const isLoading =
    productsQuery.isLoading ||
    settingsQuery.isLoading ||
    suppliersQuery.isLoading;
  const hasError =
    productsQuery.error || settingsQuery.error || suppliersQuery.error;

  if (isLoading) {
    return (
      <AppShell title="Productos" subtitle="Catálogo, precios y márgenes">
        <Card className="app-card-body text-sm text-muted-foreground">
          Cargando productos...
        </Card>
      </AppShell>
    );
  }

  if (hasError) {
    return (
      <AppShell title="Productos" subtitle="Catálogo, precios y márgenes">
        <Card className="app-card-body text-sm text-destructive">
          No se pudieron cargar los productos.
        </Card>
      </AppShell>
    );
  }

  return (
    <AppShell
      title="Productos"
      subtitle="Catálogo, precios y márgenes"
      actions={
        <div className="flex flex-wrap gap-2">
          {import.meta.env.MODE !== "demo" && (
            <ProductImportDialog
              onImported={(count) => {
                invalidateInventoryQueries(queryClient);
                void queryClient.invalidateQueries({ queryKey: ["history"] });
                void queryClient.invalidateQueries({
                  queryKey: ["price-preview"],
                });
                void queryClient.invalidateQueries({
                  queryKey: ["sale-price"],
                });
                void queryClient.invalidateQueries({
                  queryKey: ["sale-quote"],
                });
                void queryClient.invalidateQueries({
                  queryKey: ["sale-catalog-prices"],
                });
                toast.success(
                  count === 1
                    ? "Se aplicaron los cambios a 1 producto."
                    : `Se aplicaron los cambios a ${count} productos.`,
                );
              }}
            />
          )}
          <Button onClick={() => setEditing({ mode: "create" })}>
            <Plus /> Nuevo producto
          </Button>
        </div>
      }
    >
      {wholesaleEnabled && (
        <div
          role="tablist"
          aria-label="Secciones de productos"
          className="flex gap-2"
        >
          <Button
            role="tab"
            id="catalog-tab"
            aria-controls="catalog-panel"
            aria-selected={tab === "catalog"}
            variant={tab === "catalog" ? "default" : "outline"}
            onClick={() => setTab("catalog")}
          >
            Productos
          </Button>
          <Button
            role="tab"
            id="lists-tab"
            aria-controls="lists-panel"
            aria-selected={tab === "lists"}
            variant={tab === "lists" ? "default" : "outline"}
            onClick={() => {
              setListsOpened(true);
              setTab("lists");
            }}
          >
            Listas de precios
          </Button>
        </div>
      )}
      {wholesaleEnabled && listsOpened ? (
        <div
          id="lists-panel"
          role="tabpanel"
          aria-labelledby="lists-tab"
          className="min-w-0"
          hidden={tab !== "lists"}
        >
          <PriceListsEditor />
        </div>
      ) : null}
      <div
        id="catalog-panel"
        role={wholesaleEnabled ? "tabpanel" : undefined}
        aria-labelledby={wholesaleEnabled ? "catalog-tab" : undefined}
        hidden={showingLists}
      >
        <Card>
          <CardHeader title="Catálogo de productos" />
          <CardToolbar className="flex flex-col items-stretch md:flex-row md:items-center gap-3 pt-0">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Buscar por nombre o código"
                className="pl-9"
              />
            </div>
            <Select
              value={cat}
              onValueChange={(value) => {
                setCat(value);
                setSubcategoryFilterId("");
              }}
            >
              <SelectTrigger aria-label="Filtrar por rubro" className="md:w-56">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {categories.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c === "Todas" ? "Todos los rubros" : c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {subcategoryFilters.length > 0 && (
              <Select
                value={activeSubcategoryFilter || "all"}
                onValueChange={(value) =>
                  setSubcategoryFilterId(value === "all" ? "" : value)
                }
              >
                <SelectTrigger
                  aria-label="Filtrar por subrubro"
                  className="md:w-56"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todos los subrubros</SelectItem>
                  {subcategoryFilters.map(({ id, label }) => (
                    <SelectItem key={id} value={id}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <label className="flex items-center gap-2 text-sm text-muted-foreground px-2">
              <Switch
                checked={showArchived}
                onCheckedChange={setShowArchived}
              />
              Mostrar archivados
            </label>
          </CardToolbar>

          <div className="max-h-[640px] overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 z-10 text-left text-sm text-foreground border-b border-border bg-card">
                <tr>
                  <th className="app-table-heading font-medium">Código</th>
                  <th className="app-table-heading font-medium">Producto</th>
                  <th className="app-table-heading font-medium">Rubro</th>
                  <th className="app-table-heading font-medium text-right">
                    Stock
                  </th>
                  <th className="app-table-heading font-medium text-right">
                    Precio costo
                  </th>
                  <th className="app-table-heading font-medium text-right">
                    Margen
                  </th>
                  <th className="app-table-heading font-medium text-right">
                    Precio venta
                  </th>
                  <th className="app-table-heading font-medium">Estado</th>
                  <th className="app-table-heading font-medium w-10"></th>
                </tr>
              </thead>
              <tbody>
                {visibleProducts.map((p) => {
                  const st = stockRepository.getStatus(p);
                  return (
                    <tr
                      key={p.id}
                      className={cn(
                        "border-b border-border/60 last:border-0 hover:bg-muted/30",
                        p.archived && "opacity-60",
                      )}
                    >
                      <td className="px-5 py-3 font-mono text-xs text-muted-foreground">
                        {p.barcode}
                      </td>
                      <td className="px-5 py-3 font-medium text-foreground">
                        {p.name}
                        {p.description && (
                          <div className="text-xs font-normal text-muted-foreground">
                            {p.description}
                          </div>
                        )}
                        {p.filmPack && (
                          <div className="text-xs font-normal text-muted-foreground">
                            Usa láminas de {p.filmPack.name}
                          </div>
                        )}
                        {p.archived && (
                          <span className="ml-2 text-xs text-muted-foreground">
                            (archivado)
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-muted-foreground">
                        {p.category}
                        {p.subcategory && (
                          <div className="text-xs">{p.subcategory}</div>
                        )}
                      </td>
                      <td className="px-5 py-3 text-right tabular-nums">
                        {p.filmPackId ? "—" : p.stock}
                      </td>
                      <td className="px-5 py-3 text-right tabular-nums text-muted-foreground">
                        {p.filmPackId ? "—" : formatARS(p.cost)}
                      </td>
                      <td className="px-5 py-3 text-right tabular-nums">
                        {p.filmPackId || p.isFilmPack ? "—" : `${p.marginPct}%`}
                      </td>
                      <td className="px-5 py-3 text-right tabular-nums font-medium">
                        {p.isFilmPack
                          ? "—"
                          : p.saleEnabled === false && p.price === 0
                            ? "Sin precio"
                            : formatARS(p.price)}
                      </td>
                      <td className="px-5 py-3">
                        {p.filmPackId ? (
                          <span className="text-xs text-muted-foreground">
                            {p.filmPack?.archived
                              ? "Pack archivado"
                              : p.saleEnabled === false
                                ? "Venta deshabilitada"
                                : "Stock compartido"}
                          </span>
                        ) : p.saleEnabled === false && !p.isFilmPack ? (
                          <span className="text-xs text-muted-foreground">
                            Venta deshabilitada
                          </span>
                        ) : (
                          <StatusBadge tone={st.tone}>{st.label}</StatusBadge>
                        )}
                      </td>
                      <td className="px-2 py-3">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                              aria-label="Acciones"
                            >
                              <MoreHorizontal />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem
                              onClick={() =>
                                setEditing({ mode: "edit", product: p })
                              }
                            >
                              <Pencil /> Editar
                            </DropdownMenuItem>
                            {!p.isFilmPack &&
                              (p.filmPackId ||
                                !p.duxProductType ||
                                p.duxProductType === "SIMPLE") && (
                                <DropdownMenuItem
                                  onClick={() =>
                                    setEditing({
                                      mode: "duplicate",
                                      product: p,
                                    })
                                  }
                                >
                                  <Copy /> Duplicar producto
                                </DropdownMenuItem>
                              )}
                            <DropdownMenuSeparator />
                            {p.archived ? (
                              <DropdownMenuItem
                                onClick={() => toggleArchive(p)}
                              >
                                <ArchiveRestore /> Restaurar
                              </DropdownMenuItem>
                            ) : (
                              <DropdownMenuItem
                                className="text-destructive focus:text-destructive"
                                onClick={() => setArchiving(p)}
                              >
                                <Archive /> Archivar
                              </DropdownMenuItem>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </td>
                    </tr>
                  );
                })}
                {filtered.length === 0 && (
                  <tr>
                    <td
                      colSpan={9}
                      className="px-5 py-10 text-center text-sm text-muted-foreground"
                    >
                      Sin productos para mostrar
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <CardFooter className="grid grid-cols-1 items-center gap-3 text-xs text-muted-foreground sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
            <span className="text-center sm:text-left">
              Mostrando {visibleProducts.length} de {filtered.length} productos
            </span>
            <div className="flex items-center justify-center gap-2">
              {canShowMore(visibleProductsCount, filtered.length) && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setVisibleProductsCount((current) =>
                      getNextVisibleCount(
                        current,
                        PAGE_LIST_INCREMENT,
                        filtered.length,
                      ),
                    )
                  }
                >
                  Ver m&aacute;s
                </Button>
              )}
              {canShowLess(
                visibleProductsCount,
                PAGE_LIST_INCREMENT,
                filtered.length,
              ) && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setVisibleProductsCount(PAGE_LIST_INCREMENT)}
                >
                  Ver menos
                </Button>
              )}
            </div>
          </CardFooter>
        </Card>
      </div>

      <Dialog
        open={editing !== null}
        onOpenChange={(o) => {
          if (!o) setEditing(null);
        }}
      >
        {editing && (
          <ProductDialog
            editing={editing}
            defaultMargin={settingsQuery.data?.defaultMargin ?? 45}
            catOptions={catOptions}
            supplierOptions={supplierOptions}
            onCreateCategory={(name) =>
              createCategoryMutation.mutateAsync(name)
            }
            onCreateSupplier={(name) =>
              createSupplierMutation.mutateAsync(name)
            }
            onCancel={() => setEditing(null)}
            onSave={handleSave}
            saving={saveProductMutation.isPending}
          />
        )}
      </Dialog>

      <AlertDialog
        open={archiving !== null}
        onOpenChange={(o) => {
          if (!o) setArchiving(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Archivar producto</AlertDialogTitle>
            <AlertDialogDescription>
              «{archiving?.name}» dejará de aparecer en el catálogo y en nueva
              venta, pero se conserva en el historial de ventas y movimientos.
              Podés restaurarlo cuando quieras desde "Mostrar archivados".
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => archiving && toggleArchive(archiving)}
            >
              Archivar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppShell>
  );
}

interface ProductDialogProps {
  editing: ProductEditor;
  defaultMargin: number;
  catOptions: CategorySetting[];
  supplierOptions: { id: string; name: string }[];
  onCreateCategory: (name: string) => Promise<CategorySetting>;
  onCreateSupplier: (name: string) => Promise<{ id: string; name: string }>;
  onCancel: () => void;
  onSave: (product: ProductSaveInput) => Promise<void>;
  saving: boolean;
}

function ProductDialog({
  editing,
  defaultMargin,
  catOptions,
  supplierOptions,
  onCreateCategory,
  onCreateSupplier,
  onCancel,
  onSave,
  saving,
}: ProductDialogProps) {
  const isEdit = editing.mode === "edit";
  const isDuplicate = editing.mode === "duplicate";
  const initial = editing.mode === "create" ? undefined : editing.product;
  const isFilmModel = Boolean(initial?.filmPackId);
  const isFilmPack = initial?.isFilmPack === true;
  const initialCost = initial?.cost ?? 1500;
  const initialMargin = initial?.marginPct ?? defaultMargin;
  const initialPrice =
    initial?.price ?? calculateSalePriceFromMargin(initialCost, initialMargin);
  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [saleEnabled, setSaleEnabled] = useState(
    (initial?.configuredSaleEnabled ?? initial?.saleEnabled) !== false,
  );
  const [barcode, setBarcode] = useState(
    isEdit ? (initial?.barcode ?? "") : "",
  );
  const [phoneModel, setPhoneModel] = useState(
    initial?.compatiblePhoneModel ?? "",
  );
  const [categoryId, setCategoryId] = useState<string>(
    initial?.categoryId ?? catOptions[0]?.id ?? "",
  );
  const [subcategoryId, setSubcategoryId] = useState(
    initial?.subcategoryId ?? "",
  );
  const [supplierId, setSupplierId] = useState<string>(
    initial?.supplierId ?? supplierOptions[0]?.id ?? "",
  );
  const [costInput, setCostInput] = useState(formatPriceInput(initialCost));
  const [margin, setMargin] = useState(initialMargin);
  const [priceInput, setPriceInput] = useState(formatPriceInput(initialPrice));
  const [filmPriceInput, setFilmPriceInput] = useState(
    initial?.filmPriceOverrideAmountCents == null
      ? ""
      : formatPriceInput(
          amountCentsToPesos(initial.filmPriceOverrideAmountCents),
        ),
  );
  const [initialStockInput, setInitialStockInput] = useState(
    isDuplicate ? "0" : "",
  );
  const [minStock, setMinStock] = useState(initial?.minStock ?? 5);
  const [idealStockInput, setIdealStockInput] = useState(
    initial?.idealStock?.toString() ?? "",
  );
  const idealStock = idealStockInput === "" ? null : Number(idealStockInput);
  const initialStock = Number(initialStockInput);
  const validInitialStock =
    initialStockInput.trim() !== "" &&
    Number.isInteger(initialStock) &&
    initialStock >= MIN_PHYSICAL_STOCK &&
    initialStock <= MAX_PHYSICAL_STOCK;
  const costAmountCents = (() => {
    try {
      return parsePesosToAmountCents(costInput);
    } catch {
      return NaN;
    }
  })();
  const cost = Number.isNaN(costAmountCents)
    ? 0
    : amountCentsToPesos(costAmountCents);
  const priceAmountCents = (() => {
    try {
      return parsePesosToAmountCents(priceInput);
    } catch {
      return NaN;
    }
  })();
  const price = Number.isNaN(priceAmountCents)
    ? 0
    : amountCentsToPesos(priceAmountCents);
  const filmPriceOverrideAmountCents = (() => {
    try {
      return parseOptionalFilmPrice(filmPriceInput);
    } catch {
      return NaN;
    }
  })();
  const category = catOptions.find((option) => option.id === categoryId);
  const subcategories = category?.subcategories ?? [];
  const selectedSubcategory = subcategories.find(
    (subcategory) => subcategory.id === subcategoryId,
  );
  const filmBasePrice = selectedSubcategory?.filmBasePriceAmountCents;

  const changeCategory = (id: string) => {
    if (id !== categoryId) setSubcategoryId("");
    setCategoryId(id);
  };

  const canSave =
    !saving &&
    name.trim().length > 0 &&
    (isEdit || barcode.trim().length > 0) &&
    !!category &&
    costAmountCents >= 0 &&
    (isFilmModel
      ? !Number.isNaN(filmPriceOverrideAmountCents)
      : priceAmountCents >= (saleEnabled && !isFilmPack ? 1 : 0)) &&
    (isEdit || isFilmModel || validInitialStock) &&
    (!isDuplicate || !isFilmModel || phoneModel.trim().length > 0) &&
    (!isDuplicate ||
      isFilmModel ||
      idealStock === null ||
      (Number.isInteger(idealStock) &&
        idealStock >= 0 &&
        idealStock <= MAX_PHYSICAL_STOCK));

  const handleCostChange = (value: string) => {
    setCostInput(value);
    if (isFilmPack) return;

    try {
      const nextCost = amountCentsToPesos(parsePesosToAmountCents(value));
      setPriceInput(
        formatPriceInput(calculateSalePriceFromMargin(nextCost, margin)),
      );
    } catch {
      setPriceInput("");
    }
  };

  const handleMarginChange = (value: string) => {
    const nextMargin = Number(value);
    const normalizedMargin = Number.isFinite(nextMargin) ? nextMargin : 0;

    setMargin(normalizedMargin);
    setPriceInput(
      formatPriceInput(calculateSalePriceFromMargin(cost, normalizedMargin)),
    );
  };

  const handlePriceChange = (value: string) => {
    setPriceInput(value);

    try {
      const nextPrice = amountCentsToPesos(parsePesosToAmountCents(value));
      setMargin(calculateMarginPctFromSalePrice(cost, nextPrice));
    } catch {
      return;
    }
  };

  const submit = async () => {
    if (!canSave || !category) return;

    await onSave({
      id: isEdit ? initial?.id : undefined,
      name: name.trim(),
      description: description.trim() || null,
      saleEnabled,
      barcode: barcode.trim(),
      categoryId,
      category: category.name as Product["category"],
      subcategoryId: selectedSubcategory?.id ?? null,
      supplierId,
      cost,
      marginPct: margin,
      price,
      ...(isFilmModel && {
        filmPackId: initial?.filmPackId,
        filmPriceOverrideAmountCents,
      }),
      ...(isDuplicate && {
        ...(isFilmModel && { sourceFilmProductId: initial?.id }),
        ...(!isFilmModel && { idealStock }),
        requiresCutModel: initial?.requiresCutModel,
        compatiblePhoneModel: phoneModel.trim() || undefined,
      }),
      stock: isEdit ? (initial?.stock ?? 0) : initialStock,
      minStock: isDuplicate && isFilmModel ? 0 : minStock,
      archived: isEdit && (initial?.archived ?? false),
    });
  };

  return (
    <DialogContent className="max-w-2xl">
      <DialogHeader>
        <DialogTitle>
          {isEdit
            ? "Editar producto"
            : isDuplicate
              ? "Duplicar producto"
              : "Nuevo producto"}
        </DialogTitle>
        <DialogDescription>
          {isEdit
            ? "Actualizá los datos del producto. Los cambios afectan al catálogo, no al historial."
            : isDuplicate
              ? isFilmModel
                ? "Ingresá un código para la copia y elegí su modelo. La lámina usa el stock del mismo pack."
                : "Revisá los datos de la copia e ingresá un código nuevo. El stock inicial empieza en 0."
              : "Ingresá el stock inicial. Si todavía no tenés unidades, ingresá 0."}
        </DialogDescription>
      </DialogHeader>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 py-2">
        <Field label="Nombre">
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nombre del producto"
          />
        </Field>
        <Field label="Código" htmlFor="product-code">
          <Input
            id="product-code"
            value={barcode}
            onChange={(e) => setBarcode(e.target.value)}
            required={!isEdit}
          />
        </Field>
        <Field label="Descripción (opcional)">
          <Input
            value={description}
            maxLength={500}
            onChange={(event) => setDescription(event.target.value)}
          />
        </Field>
        <Field label="Rubro">
          <Combobox
            value={categoryId}
            onChange={changeCategory}
            options={catOptions.map((c) => ({ value: c.id, label: c.name }))}
            onCreate={async (name) => {
              const v = name.trim();
              if (!v) return;
              const created = await onCreateCategory(v);
              changeCategory(created.id);
            }}
            placeholder="Buscar o crear rubro"
            createLabel="Crear rubro"
          />
        </Field>
        <Field label="Proveedor (opcional)">
          <Combobox
            value={supplierId}
            onChange={setSupplierId}
            options={supplierOptions.map((s) => ({
              value: s.id,
              label: s.name,
            }))}
            onCreate={async (name) => {
              const v = name.trim();
              if (!v) return;
              const created = await onCreateSupplier(v);
              setSupplierId(created.id);
            }}
            placeholder="Buscar o crear proveedor"
            createLabel="Crear proveedor"
          />
        </Field>
        <Field label="Subrubro (opcional)" htmlFor="product-subcategory">
          <Combobox
            id="product-subcategory"
            value={selectedSubcategory?.id ?? ""}
            onChange={setSubcategoryId}
            disabled={subcategories.length === 0}
            options={[
              { value: "", label: "Sin subrubro" },
              ...subcategories.map(({ id, name }) => ({
                value: id,
                label: name,
              })),
            ]}
            placeholder="Buscar subrubro"
          />
        </Field>
        {!isFilmModel && (
          <Field label="Precio de costo">
            <Input
              inputMode="decimal"
              value={costInput}
              onChange={(e) => handleCostChange(e.target.value)}
            />
          </Field>
        )}
        {!isFilmModel && !isFilmPack && (
          <>
            <Field label="Porcentaje de ganancia">
              <Input
                type="number"
                value={margin}
                onChange={(e) => handleMarginChange(e.target.value)}
              />
            </Field>
            <Field label="Precio de venta">
              <Input
                inputMode="decimal"
                value={priceInput}
                onChange={(e) => handlePriceChange(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Al cambiar este precio se recalcula el porcentaje de ganancia.
              </p>
            </Field>
          </>
        )}
        {(isFilmModel || (isDuplicate && initial?.compatiblePhoneModel)) && (
          <Field label="Modelo de celular" htmlFor="product-film-model">
            <Input
              id="product-film-model"
              value={
                isEdit && isFilmModel && !phoneModel
                  ? initial?.requiresCutModel
                    ? "Se indica en cada venta"
                    : "Sin modelo"
                  : phoneModel
              }
              readOnly={isEdit}
              required={isDuplicate && isFilmModel}
              maxLength={100}
              onChange={(event) => setPhoneModel(event.target.value)}
            />
          </Field>
        )}
        {isFilmModel && (
          <>
            <Field label="Pack de láminas" htmlFor="product-film-pack">
              <Input
                id="product-film-pack"
                value={initial?.filmPack?.name ?? ""}
                readOnly
              />
            </Field>
            <Field
              label="Precio propio para este modelo (opcional)"
              htmlFor="product-film-price"
            >
              <Input
                id="product-film-price"
                inputMode="decimal"
                aria-describedby="product-film-price-help"
                aria-invalid={Number.isNaN(filmPriceOverrideAmountCents)}
                value={filmPriceInput}
                onChange={(event) => setFilmPriceInput(event.target.value)}
              />
              <p
                id="product-film-price-help"
                className="text-xs text-muted-foreground"
              >
                {Number.isNaN(filmPriceOverrideAmountCents)
                  ? "Ingresá un precio entre $0,01 y $21.474.836,47."
                  : filmBasePrice == null
                    ? "Podés fijar el precio base en la configuración del subrubro."
                    : `Si dejás el campo vacío, se aplica el precio base de ${formatAmountCentsAsARS(filmBasePrice)}.`}
              </p>
            </Field>
          </>
        )}
        {isFilmModel ? null : isEdit && initial ? (
          <Field label="Stock actual">
            <Input type="number" value={initial.stock} disabled />
          </Field>
        ) : (
          <Field label="Stock inicial" htmlFor="product-initial-stock">
            <Input
              id="product-initial-stock"
              type="number"
              min={MIN_PHYSICAL_STOCK}
              max={MAX_PHYSICAL_STOCK}
              step={1}
              required
              value={initialStockInput}
              onChange={(e) => setInitialStockInput(e.target.value)}
            />
          </Field>
        )}
        {!isFilmModel && (
          <Field label="Stock mínimo">
            <Input
              type="number"
              value={minStock}
              onChange={(e) => setMinStock(Number(e.target.value))}
            />
          </Field>
        )}
        {isDuplicate && !isFilmModel && (
          <Field label="Stock ideal (opcional)" htmlFor="product-ideal-stock">
            <Input
              id="product-ideal-stock"
              type="number"
              min={0}
              max={MAX_PHYSICAL_STOCK}
              step={1}
              value={idealStockInput}
              onChange={(event) => setIdealStockInput(event.target.value)}
            />
          </Field>
        )}
      </div>
      {initial && !isFilmPack && (
        <label className="flex items-center gap-2 text-sm">
          <Switch
            checked={saleEnabled}
            disabled={
              !saleEnabled &&
              !isFilmModel &&
              (price === 0 ||
                Boolean(
                  initial.duxProductType && initial.duxProductType !== "SIMPLE",
                ))
            }
            onCheckedChange={setSaleEnabled}
          />
          Habilitado para vender
        </label>
      )}
      {isEdit && (
        <p className="text-xs text-muted-foreground -mt-1">
          Los cambios afectan datos de catálogo y precios, no el historial ni el
          stock físico.
        </p>
      )}
      <DialogFooter>
        <Button variant="outline" onClick={onCancel}>
          Cancelar
        </Button>
        <Button onClick={() => void submit()} disabled={!canSave}>
          {isEdit ? "Guardar cambios" : "Guardar producto"}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

function formatPriceInput(value: number): string {
  return new Intl.NumberFormat("es-AR", {
    useGrouping: false,
    maximumFractionDigits: 2,
  }).format(value);
}

function Field({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor} className="text-xs text-muted-foreground">
        {label}
      </Label>
      {children}
    </div>
  );
}

interface ComboboxOption {
  value: string;
  label: string;
}
interface ComboboxProps {
  id?: string;
  disabled?: boolean;
  value: string;
  onChange: (v: string) => void;
  options: ComboboxOption[];
  onCreate?: (name: string) => void | Promise<void>;
  placeholder?: string;
  createLabel?: string;
}

function Combobox({
  id,
  disabled,
  value,
  onChange,
  options,
  onCreate,
  placeholder = "Buscar...",
  createLabel = "Crear",
}: ComboboxProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const triggerRef = useRef<HTMLButtonElement>(null);

  const selected = options.find((o) => o.value === value);
  const q = query.trim().toLowerCase();
  const filtered = q
    ? options.filter((o) => o.label.toLowerCase().includes(q))
    : options;
  const exact = options.some((o) => o.label.toLowerCase() === q);
  const canCreate = !!onCreate && q.length > 0 && !exact;

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          ref={triggerRef}
          id={id}
          type="button"
          disabled={disabled}
          className="flex h-9 w-full items-center justify-between rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
        >
          <span className={cn(!selected && "text-muted-foreground")}>
            {selected?.label ?? placeholder}
          </span>
          <ChevronsUpDown className="h-4 w-4 opacity-50 ml-2 shrink-0" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="p-0 w-[calc(var(--radix-popover-trigger-width)/var(--interface-scale))]"
        align="start"
        sideOffset={4}
      >
        <div className="flex items-center border-b border-border px-2">
          <Search className="h-4 w-4 text-muted-foreground shrink-0" />
          <Input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && canCreate) {
                e.preventDefault();
                void onCreate?.(query);
                setQuery("");
                setOpen(false);
              }
            }}
            placeholder={placeholder}
            className="border-0 shadow-none focus-visible:ring-0 h-9"
          />
        </div>
        <div className="max-h-60 overflow-y-auto py-1">
          {filtered.length === 0 && !canCreate && (
            <div className="px-3 py-2 text-sm text-muted-foreground">
              Sin resultados
            </div>
          )}
          {filtered.map((o) => (
            <button
              key={o.value}
              type="button"
              onClick={() => {
                onChange(o.value);
                setOpen(false);
                setQuery("");
              }}
              className="w-full flex items-center gap-2 px-3 py-2 text-sm text-left hover:bg-muted/60"
            >
              <Check
                className={cn(
                  "h-4 w-4",
                  value === o.value ? "opacity-100" : "opacity-0",
                )}
              />
              <span className="flex-1 truncate">{o.label}</span>
            </button>
          ))}
          {canCreate && (
            <button
              type="button"
              onClick={() => {
                void onCreate?.(query);
                setQuery("");
                setOpen(false);
              }}
              className="w-full flex items-center gap-2 px-3 py-2 text-sm text-left hover:bg-muted/60 border-t border-border text-primary"
            >
              <Plus className="h-4 w-4" />
              <span className="truncate">
                {createLabel} «{query.trim()}»
              </span>
            </button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
