import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardToolbar } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatAmountCentsAsARS } from "@/lib/money";
import { getReportRangeLabel } from "@/lib/report-exports";
import {
  reportsRepository,
  type ReportDateRange,
  type SalesClassificationFilters,
  type SalesClassificationGrouping,
  type SalesClassificationTotals,
} from "@/lib/repositories/reports-repository";
import { settingsRepository } from "@/lib/repositories/settings-repository";

const count = new Intl.NumberFormat("es-AR");
const groupingOptions = [
  { id: "category", label: "Por rubro" },
  { id: "subcategory", label: "Por subrubro" },
] as const;

function TotalsCells({ totals }: { totals: SalesClassificationTotals }) {
  const className = "whitespace-nowrap px-4 py-3 text-right tabular-nums";
  return (
    <>
      <td className={className}>{count.format(totals.salesCount)}</td>
      <td className={className}>{count.format(totals.units)}</td>
      <td className={className}>
        {formatAmountCentsAsARS(totals.revenueAmountCents)}
      </td>
      <td className={className}>
        {totals.profitAmountCents === null
          ? "No disponible"
          : formatAmountCentsAsARS(totals.profitAmountCents)}
      </td>
    </>
  );
}

export function SalesClassificationReport({
  dates,
}: {
  dates: ReportDateRange;
}) {
  const [groupBy, setGroupBy] =
    useState<SalesClassificationGrouping>("category");
  const [filters, setFilters] = useState<SalesClassificationFilters>({});
  const { categoryId, subcategoryId } = filters;
  const settings = useQuery({
    queryKey: ["settings"],
    queryFn: settingsRepository.getSettings,
  });
  const { data, isPending, isError } = useQuery({
    queryKey: ["reports", "sales-by-classification", dates, groupBy, filters],
    queryFn: () =>
      reportsRepository.getSalesByClassification(dates, groupBy, filters),
  });
  const categories = settings.data?.categories ?? [];
  const subcategories = categories
    .filter(({ id }) => !categoryId || id === categoryId)
    .flatMap((category) =>
      (category.subcategories ?? []).map(({ id, name }) => ({
        id,
        label: categoryId ? name : `${category.name} / ${name}`,
      })),
    );
  const bySubcategory = groupBy === "subcategory";
  const isFiltered = Boolean(categoryId || subcategoryId);

  return (
    <Card aria-busy={isPending}>
      <CardToolbar className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold app-card-title">
            Ventas y ganancias por rubro
          </h2>
          <p className="text-xs text-muted-foreground">
            Ventas entregadas · {getReportRangeLabel(dates)}
          </p>
        </div>
        <div
          role="group"
          aria-label="Agrupar ventas"
          className="flex gap-1 print:hidden"
        >
          {groupingOptions.map(({ id, label }) => (
            <Button
              key={id}
              type="button"
              size="sm"
              variant={groupBy === id ? "default" : "outline"}
              aria-pressed={groupBy === id}
              onClick={() => setGroupBy(id)}
            >
              {label}
            </Button>
          ))}
        </div>
      </CardToolbar>
      <CardToolbar className="grid gap-3 pt-0 sm:grid-cols-2 print:hidden">
        <Select
          value={categoryId ?? "all"}
          onValueChange={(value) =>
            setFilters(value === "all" ? {} : { categoryId: value })
          }
          disabled={!categories.length}
        >
          <SelectTrigger aria-label="Filtrar por rubro">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los rubros</SelectItem>
            {categories.map(({ id, name }) => (
              <SelectItem key={id} value={id}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={subcategoryId ?? "all"}
          onValueChange={(value) =>
            setFilters((current) => ({
              ...current,
              subcategoryId: value === "all" ? undefined : value,
            }))
          }
          disabled={!subcategories.length}
        >
          <SelectTrigger aria-label="Filtrar por subrubro">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los subrubros</SelectItem>
            {subcategories.map(({ id, label }) => (
              <SelectItem key={id} value={id}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </CardToolbar>
      {settings.isError && (
        <p className="px-5 pb-4 text-sm text-destructive" role="alert">
          No se pudieron cargar los rubros y subrubros.
        </p>
      )}
      {isPending ? (
        <p className="px-5 py-4 text-sm text-muted-foreground" role="status">
          Cargando informe...
        </p>
      ) : isError ? (
        <p className="px-5 py-4 text-sm text-destructive" role="alert">
          No se pudo cargar el informe por rubro.
        </p>
      ) : data.rows.length === 0 ? (
        <p className="px-5 py-4 text-sm text-muted-foreground" role="status">
          {isFiltered
            ? "No hay ventas entregadas para estos filtros."
            : "No hay ventas entregadas en este período."}
        </p>
      ) : (
        <>
          <div className="max-h-[640px] overflow-auto">
            <table
              className="w-full min-w-[640px] text-sm"
              aria-label={
                bySubcategory ? "Ventas por subrubro" : "Ventas por rubro"
              }
            >
              <thead className="sticky top-0 border-b border-border bg-card">
                <tr>
                  <th scope="col" className="app-table-heading px-4 text-left">
                    Rubro
                  </th>
                  {bySubcategory && (
                    <th
                      scope="col"
                      className="app-table-heading px-4 text-left"
                    >
                      Subrubro
                    </th>
                  )}
                  <th
                    scope="col"
                    className="app-table-heading px-4 text-right"
                    title="Una venta puede aparecer en más de un grupo."
                  >
                    Comprobantes
                  </th>
                  <th scope="col" className="app-table-heading px-4 text-right">
                    Unidades
                  </th>
                  <th scope="col" className="app-table-heading px-4 text-right">
                    Ventas
                  </th>
                  <th scope="col" className="app-table-heading px-4 text-right">
                    Ganancia
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.rows.map((row) => (
                  <tr key={row.key}>
                    <td className="px-4 py-3 font-medium">
                      {row.categoryName}
                    </td>
                    {bySubcategory && (
                      <td className="px-4 py-3">
                        {row.subcategoryName ?? "—"}
                      </td>
                    )}
                    <TotalsCells totals={row} />
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t border-border bg-muted/40 font-medium">
                <tr>
                  <th
                    scope="row"
                    colSpan={bySubcategory ? 2 : 1}
                    className="px-4 text-left"
                  >
                    {isFiltered ? "Total filtrado" : "Total del período"}
                  </th>
                  <TotalsCells totals={data.summary} />
                </tr>
              </tfoot>
            </table>
          </div>
          {data.summary.profitAmountCents === null && (
            <p className="px-5 py-3 text-xs text-muted-foreground">
              La ganancia figura como «No disponible» cuando falta el costo
              histórico de alguna venta.
            </p>
          )}
        </>
      )}
    </Card>
  );
}
