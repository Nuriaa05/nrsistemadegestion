import { useNavigate, useSearch } from "@tanstack/react-router";
import { ProfitReportPage } from "@/components/profit-report";
import { ReportBarChart } from "@/components/report-bar-chart";
import { RankingSortControl } from "@/components/ranking-sort-control";
import { ProductSalesTable } from "@/components/product-sales-table";
import { SaleCutReport } from "@/components/sale-cut-report";
import {
  dateRangeToReportSearch,
  getProfitDaySearch,
  getProfitReportDates,
  reportViewLabels,
  type ReportSearch,
  type ReportView,
} from "@/lib/profit-reports";
import { buildReportDateRange } from "@/lib/report-exports";
import { Card, CardToolbar, CardFooter } from "@/components/ui/card";
import { ReportKpiCard } from "@/components/report-kpi-card";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { SalesClassificationFilters } from "@/lib/repositories/reports-repository";
import { settingsRepository } from "@/lib/repositories/settings-repository";
import { ReportDateRangePicker } from "@/components/report-date-range-picker";
import { downloadCSV, type CsvCell } from "@/lib/csv";
import { buildSalesExportRows } from "@/lib/data-export";
import { downloadAuditedCSV } from "@/lib/export-audit";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { formatARS } from "@/lib/formatters";
import {
  buildFilmPackConsumptionExportRows,
  buildTopProductsExportRows,
  getReportRangeLabel,
  getTopProductsSortLabel,
} from "@/lib/report-exports";
import {
  reportsRepository,
  type ReportRange,
  type ReportDateRange,
  type ReportsPeriod,
  type TopProductsSort,
} from "@/lib/repositories";
import {
  canShowLess,
  canShowMore,
  getNextVisibleCount,
  getVisibleItems,
  REPORT_PREVIEW_INCREMENT,
} from "@/lib/visible-items";
import {
  Download,
  FileSpreadsheet,
  FileText,
  Package,
  ReceiptText,
  ShoppingCart,
  TrendingUp,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

const reportRangeOptions: Array<{ id: ReportRange; label: string }> = [
  { id: "all", label: "Todo el tiempo" },
  { id: "30d", label: "30 días" },
  { id: "90d", label: "90 días" },
  { id: "year", label: "12 meses" },
];

export function ReportesPage() {
  const search = useSearch({ from: "/reportes" });
  const navigate = useNavigate({ from: "/reportes" });
  const view = search.vista ?? "ventas";
  const profitGrouping = search.agrupacion ?? "day";
  const [rememberedDates, setRememberedDates] = useState<
    Partial<Record<ReportView, ReportDateRange>>
  >({});
  const selectedDates = useMemo(() => {
    if (search.desde && search.hasta)
      return buildReportDateRange(search.desde, search.hasta);
    return undefined;
  }, [search.desde, search.hasta]);
  const profitDates = getProfitReportDates(
    view === "ganancias" ? selectedDates : rememberedDates.ganancias,
  );
  const activeDates = view === "ganancias" ? profitDates : selectedDates;

  const changeDates = (range: ReportDateRange | undefined) => {
    void navigate({
      search: (previous: ReportSearch) => ({
        ...previous,
        ...dateRangeToReportSearch(range),
      }),
      replace: true,
    });
  };
  const changeView = (value: ReportView) => {
    if (value === view) return;
    setRememberedDates((previous) => ({ ...previous, [view]: activeDates }));
    const incoming =
      value === "ganancias"
        ? getProfitReportDates(rememberedDates.ganancias)
        : rememberedDates[value];
    void navigate({
      search: (previous: ReportSearch) => ({
        ...previous,
        vista: value,
        ...dateRangeToReportSearch(incoming),
      }),
    });
  };
  const navigation = (
    <div
      role="group"
      aria-label="Tipo de reporte"
      className="flex w-full gap-6 border-b border-border print:hidden"
    >
      {(Object.keys(reportViewLabels) as ReportView[]).map((value) => (
        <button
          key={value}
          type="button"
          className={cn(
            "-mb-px min-h-10 border-b-2 px-1 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
            view === value
              ? "border-primary text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground",
          )}
          aria-pressed={view === value}
          onClick={() => changeView(value)}
        >
          {reportViewLabels[value]}
        </button>
      ))}
    </div>
  );
  if (view === "ganancias") {
    return (
      <ProfitReportPage
        dates={profitDates}
        groupBy={profitGrouping}
        navigation={navigation}
        onDayChange={(day) =>
          void navigate({
            search: (previous: ReportSearch) => ({
              ...previous,
              ...getProfitDaySearch(day),
            }),
            replace: true,
          })
        }
        onGroupingChange={(group) =>
          void navigate({
            search: (previous: ReportSearch) => ({
              ...previous,
              agrupacion: group,
              ...dateRangeToReportSearch(profitDates),
            }),
          })
        }
      />
    );
  }
  return (
    <ReportsContent
      dateRange={selectedDates}
      onDateRangeChange={changeDates}
      navigation={navigation}
      period={search.periodo ?? "hour"}
      onPeriodChange={(periodo) =>
        void navigate({
          search: (previous: ReportSearch) => ({ ...previous, periodo }),
        })
      }
    />
  );
}

function ReportsContent({
  dateRange,
  onDateRangeChange,
  navigation,
  period,
  onPeriodChange,
}: {
  dateRange?: ReportDateRange;
  onDateRangeChange: (dates: ReportDateRange | undefined) => void;
  navigation: ReactNode;
  period: ReportsPeriod;
  onPeriodChange: (period: ReportsPeriod) => void;
}) {
  const [reportRange, setReportRange] = useState<ReportRange>("all");
  const reportFilter = dateRange ?? reportRange;
  const reportLabel = getReportRangeLabel(reportFilter);
  const exportDates = dateRangeToReportSearch(dateRange);
  const exportRange = dateRange
    ? `${exportDates.desde}-${exportDates.hasta}`
    : reportRange;
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const exportContext = `${JSON.stringify(reportFilter)}/${period}`;
  const exportGeneration = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    exportGeneration.current += 1;
  }, [exportContext]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [rankingSort, setRankingSort] = useState<TopProductsSort>("quantity");
  const [productFilters, setProductFilters] =
    useState<SalesClassificationFilters>({});
  const { categoryId, subcategoryId } = productFilters;
  const [detailScope, setDetailScope] = useState<"bucket" | "all">("bucket");
  const [isExportingSales, setIsExportingSales] = useState(false);
  const [visibleBestSellingCount, setVisibleBestSellingCount] = useState(
    REPORT_PREVIEW_INCREMENT,
  );
  const [visibleConsumptionCount, setVisibleConsumptionCount] = useState(
    REPORT_PREVIEW_INCREMENT,
  );
  const periodOptions = useMemo(() => reportsRepository.getPeriodOptions(), []);
  const commercialSummaryQuery = useQuery({
    queryKey: ["reports", "commercial", dateRange],
    queryFn: () => reportsRepository.getCommercialSummary(dateRange),
    placeholderData: keepPreviousData,
  });
  const salesDatasetQuery = useQuery({
    queryKey: ["reports", "sales-series", period, dateRange],
    queryFn: () => reportsRepository.getSalesReport(period, dateRange),
    placeholderData: keepPreviousData,
  });
  const bestSellingQuery = useQuery({
    queryKey: [
      "reports",
      "product-sales",
      reportFilter,
      rankingSort,
      productFilters,
    ],
    queryFn: () =>
      reportsRepository.getProductSalesReport(
        reportFilter,
        rankingSort,
        productFilters,
      ),
  });
  const settingsQuery = useQuery({
    queryKey: ["settings"],
    queryFn: settingsRepository.getSettings,
  });
  const categories = settingsQuery.data?.categories ?? [];
  const subcategories = categories
    .filter(({ id }) => !categoryId || id === categoryId)
    .flatMap((category) =>
      (category.subcategories ?? []).map(({ id, name }) => ({
        id,
        label: categoryId ? name : `${category.name} / ${name}`,
      })),
    );
  const productConsumptionQuery = useQuery({
    queryKey: ["reports", "film-pack-consumption", reportFilter],
    queryFn: () =>
      reportsRepository.getProductConsumption(reportFilter, {
        filmPacksOnly: true,
      }),
    placeholderData: keepPreviousData,
  });
  const paymentBreakdownQuery = useQuery({
    queryKey: ["reports", "payment-methods", dateRange],
    queryFn: () => reportsRepository.getPaymentBreakdown(dateRange),
    placeholderData: keepPreviousData,
  });

  const data = useMemo(
    () => salesDatasetQuery.data?.points ?? [],
    [salesDatasetQuery.data],
  );
  const meta =
    salesDatasetQuery.data?.meta ?? reportsRepository.getPeriodMeta(period);
  const total = useMemo(() => data.reduce((s, d) => s + d.v, 0), [data]);
  const avg = data.length > 0 ? Math.round(total / data.length) : 0;
  const max = data.length > 0 ? Math.max(...data.map((d) => d.v)) : 0;

  const selected = selectedIdx !== null ? (data[selectedIdx] ?? null) : null;
  const detailProductsQuery = useQuery({
    queryKey: [
      "reports",
      "top-products",
      "detail",
      detailScope,
      selected?.from,
      selected?.to,
      rankingSort,
      dateRange,
    ],
    queryFn: () => {
      if (detailScope === "all") {
        return reportsRepository.getBestSellingProducts({
          ...(dateRange ?? { range: "all" }),
          sort: rankingSort,
        });
      }
      if (!selected) return Promise.resolve([]);

      return reportsRepository.getBestSellingProducts({
        from: selected.from,
        to: selected.to,
        sort: rankingSort,
      });
    },
    enabled: selected !== null,
  });
  const detailProducts = detailProductsQuery.data ?? [];
  const detailUnits = detailProducts.reduce((sum, item) => sum + item.qty, 0);
  const detailRevenue = detailProducts.reduce(
    (sum, item) => sum + item.total,
    0,
  );
  const bestSelling = useMemo(
    () => bestSellingQuery.data?.rows ?? [],
    [bestSellingQuery.data],
  );
  const visibleBestSelling = useMemo(
    () => getVisibleItems(bestSelling, visibleBestSellingCount),
    [bestSelling, visibleBestSellingCount],
  );
  const productConsumption = useMemo(
    () => productConsumptionQuery.data ?? [],
    [productConsumptionQuery.data],
  );
  const visibleConsumption = useMemo(
    () => getVisibleItems(productConsumption, visibleConsumptionCount),
    [productConsumption, visibleConsumptionCount],
  );
  const soldItemQty = bestSellingQuery.data?.summary.qty ?? 0;
  const consumedProductQty = productConsumption.reduce(
    (sum, item) => sum + item.deliveredQty,
    0,
  );
  const byPayment = paymentBreakdownQuery.data ?? [];
  const commercialSummary = commercialSummaryQuery.data;
  const isLoading =
    commercialSummaryQuery.isLoading ||
    salesDatasetQuery.isLoading ||
    productConsumptionQuery.isLoading ||
    paymentBreakdownQuery.isLoading;
  const hasError =
    commercialSummaryQuery.error ||
    salesDatasetQuery.error ||
    productConsumptionQuery.error ||
    paymentBreakdownQuery.error;
  const isRefreshing =
    commercialSummaryQuery.isFetching ||
    salesDatasetQuery.isFetching ||
    bestSellingQuery.isFetching ||
    productConsumptionQuery.isFetching ||
    paymentBreakdownQuery.isFetching;
  const dateControls = (
    <>
      <ReportDateRangePicker
        value={dateRange}
        disabled={isLoading}
        onChange={(range) => {
          onDateRangeChange(range);
          setSelectedIdx(null);
          setDetailScope("bucket");
        }}
      />
      <span role="status" className="sr-only">
        {isRefreshing
          ? "Actualizando reportes..."
          : dateRange
            ? `Período: ${getReportRangeLabel(dateRange)}`
            : "Sin filtro de fechas."}
      </span>
    </>
  );

  useEffect(() => {
    setVisibleBestSellingCount(REPORT_PREVIEW_INCREMENT);
  }, [reportFilter, rankingSort, productFilters]);

  useEffect(() => {
    setVisibleConsumptionCount(REPORT_PREVIEW_INCREMENT);
  }, [reportFilter]);

  const handleSelectPeriod = (id: ReportsPeriod) => {
    onPeriodChange(id);
    setSelectedIdx(null);
    setDetailScope("bucket");
  };

  const handleSelectBar = (i: number) => {
    if (salesDatasetQuery.isFetching || salesDatasetQuery.isPlaceholderData)
      return;
    if (selectedIdx === i) {
      setSelectedIdx(null);
      return;
    }

    setSelectedIdx(i);
    setDetailScope("bucket");
  };

  const exportPeriodCSV = () => {
    const rows: CsvCell[][] = [
      ["Periodo", meta.title],
      ["Fechas", dateRange ? getReportRangeLabel(dateRange) : meta.subtitle],
      ["Bucket", "Total ARS"],
    ];
    data.forEach((d) => rows.push([d.fullLabel, d.v]));
    rows.push(["", ""], ["Total", total], ["Promedio", avg]);
    void downloadAuditedCSV(
      "report-sales-summary",
      `reporte-${dateRange ? exportRange : period}.csv`,
      rows,
      data.length,
    );
  };

  const exportTopProductsCSV = () => {
    if (!bestSellingQuery.data) return;
    const rows = [
      ["Rango", reportLabel],
      ["Criterio", getTopProductsSortLabel(rankingSort)],
      [
        "Rubro",
        categories.find(({ id }) => id === categoryId)?.name ?? "Todos",
      ],
      [
        "Subrubro",
        subcategories.find(({ id }) => id === subcategoryId)?.label ?? "Todos",
      ],
      [],
      ...buildTopProductsExportRows(bestSellingQuery.data),
    ];
    void downloadAuditedCSV(
      "report-sales-by-product",
      `productos-vendidos-${exportRange}-${rankingSort}.csv`,
      rows,
      bestSellingQuery.data.rows.length,
    );
  };

  const exportConsumptionCSV = () => {
    const rows = [
      ["Rango", reportLabel],
      [],
      ...buildFilmPackConsumptionExportRows(productConsumption),
    ];
    void downloadAuditedCSV(
      "report-film-pack-consumption",
      `consumo-packs-laminas-${exportRange}.csv`,
      rows,
      productConsumption.length,
    );
  };

  const exportSalesCSV = async () => {
    if (isExportingSales) return;

    setIsExportingSales(true);
    const generation = exportGeneration.current;
    try {
      const sales = await reportsRepository.getSalesExport(reportFilter);
      if (!mounted.current || exportGeneration.current !== generation) return;
      const rows: CsvCell[][] = [
        ["Rango", reportLabel],
        [],
        ...buildSalesExportRows(sales),
      ];
      downloadCSV(`ventas-${exportRange}.csv`, rows);
    } catch {
      if (mounted.current && exportGeneration.current === generation)
        toast.error("No se pudo exportar el listado completo de ventas.");
    } finally {
      if (mounted.current) setIsExportingSales(false);
    }
  };

  if (isLoading) {
    return (
      <AppShell
        title="Reportes"
        subtitle="Análisis comercial e indicadores"
        actions={dateControls}
      >
        {navigation}
        <Card className="app-card-body text-sm text-muted-foreground">
          <p className="mt-3">Cargando reportes...</p>
        </Card>
      </AppShell>
    );
  }

  if (hasError || !commercialSummary) {
    return (
      <AppShell
        title="Reportes"
        subtitle="Análisis comercial e indicadores"
        actions={dateControls}
      >
        {navigation}
        <Card className="app-card-body text-sm">
          <p className="mt-3 text-destructive">
            No se pudieron cargar los reportes.
          </p>
          <Button
            variant="outline"
            size="sm"
            className="ml-3"
            onClick={() => {
              void commercialSummaryQuery.refetch();
              void salesDatasetQuery.refetch();
              void productConsumptionQuery.refetch();
              void paymentBreakdownQuery.refetch();
            }}
          >
            Reintentar
          </Button>
        </Card>
      </AppShell>
    );
  }

  const { day: previousDay, period: previousPeriod } =
    commercialSummary.comparison ?? {};
  const salesCount =
    commercialSummary.deliveredSalesCount + commercialSummary.pendingSalesCount;
  const comparisonHint = dateRange ? reportLabel : "Mes actual hasta hoy";
  const comparingPeriod = commercialSummaryQuery.isPlaceholderData;

  return (
    <AppShell
      title="Reportes"
      subtitle="Análisis comercial e indicadores"
      actions={
        <>
          {dateControls}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" disabled={isRefreshing}>
                <Download /> Exportar
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>Exportar a CSV</DropdownMenuLabel>
              <DropdownMenuItem
                disabled={salesDatasetQuery.isFetching}
                onClick={exportPeriodCSV}
              >
                <FileSpreadsheet /> Período actual ({meta.title})
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={bestSellingQuery.isFetching || !bestSellingQuery.data}
                onClick={exportTopProductsCSV}
              >
                <FileSpreadsheet /> Productos vendidos ({reportLabel})
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={productConsumptionQuery.isFetching}
                onClick={exportConsumptionCSV}
              >
                <FileSpreadsheet /> Consumo de packs de láminas
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={isExportingSales || isRefreshing}
                onClick={() => void exportSalesCSV()}
              >
                <FileSpreadsheet />
                {isExportingSales
                  ? "Preparando ventas..."
                  : "Listado completo de ventas"}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => window.print()}>
                <FileText /> Imprimir / PDF
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      }
    >
      <p className="hidden print:block text-sm">
        Período:{" "}
        {dateRange
          ? getReportRangeLabel(dateRange)
          : "Vista sin filtro de fechas"}
      </p>
      {navigation}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
        <ReportKpiCard
          metricColor={dateRange ? "teal" : "indigo"}
          icon={<ReceiptText className="size-4" aria-hidden="true" />}
          label={dateRange ? "Cantidad de ventas" : "Ventas hoy"}
          hint={dateRange ? reportLabel : undefined}
          value={
            dateRange
              ? String(salesCount)
              : formatARS(commercialSummary.dailyTotal)
          }
          current={dateRange ? salesCount : commercialSummary.dailyTotal}
          previous={
            dateRange
              ? previousPeriod?.salesCount
              : previousDay
                ? previousDay.totalAmountCents / 100
                : undefined
          }
          previousDates={dateRange ? previousPeriod : previousDay}
          isRefreshing={comparingPeriod}
        />
        <ReportKpiCard
          icon={<TrendingUp className="size-4" aria-hidden="true" />}
          label={dateRange ? "Ventas del período" : "Ventas del mes"}
          hint={comparisonHint}
          value={formatARS(commercialSummary.monthlyTotal)}
          current={commercialSummary.monthlyTotal}
          previous={
            previousPeriod ? previousPeriod.totalAmountCents / 100 : undefined
          }
          previousDates={previousPeriod}
          isRefreshing={comparingPeriod}
        />
        <ReportKpiCard
          metricColor="teal"
          icon={<Package className="size-4" aria-hidden="true" />}
          label="Unidades vendidas"
          hint={comparisonHint}
          value={commercialSummary.unitsSold.toLocaleString("es-AR")}
          current={commercialSummary.unitsSold}
          previous={previousPeriod?.unitsSold}
          previousDates={previousPeriod}
          isRefreshing={comparingPeriod}
        />
        <ReportKpiCard
          metricColor="violet"
          icon={<ShoppingCart className="size-4" aria-hidden="true" />}
          label={dateRange ? "Compras del período" : "Compras del mes"}
          hint={comparisonHint}
          value={formatARS(commercialSummary.monthlyPurchases)}
          current={commercialSummary.monthlyPurchases}
          previous={
            previousPeriod
              ? previousPeriod.purchasesAmountCents / 100
              : undefined
          }
          previousDates={previousPeriod}
          isRefreshing={comparingPeriod}
          neutral
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-5">
        <Card
          className="bg-sidebar border-sidebar-border app-card-body"
          aria-busy={salesDatasetQuery.isFetching}
        >
          <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
            <div className="space-y-2">
              <div>
                <h2 className="font-semibold app-card-title">{meta.title}</h2>
                <div className="text-xs text-muted-foreground">
                  {salesDatasetQuery.isFetching ? (
                    <span role="status">Actualizando datos...</span>
                  ) : (
                    meta.subtitle
                  )}
                </div>
              </div>
            </div>
            {!dateRange && (
              <div className="inline-flex rounded-md border border-border bg-muted/40 p-0.5 print:hidden">
                {periodOptions.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    aria-pressed={period === o.id}
                    onClick={() => handleSelectPeriod(o.id)}
                    className={cn(
                      "px-3 py-1.5 text-xs font-medium rounded transition-colors",
                      period === o.id
                        ? "bg-foreground text-background"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-3 gap-3 mb-4">
            <Mini label="Total" value={formatARS(total)} />
            <Mini label="Promedio" value={formatARS(avg)} />
            <Mini label="Pico" value={formatARS(max)} />
          </div>

          <div className="h-64 overflow-x-auto">
            <ReportBarChart
              data={data}
              selectedIdx={selectedIdx}
              onSelect={handleSelectBar}
            />
          </div>

          {selected && (
            <div className="mt-5 border border-border rounded-lg bg-muted/30 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
                    Detalle
                  </div>
                  <div className="text-sm font-semibold">
                    {detailScope === "all"
                      ? dateRange
                        ? getReportRangeLabel(dateRange)
                        : "Todo el tiempo"
                      : selected.fullLabel}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {detailUnits} unidades · Total vendido:{" "}
                    <span className="text-foreground font-medium tabular-nums">
                      {formatARS(
                        detailScope === "all" ? detailRevenue : selected.v,
                      )}
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2 print:hidden">
                  <RankingSortControl
                    value={rankingSort}
                    onChange={setRankingSort}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setDetailScope((current) =>
                        current === "all" ? "bucket" : "all",
                      )
                    }
                  >
                    {detailScope === "all"
                      ? "Ver período seleccionado"
                      : dateRange
                        ? "Ver todo el rango"
                        : "Ver todo el tiempo"}
                  </Button>
                  <button
                    type="button"
                    onClick={() => setSelectedIdx(null)}
                    className="text-muted-foreground hover:text-foreground p-1 rounded hover:bg-muted"
                    aria-label="Cerrar detalle"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {detailProductsQuery.isLoading && (
                <div className="rounded-md border border-border bg-card p-3 text-sm text-muted-foreground">
                  Cargando detalle...
                </div>
              )}
              {detailProductsQuery.isError && (
                <div className="rounded-md border border-border bg-card p-3 text-sm text-destructive">
                  No se pudo cargar el detalle de este período.
                </div>
              )}
              {!detailProductsQuery.isLoading &&
                !detailProductsQuery.isError &&
                detailProducts.length === 0 && (
                  <div className="rounded-md border border-border bg-card p-3 text-sm text-muted-foreground">
                    No hay productos vendidos en este período.
                  </div>
                )}
              {detailProducts.length > 0 && (
                <div className="max-h-64 overflow-y-auto rounded-md border border-border bg-card">
                  <table className="w-full min-w-[520px] text-sm">
                    <thead className="sticky top-0 bg-card text-left text-sm text-foreground">
                      <tr>
                        <th className="px-3 py-2 font-medium">
                          Producto o combo
                        </th>
                        <th className="px-3 py-2 text-right font-medium">
                          Unidades
                        </th>
                        <th className="px-3 py-2 text-right font-medium">
                          Total
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {detailProducts.map((item) => (
                        <tr
                          key={`${item.itemType ?? "Product"}:${item.name}`}
                          className="border-t border-border/60"
                        >
                          <td className="px-3 py-2.5">
                            <div className="font-medium">{item.name}</div>
                            {item.itemType === "Combo" &&
                              !!item.components?.length && (
                                <div className="mt-0.5 text-xs text-muted-foreground">
                                  {item.components
                                    .map(
                                      (component) =>
                                        `${component.qty}x ${component.productName}`,
                                    )
                                    .join(" + ")}
                                </div>
                              )}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums">
                            {item.qty}
                          </td>
                          <td className="px-3 py-2.5 text-right font-medium tabular-nums">
                            {formatARS(item.total)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {!selected && (
            <div className="mt-3 text-[11px] text-muted-foreground print:hidden">
              Hacé clic en una barra para ver el detalle.
            </div>
          )}
        </Card>
        <Card className="app-card-body">
          <h2 className="font-semibold mb-1 app-card-title">
            Ventas por método de pago
          </h2>
          <div className="text-xs text-muted-foreground mb-4">
            {dateRange ? getReportRangeLabel(dateRange) : "Todo el tiempo"}
          </div>
          <div className="flex h-3 rounded-full overflow-hidden">
            {byPayment.map((p) => (
              <div
                key={p.label}
                className={p.color}
                style={{ width: `${p.pct}%` }}
              />
            ))}
          </div>
          <ul className="mt-4 space-y-2 text-sm">
            {byPayment.map((p) => (
              <li key={p.label} className="flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <span className={`h-2.5 w-2.5 rounded-sm ${p.color}`} />
                  {p.label}
                </span>
                <span className="text-muted-foreground tabular-nums">
                  {p.pct}%
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card aria-busy={bestSellingQuery.isFetching}>
        <CardToolbar className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold app-card-title">
              Ventas por producto
            </h2>
            <div className="text-xs text-muted-foreground mt-0.5">
              {reportLabel} · {getTopProductsSortLabel(rankingSort)} ·{" "}
              {bestSellingQuery.isFetching ? (
                <span role="status">Actualizando datos...</span>
              ) : (
                `${soldItemQty} unidades`
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            {!dateRange && (
              <div className="inline-flex rounded-md border border-border bg-muted/40 p-0.5">
                {reportRangeOptions.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={reportRange === option.id}
                    onClick={() => setReportRange(option.id)}
                    className={cn(
                      "rounded px-2.5 py-1.5 text-xs font-medium transition-colors",
                      reportRange === option.id
                        ? "bg-foreground text-background"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            )}
            <RankingSortControl value={rankingSort} onChange={setRankingSort} />
            <Button
              variant="outline"
              size="sm"
              disabled={bestSellingQuery.isFetching || !bestSellingQuery.data}
              onClick={exportTopProductsCSV}
            >
              <Download /> Exportar
            </Button>
          </div>
        </CardToolbar>
        <CardToolbar className="justify-start pt-0 print:hidden">
          <Select
            value={categoryId ?? "all"}
            onValueChange={(value) =>
              setProductFilters(value === "all" ? {} : { categoryId: value })
            }
            disabled={!categories.length}
          >
            <SelectTrigger
              aria-label="Filtrar por rubro"
              className="w-56 max-w-full gap-2 [&>span]:min-w-0 [&>svg]:shrink-0"
            >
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
              setProductFilters((current) => ({
                ...current,
                subcategoryId: value === "all" ? undefined : value,
              }))
            }
            disabled={!subcategories.length}
          >
            <SelectTrigger
              aria-label="Filtrar por subrubro"
              className="w-64 max-w-full gap-2 [&>span]:min-w-0 [&>svg]:shrink-0"
            >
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
        {settingsQuery.isError && (
          <p className="px-5 py-3 text-sm text-destructive" role="alert">
            No se pudieron cargar los rubros y subrubros.
          </p>
        )}
        {bestSellingQuery.isError && (
          <div
            className="flex items-center gap-3 px-5 py-3 text-sm"
            role="alert"
          >
            <p className="text-destructive">No se pudo cargar el informe.</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void bestSellingQuery.refetch()}
            >
              Reintentar
            </Button>
          </div>
        )}
        {bestSellingQuery.data && (
          <ProductSalesTable
            rows={visibleBestSelling}
            summary={bestSellingQuery.data.summary}
          />
        )}
        <ReportProgressiveControls
          visibleCount={visibleBestSellingCount}
          total={bestSelling.length}
          onMore={() =>
            setVisibleBestSellingCount((current) =>
              getNextVisibleCount(
                current,
                REPORT_PREVIEW_INCREMENT,
                bestSelling.length,
              ),
            )
          }
          onLess={() => setVisibleBestSellingCount(REPORT_PREVIEW_INCREMENT)}
        />
      </Card>

      <SaleCutReport dates={dateRange} />

      <Card aria-busy={productConsumptionQuery.isFetching}>
        <CardToolbar className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold app-card-title">
              Consumo de packs de láminas
            </h2>
            <div className="text-xs text-muted-foreground mt-0.5">
              {reportLabel} ·{" "}
              {productConsumptionQuery.isFetching ? (
                <span role="status">Actualizando datos...</span>
              ) : (
                `${consumedProductQty} unidades usadas`
              )}
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="print:hidden"
            disabled={productConsumptionQuery.isFetching}
            onClick={exportConsumptionCSV}
          >
            <Download /> Exportar
          </Button>
        </CardToolbar>
        <div className="max-h-[640px] overflow-auto overscroll-x-contain print:max-h-none print:overflow-visible">
          <table
            className="w-full text-sm"
            aria-label="Consumo de packs de láminas"
          >
            <thead className="sticky top-0 z-10 text-left text-sm text-foreground border-b border-border bg-card print:static">
              <tr>
                <th className="app-table-heading font-medium">
                  Pack de láminas
                </th>
                <th className="app-table-heading font-medium text-right">
                  Unidades usadas
                </th>
              </tr>
            </thead>
            <tbody>
              {visibleConsumption.map((item) => (
                <tr
                  key={item.productId}
                  className="border-b border-border/60 last:border-0"
                >
                  <td className="px-5 py-3 font-medium">{item.name}</td>
                  <td className="px-5 py-3 text-right tabular-nums font-semibold">
                    {item.deliveredQty}
                  </td>
                </tr>
              ))}
              {visibleConsumption.length === 0 && (
                <tr>
                  <td
                    colSpan={2}
                    className="px-5 py-8 text-center text-muted-foreground"
                  >
                    No se usaron láminas de ningún pack en este período.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <ReportProgressiveControls
          visibleCount={visibleConsumptionCount}
          total={productConsumption.length}
          onMore={() =>
            setVisibleConsumptionCount((current) =>
              getNextVisibleCount(
                current,
                REPORT_PREVIEW_INCREMENT,
                productConsumption.length,
              ),
            )
          }
          onLess={() => setVisibleConsumptionCount(REPORT_PREVIEW_INCREMENT)}
        />
      </Card>

      <div className="text-xs text-muted-foreground">
        Catálogo activo: {commercialSummary.productCount} productos ·
        Comprobantes internos · No incluye facturación fiscal.
      </div>
    </AppShell>
  );
}

function ReportProgressiveControls({
  visibleCount,
  total,
  onMore,
  onLess,
}: {
  visibleCount: number;
  total: number;
  onMore: () => void;
  onLess: () => void;
}) {
  const showMore = canShowMore(visibleCount, total);
  const showLess = canShowLess(visibleCount, REPORT_PREVIEW_INCREMENT, total);

  if (!showMore && !showLess) return null;

  return (
    <CardFooter className="flex justify-center gap-2 print:hidden">
      {showMore && (
        <Button type="button" variant="outline" size="sm" onClick={onMore}>
          Ver más
        </Button>
      )}
      {showLess && (
        <Button type="button" variant="outline" size="sm" onClick={onLess}>
          Ver menos
        </Button>
      )}
    </CardFooter>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-md bg-muted/40 border border-border px-3 py-2">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="break-words text-sm font-semibold tabular-nums mt-0.5">
        {value}
      </div>
    </div>
  );
}
