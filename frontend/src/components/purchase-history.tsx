import {
  ChevronDown,
  ChevronRight,
  MoreHorizontal,
  Pencil,
  Printer,
  ArrowDown,
  Trash2,
  Undo2,
  Search,
} from "lucide-react";
import { useId, useMemo, useState } from "react";
import { StatusBadge } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { Purchase } from "@/lib/contracts";
import { formatARS, formatDateAR } from "@/lib/formatters";
import {
  emptyPurchaseHistoryFilters,
  filterPurchaseHistory,
  formatPurchaseProductName,
  purchaseProductOrder,
  purchaseSearchMatches,
  purchaseSearchTerms,
  summarizePurchaseItems,
  type PurchaseHistoryFilters,
} from "@/lib/purchase-history";
import { cn } from "@/lib/utils";
import {
  canShowLess,
  canShowMore,
  getNextVisibleCount,
  getVisibleItems,
  PAGE_LIST_INCREMENT,
} from "@/lib/visible-items";

type PurchaseActions = {
  registering: boolean;
  onPrint: (purchase: Purchase) => void;
  onEdit: (purchase: Purchase) => void;
  onEditDocument: (purchase: Purchase) => void;
  onRegister: (purchase: Purchase) => void;
  onCancel: (purchase: Purchase) => void;
  onDelete: (purchase: Purchase) => void;
};

