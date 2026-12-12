import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { useRef } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { SaleCatalogItem } from "@/lib/contracts";
import { formatARS } from "@/lib/formatters";
import { stockRepository } from "@/lib/repositories";
import { getCartItemKey } from "@/lib/sale-cart";
import { cn } from "@/lib/utils";

type CatalogFilterOption = [id: string, name: string];

type ProductCatalogDialogProps<Item extends SaleCatalogItem> = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocus: () => void;
  search: string;
  onSearchChange: (value: string) => void;
  onSearchSubmit: () => void;
  categories: CatalogFilterOption[];
  categoryId?: string;
  onCategoryChange: (id?: string) => void;
  subcategories: CatalogFilterOption[];
  subcategoryId?: string;
  onSubcategoryChange: (id?: string) => void;
  items: Item[];
  description: string;
  amountHeading: string;
  getAmount: (item: Item) => number | undefined;
  getStock?: (item: Item) => number;
  itemsLoading?: boolean;
  onRetryItems?: () => void;
  pricesLoading?: boolean;
  pricesError?: boolean;
  onSelect: (item: Item) => void;
  page: number;
  offset: number;
  total: number;
  hasNextPage: boolean;
  onPageChange: (page: number) => void;
};

export function ProductCatalogDialog<Item extends SaleCatalogItem>({
  open,
  onOpenChange,
  returnFocus,
  search,
  onSearchChange,
  onSearchSubmit,
  categories,
  categoryId,
  onCategoryChange,
  subcategories,
  subcategoryId,
  onSubcategoryChange,
  items,
  description,
  amountHeading,
  getAmount,
  getStock = getCatalogStock,
  itemsLoading,
  onRetryItems,
  pricesLoading,
  pricesError,
  onSelect,
  page,
  offset,
  total,
  hasNextPage,
  onPageChange,
}: ProductCatalogDialogProps<Item>) {
  const searchRef = useRef<HTMLInputElement>(null);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="min-w-0 gap-3 p-4 sm:max-w-5xl sm:gap-4 sm:p-6"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          searchRef.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocus();
        }}
      >
        <DialogHeader className="pr-6">
          <DialogTitle>Buscar productos</DialogTitle>
          <DialogDescription className="sr-only">
            {description}
          </DialogDescription>
        </DialogHeader>

        <form
          className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,12rem)_minmax(0,14rem)]"
          onSubmit={(event) => {
            event.preventDefault();
            onSearchSubmit();
          }}
        >
          <div className="relative col-span-2 min-w-0 sm:col-span-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              ref={searchRef}
              value={search}
              onChange={(event) => onSearchChange(event.target.value)}
              aria-label="Buscar por nombre, código, código de barras o modelo de celular"
              placeholder="Nombre, código, barras o modelo"
              autoComplete="off"
              className="border-muted-foreground/55 pl-9"
            />
          </div>
          <CatalogFilter
            label="Filtrar por rubro"
            allLabel="Todos los rubros"
            options={categories}
            value={categoryId}
            onChange={onCategoryChange}
          />
          <CatalogFilter
            label="Filtrar por subrubro"
            allLabel="Todos los subrubros"
            options={subcategories}
            value={subcategoryId}
            onChange={onSubcategoryChange}
          />
        </form>

        {pricesError && (
          <p role="status" className="text-sm text-destructive">
            No se pudieron consultar los precios.
          </p>
        )}

        <div
          key={page}
          className="min-w-0 max-h-[min(54dvh,32rem)] overflow-auto rounded-md border border-border"
        >
          <table
            className="w-full text-sm"
            aria-busy={
              itemsLoading || (items.length > 0 && Boolean(pricesLoading))
            }
          >
            <thead className="sticky top-0 z-10 bg-muted text-left">
              <tr className="border-b border-border">
                <th scope="col" className="w-25 px-2 py-2 font-medium sm:px-3">
                  Código
                </th>
                <th scope="col" className="px-2 py-2 font-medium sm:px-3">
                  Producto
                </th>
                <th
                  scope="col"
                  className="px-2 py-2 text-right font-medium sm:px-3"
                >
                  Stock
                </th>
                <th
                  scope="col"
                  className="whitespace-nowrap px-2 py-2 text-right font-medium sm:px-3"
                >
                  {amountHeading}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {items.map((item) => {
                const stock = getStock(item);
                const amount = getAmount(item);
                return (
                  <tr
                    key={getCartItemKey(item)}
                    className="cursor-pointer hover:bg-muted/60 focus-within:bg-muted/60"
                    onClick={() => onSelect(item)}
                  >
                    <td className="break-all px-2 py-2 align-middle text-muted-foreground tabular-nums sm:px-3">
                      {item.barcode || "—"}
                    </td>
                    <td className="p-0">
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          onSelect(item);
                        }}
                        className="w-full px-2 py-2 text-left [overflow-wrap:anywhere] focus-visible:outline-ring sm:px-3"
                      >
                        {item.name}
                      </button>
                    </td>
                    <td
                      className={cn(
                        "px-2 py-2 text-right align-middle tabular-nums sm:px-3",
                        stock <= 0 && "text-destructive",
                      )}
                    >
                      {stock}
                    </td>
                    <td className="whitespace-nowrap px-2 py-2 text-right align-middle tabular-nums sm:px-3">
                      {amount === undefined ? "—" : formatARS(amount)}
                    </td>
                  </tr>
                );
              })}
              {items.length === 0 && (
                <tr>
                  <td
                    colSpan={4}
                    className="px-3 py-8 text-center text-muted-foreground"
                  >
                    {itemsLoading ? (
                      <span role="status">Cargando productos…</span>
                    ) : onRetryItems ? (
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <span role="status">
                          No se pudieron cargar los productos.
                        </span>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={onRetryItems}
                        >
                          Reintentar
                        </Button>
                      </div>
                    ) : (
                      "No hay productos que coincidan con la búsqueda y los filtros."
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
          <span role="status">
            {total
              ? `${offset + 1}–${offset + items.length} de ${total}`
              : "0 resultados"}
          </span>
          {total > items.length && (
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label="Página anterior"
                disabled={page === 0}
                onClick={() => onPageChange(page - 1)}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span>Página {page + 1}</span>
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label="Página siguiente"
                disabled={!hasNextPage}
                onClick={() => onPageChange(page + 1)}
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function CatalogFilter({
  label,
  allLabel,
  options,
  value,
  onChange,
}: {
  label: string;
  allLabel: string;
  options: CatalogFilterOption[];
  value?: string;
  onChange: (id?: string) => void;
}) {
  return (
    <Select
      value={value ?? "all"}
      onValueChange={(id) => onChange(id === "all" ? undefined : id)}
      disabled={!value && options.length === 0}
    >
      <SelectTrigger
        aria-label={label}
        className="min-w-0 gap-2 border-muted-foreground/55 [&>span]:min-w-0 [&>svg]:shrink-0"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">{allLabel}</SelectItem>
        {options.map(([id, name]) => (
          <SelectItem key={id} value={id}>
            {name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function getCatalogStock(item: SaleCatalogItem): number {
  if (item.itemType === "Product")
    return stockRepository.getAvailableStock(item);
  if (!item.items.length) return 0;

  return Math.max(
    0,
    Math.min(
      ...item.items.map((component) =>
        Math.floor(
          (component.availableStock ?? component.stock ?? 0) / component.qty,
        ),
      ),
    ),
  );
}
