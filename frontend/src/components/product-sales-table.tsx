import { formatAmountCentsAsARS } from "@/lib/money";
import type {
  ProductSalesReport,
  ProductSalesTotals,
} from "@/lib/repositories/reports-repository";

const percentage = new Intl.NumberFormat("es-AR", {
  style: "percent",
  maximumFractionDigits: 2,
});
const amount = (cents: number | null) =>
  cents === null ? "No disponible" : formatAmountCentsAsARS(cents);
const percent = (value: number) => percentage.format(value / 100);
const numericCell = "whitespace-nowrap px-4 py-3 text-right tabular-nums";
const columns = [
  "Unidades",
  "Facturación",
  "Monto vendido neto",
  "Costo total",
  "Margen",
  "Ganancia bruta",
  "Participación",
];

function AmountCells({ row }: { row: ProductSalesTotals }) {
  return (
    <>
      <td className={numericCell}>{row.qty}</td>
      <td className={numericCell}>{amount(row.revenueAmountCents)}</td>
      <td className={numericCell}>{amount(row.netAmountCents)}</td>
      <td className={numericCell}>{amount(row.costAmountCents)}</td>
      <td className={numericCell}>
        {row.marginPct === null ? "—" : percent(row.marginPct)}
      </td>
      <td className={numericCell}>{amount(row.profitAmountCents)}</td>
    </>
  );
}

export function ProductSalesTable({ rows, summary }: ProductSalesReport) {
  return (
    <>
      <div className="max-h-[640px] overflow-auto overscroll-x-contain print:max-h-none print:overflow-visible">
        <table
          aria-label="Ventas por producto"
          className="w-full min-w-[1040px] text-sm"
        >
          <thead className="sticky top-0 z-10 border-b border-border bg-card print:static">
            <tr>
              <th scope="col" className="app-table-heading text-left">
                Producto o combo
              </th>
              <th scope="col" className="app-table-heading text-left">
                Código
              </th>
              {columns.map((column) => (
                <th
                  key={column}
                  scope="col"
                  className="app-table-heading whitespace-nowrap text-right"
                >
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((row) => (
              <tr key={row.key}>
                <td className="min-w-52 px-4 py-3 font-medium">
                  {row.name}
                  {row.itemType === "Combo" && (
                    <span className="ml-2 text-xs text-accent">Combo</span>
                  )}
                  {row.components.length > 0 && (
                    <div className="mt-1 text-xs text-muted-foreground">
                      {row.components
                        .map(({ name, qty }) => `${qty}× ${name}`)
                        .join(" + ")}
                    </div>
                  )}
                </td>
                <td className="whitespace-nowrap px-4 py-3 tabular-nums">
                  {row.code || "—"}
                </td>
                <AmountCells row={row} />
                <td className={numericCell}>
                  <div className="flex items-center justify-end gap-2">
                    <div
                      className="h-1.5 w-16 overflow-hidden rounded-full bg-muted"
                      aria-hidden="true"
                    >
                      <div
                        className="h-full bg-brand"
                        style={{ width: `${row.participationPct}%` }}
                      />
                    </div>
                    {percent(row.participationPct)}
                  </div>
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td
                  colSpan={9}
                  className="px-5 py-8 text-center text-muted-foreground"
                >
                  No hay ventas confirmadas para los filtros aplicados.
                </td>
              </tr>
            )}
          </tbody>
          {rows.length > 0 && (
            <tfoot className="border-t border-border bg-muted/40 font-medium">
              <tr>
                <th scope="row" colSpan={2} className="px-4 py-3 text-left">
                  Totales
                </th>
                <AmountCells row={summary} />
                <td className={numericCell}>
                  {percent(summary.revenueAmountCents > 0 ? 100 : 0)}
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {summary.costAmountCents === null && (
        <p className="px-5 py-3 text-xs text-muted-foreground">
          El costo y la ganancia bruta figuran como «No disponible» si falta el
          costo histórico.
        </p>
      )}
    </>
  );
}