export function PurchaseHistory({
  purchases,
  suppliers,
  ...actions
}: PurchaseActions & {
  purchases: Purchase[];
  suppliers: { id: string; name: string }[];
}) {
  const [filters, setFilters] = useState(emptyPurchaseHistoryFilters);
  const [visibleCount, setVisibleCount] = useState(PAGE_LIST_INCREMENT);
  const filtered = useMemo(
    () => filterPurchaseHistory(purchases, filters),
    [purchases, filters],
  );
  const visible = getVisibleItems(filtered, visibleCount);
  const supplierNames = useMemo(
    () => new Map(suppliers.map(({ id, name }) => [id, name])),
    [suppliers],
  );
  const historySuppliers = useMemo(() => {
    const ids = new Set(purchases.map(({ supplierId }) => supplierId));
    return suppliers.filter(({ id }) => ids.has(id));
  }, [purchases, suppliers]);
  const searchTerms = purchaseSearchTerms(filters.query);
  const updateFilters = (update: Partial<PurchaseHistoryFilters>) => {
    setFilters((previous) => ({ ...previous, ...update }));
    setVisibleCount(PAGE_LIST_INCREMENT);
  };
  const showMore = canShowMore(visibleCount, filtered.length);
  const showLess = canShowLess(
    visibleCount,
    PAGE_LIST_INCREMENT,
    filtered.length,
  );

  return (
    <Card>
      <CardHeader
        title="Historial de compras"
        className="border-b border-border"
      />
      <div className="flex flex-wrap items-end gap-3 border-b border-border px-4 py-3 sm:px-5">
        <div className="min-w-48 flex-1 space-y-1.5">
          <Label htmlFor="purchase-history-search">Buscar</Label>
          <div className="relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              id="purchase-history-search"
              className="pl-9"
              placeholder="Producto o N° de comprobante"
              value={filters.query}
              onChange={(event) => updateFilters({ query: event.target.value })}
            />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="purchase-history-from">Desde</Label>
          <Input
            id="purchase-history-from"
            type="date"
            value={filters.from}
            onChange={(event) => updateFilters({ from: event.target.value })}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="purchase-history-to">Hasta</Label>
          <Input
            id="purchase-history-to"
            type="date"
            value={filters.to}
            onChange={(event) => updateFilters({ to: event.target.value })}
          />
        </div>
        <div className="w-44 space-y-1.5">
          <Label htmlFor="purchase-history-supplier">Proveedor</Label>
          <Select
            value={filters.supplierId || "all"}
            onValueChange={(value) =>
              updateFilters({ supplierId: value === "all" ? "" : value })
            }
          >
            <SelectTrigger id="purchase-history-supplier">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos los proveedores</SelectItem>
              {historySuppliers.map(({ id, name }) => (
                <SelectItem key={id} value={id}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="w-32 space-y-1.5">
          <Label htmlFor="purchase-history-status">Estado</Label>
          <Select
            value={filters.status || "all"}
            onValueChange={(value) =>
              updateFilters({
                status:
                  value === "all"
                    ? ""
                    : (value as PurchaseHistoryFilters["status"]),
              })
            }
          >
            <SelectTrigger id="purchase-history-status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos</SelectItem>
              <SelectItem value="Pendiente">Borrador</SelectItem>
              <SelectItem value="Registrada">Registrada</SelectItem>
              <SelectItem value="Anulada">Anulada</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {Object.values(filters).some(Boolean) && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => updateFilters(emptyPurchaseHistoryFilters)}
          >
            Limpiar filtros
          </Button>
        )}
      </div>
      <div
        role="region"
        aria-label="Historial de compras"
        tabIndex={0}
        className="overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <table className="w-full min-w-[48rem] text-sm">
          <thead className="border-b border-border bg-card text-left text-foreground">
            <tr>
              <th scope="col" className="app-table-heading w-10">
                <span className="sr-only">Detalle</span>
              </th>
              <th
                scope="col"
                className="app-table-heading whitespace-nowrap font-medium"
              >
                Fecha
              </th>
              <th scope="col" className="app-table-heading font-medium">
                Proveedor
              </th>
              <th
                scope="col"
                className="app-table-heading whitespace-nowrap font-medium"
              >
                N° de comprobante
              </th>
              <th scope="col" className="app-table-heading font-medium">
                Productos
              </th>
              <th scope="col" className="app-table-heading font-medium">
                Estado
              </th>
              <th
                scope="col"
                className="app-table-heading text-right font-medium"
              >
                Total
              </th>
              <th scope="col" className="app-table-heading w-10">
                <span className="sr-only">Acciones</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {visible.map((purchase) => (
              <PurchaseHistoryRow
                key={purchase.id}
                purchase={purchase}
                supplierName={supplierNames.get(purchase.supplierId)}
                searchTerms={searchTerms}
                {...actions}
              />
            ))}
            {!visible.length && (
              <tr>
                <td
                  colSpan={8}
                  className="px-4 py-8 text-center text-muted-foreground"
                >
                  {purchases.length
                    ? "No hay compras que coincidan con los filtros."
                    : "Todavía no hay compras."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {(showMore || showLess) && (
        <div className="flex justify-center gap-2 border-t border-border px-5 py-3">
          {showMore && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                setVisibleCount((count) =>
                  getNextVisibleCount(
                    count,
                    PAGE_LIST_INCREMENT,
                    filtered.length,
                  ),
                )
              }
            >
              Ver más
            </Button>
          )}
          {showLess && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setVisibleCount(PAGE_LIST_INCREMENT)}
            >
              Ver menos
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}

function PurchaseHistoryRow({
  purchase,
  supplierName,
  searchTerms,
  ...actions
}: PurchaseActions & {
  purchase: Purchase;
  supplierName?: string;
  searchTerms: string[];
}) {
  const [expanded, setExpanded] = useState(false);
  const detailId = useId();
  const toggle = () => setExpanded((previous) => !previous);
  const status = purchase.status ?? "Registrada";
  const tone =
    status === "Registrada"
      ? "success"
      : status === "Pendiente"
        ? "warning"
        : "destructive";
  const { productCount, unitCount, names } = summarizePurchaseItems(
    purchase.items,
  );
  const extraCount = productCount - names.length;
  const preview = names.join(", ");
  const Icon = expanded ? ChevronDown : ChevronRight;

  return (
    <>
      <tr
        onClick={toggle}
        className={cn(
          "cursor-pointer border-b border-border/60 last:border-0 hover:bg-muted/30",
          expanded && "bg-muted/30",
          status === "Anulada" && "opacity-70",
        )}
      >
        <td className="pl-2">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-8"
            aria-label={
              expanded ? "Ocultar detalle de compra" : "Ver detalle de compra"
            }
            aria-expanded={expanded}
            aria-controls={expanded ? detailId : undefined}
            onClick={(event) => {
              event.stopPropagation();
              toggle();
            }}
          >
            <Icon aria-hidden="true" />
          </Button>
        </td>
        <td className="whitespace-nowrap px-4 py-3 tabular-nums text-muted-foreground">
          <time dateTime={purchase.date}>
            {formatDateAR(purchase.date + "T12:00:00Z")}
          </time>
        </td>
        <td className="px-4 py-3 font-medium">
          <span className="block max-w-[24ch] truncate" title={supplierName}>
            {supplierName ?? "—"}
          </span>
        </td>
        <td className="px-4 py-3 tabular-nums">
          <span
            className="block max-w-[24ch] truncate"
            title={purchase.documentNumber ?? undefined}
          >
            {purchase.documentNumber ?? "—"}
          </span>
        </td>
        <td className="px-4 py-3">
          <div className="whitespace-nowrap font-medium">
            {productCount} {productCount === 1 ? "producto" : "productos"} ·{" "}
            {unitCount} {unitCount === 1 ? "unidad" : "unidades"}
          </div>
          <div className="flex max-w-[28ch] gap-1 whitespace-nowrap text-xs text-muted-foreground">
            <span className="min-w-0 truncate" title={preview}>
              {preview || "—"}
            </span>
            {extraCount > 0 && (
              <span className="shrink-0">y {extraCount} más</span>
            )}
          </div>
        </td>
        <td className="whitespace-nowrap px-4 py-3">
          <StatusBadge tone={tone}>
            {status === "Pendiente" ? "Borrador" : status}
          </StatusBadge>
        </td>
        <td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums">
          {formatARS(purchase.total)}
        </td>
        <td className="px-2" onClick={(event) => event.stopPropagation()}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="size-8"
                aria-label="Acciones de compra"
              >
                <MoreHorizontal aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {status !== "Anulada" && (
                <DropdownMenuItem onSelect={() => actions.onPrint(purchase)}>
                  <Printer aria-hidden="true" /> Imprimir orden
                </DropdownMenuItem>
              )}
              {status === "Pendiente" && (
                <>
                  <DropdownMenuItem onClick={() => actions.onEdit(purchase)}>
                    <Pencil /> Editar
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={actions.registering}
                    onClick={() => actions.onRegister(purchase)}
                  >
                    <ArrowDown /> Registrar (ingresa stock)
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="text-destructive focus:text-destructive"
                    onClick={() => actions.onDelete(purchase)}
                  >
                    <Trash2 /> Eliminar borrador
                  </DropdownMenuItem>
                </>
              )}
              {status === "Registrada" && (
                <>
                  <DropdownMenuItem
                    onClick={() => actions.onEditDocument(purchase)}
                  >
                    <Pencil /> Editar N° de comprobante
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className="text-destructive focus:text-destructive"
                    onClick={() => actions.onCancel(purchase)}
                  >
                    <Undo2 /> Anular compra
                  </DropdownMenuItem>
                </>
              )}
              {status === "Anulada" && (
                <DropdownMenuItem disabled>Sin acciones</DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </td>
      </tr>
      {expanded && (
        <tr className="border-b border-border/60 bg-muted/30 last:border-0">
          <td colSpan={8} className="p-3 sm:px-10">
            <div
              id={detailId}
              className="rounded-md border border-border bg-card"
            >
              <table
                aria-label="Productos de la compra"
                className="w-full text-sm"
              >
                <thead className="border-b border-border bg-muted/30">
                  <tr>
                    <th scope="col" className="px-4 py-2 text-left font-medium">
                      Producto
                    </th>
                    <th
                      scope="col"
                      className="px-4 py-2 text-right font-medium"
                    >
                      Cantidad
                    </th>
                    <th
                      scope="col"
                      className="whitespace-nowrap px-4 py-2 text-right font-medium"
                    >
                      Costo unitario
                    </th>
                    <th
                      scope="col"
                      className="px-4 py-2 text-right font-medium"
                    >
                      Subtotal
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {[...purchase.items]
                    .sort((a, b) =>
                      purchaseProductOrder.compare(a.name, b.name),
                    )
                    .map((item, index) => (
                      <tr
                        key={item.productId + ":" + index}
                        className={cn(
                          "border-b border-border/60 last:border-0",
                          searchTerms.length > 0 &&
                            purchaseSearchMatches(item.name, searchTerms) &&
                            "bg-accent/10",
                        )}
                      >
                        <td className="px-4 py-2">
                          {formatPurchaseProductName(item.name)}
                        </td>
                        <td className="px-4 py-2 text-right tabular-nums">
                          {item.qty}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums">
                          {formatARS(item.cost)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums">
                          {formatARS(item.qty * item.cost)}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
              {status === "Anulada" && purchase.cancelReason && (
                <p className="border-t border-border px-4 py-2 text-xs text-destructive">
                  Motivo de anulación: {purchase.cancelReason}
                </p>
              )}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
