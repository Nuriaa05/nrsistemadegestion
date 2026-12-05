import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { dataExportOptions } from "@/lib/data-export";
import { exportAuditQueryKey, getExportAudit } from "@/lib/export-audit";
import { formatDateTimeAR } from "@/lib/formatters";

const sectionLabels = new Map<string, string>([
  ...dataExportOptions.map(({ id, label }): [string, string] => [id, label]),
  ["stock-below-minimum", "Stock bajo mínimo"],
  ["report-sales-summary", "Resumen de ventas"],
  ["report-sales-by-product", "Ventas por producto"],
  ["report-film-pack-consumption", "Consumo de packs de láminas"],
  ["report-sales", "Detalle de ventas"],
  ["report-gross-profit", "Ganancia bruta"],
  ["report-sale-profits", "Ventas y ganancia bruta"],
]);

export function DataExportHistory() {
  const [cursors, setCursors] = useState<number[]>([]);
  const before = cursors.at(-1);
  const { data, isPending, isError } = useQuery({
    queryKey: [...exportAuditQueryKey, before],
    queryFn: () => getExportAudit(before),
  });

  return (
    <section className="mt-5 space-y-3 border-t pt-4">
      <h3 className="text-sm font-medium">Historial de exportaciones</h3>
      {isPending && <p className="text-sm text-muted-foreground">Cargando…</p>}
      {isError && (
        <p role="alert" className="text-sm text-destructive">
          No se pudo consultar el historial de exportaciones.
        </p>
      )}
      {data && data.entries.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Todavía no hay exportaciones registradas.
        </p>
      )}
      {data && data.entries.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-y text-muted-foreground">
              <tr>
                <th scope="col" className="app-table-heading">
                  Fecha y hora
                </th>
                <th scope="col" className="app-table-heading">
                  Usuario
                </th>
                <th scope="col" className="app-table-heading">
                  Sección
                </th>
                <th scope="col" className="app-table-heading text-right">
                  Registros
                </th>
              </tr>
            </thead>
            <tbody>
              {data.entries.map((entry) => (
                <tr key={entry.id} className="border-b">
                  <td className="px-5 py-2 whitespace-nowrap">
                    {formatDateTimeAR(entry.createdAt)}
                  </td>
                  <td className="px-5 py-2">{entry.actor}</td>
                  <td className="px-5 py-2">
                    {sectionLabels.get(entry.section) ?? entry.section}
                  </td>
                  <td className="px-5 py-2 text-right tabular-nums">
                    {entry.rowCount}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {(before !== undefined || data?.nextBefore != null) && (
        <div className="flex justify-end gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={before === undefined}
            onClick={() => setCursors((current) => current.slice(0, -1))}
          >
            Más recientes
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={data?.nextBefore == null}
            onClick={() => {
              const next = data?.nextBefore;
              if (next != null) setCursors((current) => [...current, next]);
            }}
          >
            Más antiguas
          </Button>
        </div>
      )}
    </section>
  );
}
