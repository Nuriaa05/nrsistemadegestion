import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { formatAmountCentsAsARS } from "@/lib/money";
import { dateRangeToReportSearch } from "@/lib/profit-reports";
import { getReportShortcut } from "@/lib/report-date-range";
import { reportsRepository } from "@/lib/repositories/reports-repository";

const participationFormatter = new Intl.NumberFormat("es-AR", {
  style: "percent",
  maximumFractionDigits: 2,
});

export function DashboardTopProducts() {
  const dates = getReportShortcut("thisMonth");
  const ranking = useQuery({
    queryKey: ["reports", "product-sales", dates, "quantity", {}],
    queryFn: () => reportsRepository.getProductSalesReport(dates, "quantity"),
  });
  const products = ranking.data?.rows.slice(0, 5) ?? [];

  return (
    <Card className="dashboard-card overflow-hidden">
      <CardHeader
        title="Top de productos del mes"
        action={
          <Button asChild variant="ghost" size="sm">
            <Link
              to="/reportes"
              search={{ vista: "ventas", ...dateRangeToReportSearch(dates) }}
            >
              Ver reporte <ArrowUpRight className="size-3" aria-hidden="true" />
            </Link>
          </Button>
        }
      />
      {ranking.isError ? (
        <div
          className="flex flex-wrap items-center gap-2 px-5 pb-4 text-sm"
          role="status"
        >
          No se pudo cargar el ranking.
          <Button
            size="sm"
            variant="outline"
            onClick={() => void ranking.refetch()}
          >
            Reintentar
          </Button>
        </div>
      ) : ranking.isPending ? (
        <p className="px-5 pb-4 text-sm text-muted-foreground" role="status">
          Cargando productos…
        </p>
      ) : products.length === 0 ? (
        <p className="px-5 pb-4 text-sm text-muted-foreground">
          Todavía no hay productos vendidos este mes.
        </p>
      ) : (
        <ol
          role="list"
          className="divide-y divide-border border-t border-border"
        >
          {products.map((product, index) => (
            <li
              key={product.key}
              className="grid grid-cols-[1.5rem_minmax(0,1fr)] items-start gap-2 px-5 py-3 text-sm"
            >
              <span className="grid size-6 place-items-center rounded-full bg-muted text-xs font-semibold tabular-nums">
                <span className="sr-only">Puesto </span>
                <span>{index + 1}</span>
              </span>
              <div className="min-w-0 space-y-1">
                <p className="font-medium [overflow-wrap:anywhere]">
                  {product.name}
                </p>
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs tabular-nums text-muted-foreground max-[360px]:flex-col max-[360px]:items-start">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span>
                      {product.qty.toLocaleString("es-AR")}{" "}
                      {product.qty === 1 ? "unidad" : "unidades"}
                    </span>
                    <span className="font-medium text-foreground">
                      {formatAmountCentsAsARS(product.revenueAmountCents)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div
                      aria-hidden="true"
                      className="h-1.5 w-12 overflow-hidden rounded-full bg-muted"
                    >
                      <div
                        className="h-full rounded-full bg-chart-bar-active"
                        style={{ width: `${product.participationPct}%` }}
                      />
                    </div>
                    <span className="min-[361px]:w-[7ch] min-[361px]:text-right">
                      {participationFormatter.format(
                        product.participationPct / 100,
                      )}
                    </span>
                    <span className="sr-only">de la facturación del mes</span>
                  </div>
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
