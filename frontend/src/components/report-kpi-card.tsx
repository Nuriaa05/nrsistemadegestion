import type { ComponentProps } from "react";
import { KpiCard } from "@/components/ui/card";
import { getReportRangeLabel } from "@/lib/report-exports";
import type { ReportDateRange } from "@/lib/repositories/reports-repository";
import { cn } from "@/lib/utils";

const percent = new Intl.NumberFormat("es-AR", {
  style: "percent",
  maximumFractionDigits: 1,
  signDisplay: "exceptZero",
});

export function ReportKpiCard({
  current,
  previous,
  previousDates,
  neutral = false,
  isRefreshing = false,
  hint,
  ...props
}: ComponentProps<typeof KpiCard> & {
  current: number | null;
  previous?: number | null;
  previousDates?: ReportDateRange | null;
  neutral?: boolean;
  isRefreshing?: boolean;
}) {
  const hasComparison = !isRefreshing && previous !== undefined;
  const change =
    current === null || previous == null
      ? null
      : previous === 0
        ? current === 0
          ? 0
          : null
        : (current - previous) / Math.abs(previous);
  const direction =
    change === null || Math.round(Math.abs(change) * 1000) === 0
      ? 0
      : Math.sign(change);
  const description = previousDates
    ? `Período anterior: ${getReportRangeLabel(previousDates)}`
    : "Período anterior de igual duración";
  const unavailable =
    current !== null && previous === 0
      ? "Sin base anterior"
      : "Sin comparación";

  return (
    <KpiCard
      {...props}
      badge={
        hasComparison && (
          <span
            title={description}
            className={cn(
              "rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums",
              neutral || direction === 0
                ? "bg-muted text-muted-foreground"
                : direction > 0
                  ? "bg-success/10 text-success"
                  : "bg-destructive/10 text-destructive",
            )}
          >
            {change === null ? (
              unavailable
            ) : (
              <>
                {direction !== 0 && (
                  <span aria-hidden="true">{direction > 0 ? "↑ " : "↓ "}</span>
                )}
                {percent.format(change)}
              </>
            )}
          </span>
        )
      }
      hint={
        hint || hasComparison ? (
          <>
            {hint && <span className="block">{hint}</span>}
            {hasComparison && (
              <span className="block">
                vs. período anterior de igual duración
              </span>
            )}
          </>
        ) : undefined
      }
    />
  );
}
