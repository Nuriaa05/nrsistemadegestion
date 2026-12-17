import { pricingContextLabel } from "@/lib/price-lists";
import { Card, CardHeader, CardToolbar } from "@/components/ui/card";
import { useSearch } from "@tanstack/react-router";
import {
  skipToken,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { AppShell, StatusBadge } from "@/components/app-shell";
import { SaleFiscalDialog } from "@/components/sale-fiscal-dialog";
import { InvoiceWhatsAppDialog } from "@/components/invoice-whatsapp-dialog";
import { SaleBillingBatchDialog } from "@/components/sale-billing-batch-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { type Sale } from "@/lib/contracts";
import { SaleReceiptDocument } from "@/components/sale-receipt-document";
import {
  billing,
  fiscalEnvironmentLabel,
  invoiceForEnvironment,
  type BillingSettings,
} from "@/lib/billing";
import { formatARS, formatDateTimeAR } from "@/lib/formatters";
import { shareableInvoice } from "@/lib/invoice-whatsapp";
import {
  salesRepository,
  settingsRepository,
  type DeliveryFilter,
} from "@/lib/repositories";
import {
  formatCardPayment,
  getPaymentFilterOptions,
} from "@/lib/payment-methods";
import { SalePaymentCommission } from "@/components/sale-payment-commission";
import { CombinedSalePaymentSummary } from "@/components/combined-sale-payment";
import { fetchSaleReceipt, printReceiptBySaleId } from "@/lib/desktop-printer";
import {
  canShowLess,
  canShowMore,
  getNextVisibleCount,
  getVisibleItems,
  PAGE_LIST_INCREMENT,
} from "@/lib/visible-items";
import {
  CheckCircle2,
  Eye,
  FileText,
  Files,
  Zap,
  MessageCircle,
  MoreHorizontal,
  Printer,
  Search,
  Truck,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

const SALES_FETCH_PAGE_SIZE = 200;

export function VentasPage() {
  const queryClient = useQueryClient();
  const search = useSearch({ from: "/ventas" });
  const [categoryId, setCategoryId] = useState("");
  const [subcategoryId, setSubcategoryId] = useState("");
  const salesQuery = useInfiniteQuery({
    queryKey: ["sales", "history", categoryId, subcategoryId],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      salesRepository.findAll({
        take: SALES_FETCH_PAGE_SIZE,
        skip: pageParam,
        categoryId: categoryId || undefined,
        subcategoryId: subcategoryId || undefined,
      }),
    getNextPageParam: (lastPage, allPages) =>
      lastPage.length === SALES_FETCH_PAGE_SIZE
        ? allPages.length * SALES_FETCH_PAGE_SIZE
        : undefined,
  });
  const settingsQuery = useQuery({
    queryKey: ["settings"],
    queryFn: () => settingsRepository.getSettings(),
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
  const fiscalSettings = useQuery({
    queryKey: ["billing", "settings"],
    queryFn: billing.settings,
    retry: false,
  });
  const automaticMutation = useMutation({
    mutationFn: ({ environment, automatic }: BillingSettings) =>
      billing.setAutomatic(environment, !automatic),
    onSuccess: (settings) => {
      queryClient.setQueryData(["billing", "settings"], settings);
      setAutomaticReview(null);
      toast.success(
        settings.automatic
          ? "Facturación automática activada."
          : "Facturación automática desactivada.",
      );
    },
    onError: (error) => toast.error(error.message),
  });
  const deliverMutation = useMutation({
    mutationFn: (id: string) => salesRepository.deliver(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["sales"] });
      void queryClient.invalidateQueries({ queryKey: ["stock"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] });
      void queryClient.invalidateQueries({ queryKey: ["reports"] });
    },
  });
  const cancelMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      salesRepository.cancel(id, reason),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["sales"] });
      void queryClient.invalidateQueries({ queryKey: ["stock"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] });
      void queryClient.invalidateQueries({ queryKey: ["reports"] });
    },
  });
  const sales = useMemo(
    () => salesQuery.data?.pages.flat() ?? [],
    [salesQuery.data],
  );
  const [q, setQ] = useState("");
  const [date, setDate] = useState("");
  const [payment, setPayment] = useState<"all" | string>("all");
  const [quick, setQuick] = useState<DeliveryFilter>(search.entrega ?? "all");
  const [viewing, setViewing] = useState<Sale | null>(null);
  const receiptPreview = useQuery({
    queryKey: ["sale-receipt-preview", viewing?.id],
    queryFn: viewing ? () => fetchSaleReceipt(viewing.id) : skipToken,
    retry: false,
  });
  const [billingSale, setBillingSale] = useState<Sale | null>(null);
  const [sharingSale, setSharingSale] = useState<Sale | null>(null);
  const [selectedSales, setSelectedSales] = useState<Set<string>>(new Set());
  const [batchReview, setBatchReview] = useState<{
    sales: Sale[];
    settings: BillingSettings;
  } | null>(null);
  const [automaticReview, setAutomaticReview] =
    useState<BillingSettings | null>(null);
  const [delivering, setDelivering] = useState<Sale | null>(null);
  const [cancelling, setCancelling] = useState<Sale | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [printingSaleId, setPrintingSaleId] = useState<string | null>(null);
  const [visibleSalesCount, setVisibleSalesCount] =
    useState(PAGE_LIST_INCREMENT);

  const filtered = useMemo(
    () =>
      salesRepository.filter(sales, {
        delivery: quick,
        payment,
        date,
        query: q,
      }),
    [sales, q, date, payment, quick],
  );

  useEffect(() => {
    setVisibleSalesCount(PAGE_LIST_INCREMENT);
  }, [q, date, payment, quick, categoryId, subcategoryId]);

  const fiscalConfig = fiscalSettings.data;
  const environment = fiscalConfig?.environment;
  useEffect(() => {
    setSelectedSales(new Set());
  }, [q, date, payment, quick, categoryId, subcategoryId, environment]);

  const batchBlock = (sale: Sale) => {
    if (!fiscalConfig?.enabled || !fiscalConfig.issueDate)
      return "Habilitá la facturación electrónica.";
    if (invoiceForEnvironment(sale.fiscalDocuments, environment))
      return "Revisá el comprobante desde el menú de la venta.";
    if (sale.status !== "Confirmada" || sale.total <= 0)
      return "La venta debe estar confirmada y tener un total mayor a cero.";
    if (
      Math.round(sale.total * 100) >=
      fiscalConfig.recipientIdentificationLimitCents
    ) {
      return "El importe requiere identificar al receptor. Facturá esta venta de forma individual.";
    }
  };

  const visibleSales = useMemo(
    () => getVisibleItems(filtered, visibleSalesCount),
    [filtered, visibleSalesCount],
  );
  const eligibleVisibleSales = visibleSales.filter((sale) => !batchBlock(sale));
  const pickedSales = filtered.filter(
    (sale) => selectedSales.has(sale.id) && !batchBlock(sale),
  );
  const selectedVisibleCount = eligibleVisibleSales.filter((sale) =>
    selectedSales.has(sale.id),
  ).length;
  const allVisibleSelected =
    eligibleVisibleSales.length > 0 &&
    selectedVisibleCount === eligibleVisibleSales.length;

  const selectSales = (ids: string[], checked: boolean) => {
    setSelectedSales((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  };

  const reviewBatch = async () => {
    const result = await fiscalSettings.refetch();
    const settings = result.data;
    if (
      result.error ||
      !settings?.enabled ||
      settings.environment !== environment
    ) {
      toast.error("Revisá el ambiente fiscal antes de facturar las ventas.");
      return;
    }
    setBatchReview({ sales: pickedSales, settings });
  };

  const counts = useMemo(() => salesRepository.getCounts(sales), [sales]);
  const paymentOptions = useMemo(() => {
    const options = getPaymentFilterOptions(
      settingsQuery.data?.paymentMethods ?? [],
      sales,
    );
    return payment !== "all" && !options.includes(payment)
      ? [...options, payment]
      : options;
  }, [settingsQuery.data?.paymentMethods, sales, payment]);
  const markDelivered = async (s: Sale) => {
    await deliverMutation.mutateAsync(s.id);
    setDelivering(null);
    toast.success("Venta marcada como entregada.");
  };

  const annul = async (s: Sale, reason: string) => {
    await cancelMutation.mutateAsync({ id: s.id, reason });
    setCancelling(null);
    setCancelReason("");
    toast.success(
      s.items.some((item) => item.cutModels?.length)
        ? `Venta ${s.number} anulada. Se registró el descarte de las láminas cortadas.`
        : `Venta ${s.number} anulada.`,
    );
  };

  const reprint = async (s: Sale) => {
    if (printingSaleId) return;

    setPrintingSaleId(s.id);
    try {
      await printReceiptBySaleId({
        saleId: s.id,
        source: "history",
        printerBridge: window.retailCore?.printer,
      });
      toast.success(`Comprobante ${s.number} enviado a impresión.`);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "No se pudo imprimir el comprobante.",
      );
    } finally {
      setPrintingSaleId(null);
    }
  };

  return (
    <AppShell title="Comprobantes de venta">
      {settingsQuery.isLoading && (
        <Card className="app-card-body text-sm text-muted-foreground">
          Cargando ventas...
        </Card>
      )}
      {!settingsQuery.isLoading &&
        (settingsQuery.error ? (
          <Card className="app-card-body text-sm text-destructive">
            No se pudieron cargar las ventas.
          </Card>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "all", label: "Todas" },
                  { id: "Pendiente", label: "Pendientes" },
                  { id: "Entregado", label: "Entregadas" },
                  { id: "Anulada", label: "Anuladas" },
                ] as { id: DeliveryFilter; label: string }[]
              ).map((t) => (
                <button
                  key={t.id}
                  onClick={() => setQuick(t.id)}
                  className={cn(
                    "px-3 py-1.5 text-xs font-medium rounded-md border transition-colors",
                    quick === t.id
                      ? "bg-foreground text-background border-foreground"
                      : "bg-card text-muted-foreground border-muted-foreground/55 hover:text-foreground",
                  )}
                >
                  {t.label}{" "}
                  <span className="ml-1 opacity-70 tabular-nums">
                    {counts[t.id]}
                  </span>
                </button>
              ))}
            </div>

            <Card>
              <CardHeader
                title="Ventas registradas"
                description={
                  fiscalSettings.isError
                    ? "No se pudo consultar el ambiente fiscal."
                    : fiscalConfig
                      ? `${fiscalEnvironmentLabel[fiscalConfig.environment]}${fiscalConfig.enabled ? "" : " · Emisión desactivada en Configuración"}`
                      : undefined
                }
                action={
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={
                        !fiscalConfig?.enabled || automaticMutation.isPending
                      }
                      onClick={() =>
                        fiscalConfig && setAutomaticReview(fiscalConfig)
                      }
                    >
                      <Zap aria-hidden="true" /> Facturación automática
                      <StatusBadge
                        tone={fiscalConfig?.automatic ? "success" : "muted"}
                      >
                        {fiscalConfig?.automatic ? "Activada" : "Desactivada"}
                      </StatusBadge>
                    </Button>
                    <Button
                      size="sm"
                      disabled={
                        !pickedSales.length || fiscalSettings.isFetching
                      }
                      onClick={() => void reviewBatch()}
                    >
                      <Files aria-hidden="true" /> Facturar seleccionadas
                      {pickedSales.length > 0 && ` (${pickedSales.length})`}
                    </Button>
                  </div>
                }
              />
              <CardToolbar className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 pt-0">
                <div className="relative sm:col-span-2">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    aria-label="Buscar ventas por comprobante, producto, cliente o celular"
                    placeholder="Comprobante, producto, cliente o celular"
                    className="border-muted-foreground/55 pl-9"
                  />
                </div>
                <Input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="border-muted-foreground/55"
                />
                <Select
                  value={payment}
                  onValueChange={(v) => setPayment(v as typeof payment)}
                >
                  <SelectTrigger className="border-muted-foreground/55">
                    <SelectValue placeholder="Método de pago" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todos los pagos</SelectItem>
                    {paymentOptions.map((option) => (
                      <SelectItem key={option} value={option}>
                        {option}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select
                  value={categoryId || "all"}
                  onValueChange={(value) => {
                    setCategoryId(value === "all" ? "" : value);
                    setSubcategoryId("");
                  }}
                >
                  <SelectTrigger
                    aria-label="Filtrar por rubro"
                    className="border-muted-foreground/55"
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
                  value={subcategoryId || "all"}
                  onValueChange={(value) =>
                    setSubcategoryId(value === "all" ? "" : value)
                  }
                  disabled={!subcategories.length}
                >
                  <SelectTrigger
                    aria-label="Filtrar por subrubro"
                    className="border-muted-foreground/55"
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

              <div
                className={
                  visibleSalesCount > PAGE_LIST_INCREMENT
                    ? "max-h-[640px] overflow-auto"
                    : "overflow-x-auto"
                }
              >
                <table className="w-full min-w-[900px] text-sm [&_td]:px-2.5 [&_th]:px-2.5">
                  <thead className="sticky top-0 z-10 text-left text-sm text-foreground border-b border-border bg-card">
                    <tr>
                      <th className="w-10 px-3">
                        <input
                          ref={(element) => {
                            if (element)
                              element.indeterminate =
                                selectedVisibleCount > 0 && !allVisibleSelected;
                          }}
                          type="checkbox"
                          aria-label="Seleccionar ventas visibles aptas para facturar"
                          className="size-4 accent-primary"
                          checked={allVisibleSelected}
                          disabled={!eligibleVisibleSales.length}
                          onChange={(event) =>
                            selectSales(
                              eligibleVisibleSales.map((sale) => sale.id),
                              event.target.checked,
                            )
                          }
                        />
                      </th>
                      <th className="app-table-heading font-medium">
                        Comprobante
                      </th>
                      <th className="app-table-heading font-medium">Fecha</th>
                      <th className="app-table-heading font-medium">
                        Productos
                      </th>
                      <th className="app-table-heading font-medium">Cliente</th>
                      <th className="app-table-heading font-medium">Pago</th>
                      <th className="app-table-heading font-medium text-right">
                        Total
                      </th>
                      <th className="app-table-heading font-medium">Entrega</th>
                      <th className="app-table-heading whitespace-nowrap font-medium">
                        Estado de venta
                      </th>
                      <th className="app-table-heading font-medium text-right w-12">
                        Acciones
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.length === 0 && (
                      <tr>
                        <td
                          colSpan={10}
                          className="px-5 py-10 text-center text-muted-foreground"
                        >
                          {salesQuery.isPending
                            ? "Cargando ventas..."
                            : salesQuery.isError
                              ? "No se pudieron cargar las ventas."
                              : "Sin ventas para los filtros aplicados."}
                        </td>
                      </tr>
                    )}
                    {visibleSales.map((s) => {
                      const isCancelled = s.status === "Anulada";
                      const isPending =
                        !isCancelled && s.delivery === "Pendiente";
                      const invoice = invoiceForEnvironment(
                        s.fiscalDocuments,
                        environment,
                      );
                      const credited = s.fiscalDocuments?.some(
                        (document) =>
                          document.type === 13 &&
                          document.environment === environment &&
                          document.status === "authorized",
                      );
                      const disabledReason = batchBlock(s);
                      return (
                        <tr
                          key={s.id}
                          className={cn(
                            "border-b border-border/60 last:border-0 hover:bg-muted/30",
                            isCancelled && "opacity-70",
                          )}
                        >
                          <td className="px-3">
                            <input
                              type="checkbox"
                              aria-label={`Seleccionar venta ${s.number}`}
                              title={disabledReason}
                              className="size-4 accent-primary"
                              checked={
                                !disabledReason && selectedSales.has(s.id)
                              }
                              disabled={!!disabledReason}
                              onChange={(event) =>
                                selectSales([s.id], event.target.checked)
                              }
                            />
                          </td>
                          <td className="px-5 py-3 font-mono text-xs">
                            {s.number}
                          </td>
                          <td className="px-5 py-3 text-muted-foreground">
                            {formatDateTimeAR(s.date)}
                          </td>
                          <td
                            className="px-5 py-3 max-w-[260px] truncate text-muted-foreground"
                            title={s.items
                              .map((i) => `${i.qty}× ${i.name}`)
                              .join(", ")}
                          >
                            {s.items
                              .map((i) => `${i.qty}× ${i.name}`)
                              .join(", ")}
                          </td>
                          <td
                            className="px-5 py-3 max-w-[200px] truncate text-muted-foreground"
                            title={s.customerName}
                          >
                            {s.customerName || "Sin registrar"}
                          </td>
                          <td className="px-5 py-3">
                            <StatusBadge tone="muted">{s.payment}</StatusBadge>
                            {s.finance?.payments && (
                              <div className="mt-1 text-xs text-muted-foreground">
                                {s.finance.payments
                                  .map((part) => part.paymentMethodName)
                                  .join(" + ")}
                              </div>
                            )}
                            {s.finance?.cardPayment && (
                              <div className="mt-1 text-xs text-muted-foreground">
                                {formatCardPayment(s.finance.cardPayment)}
                              </div>
                            )}
                            {settingsQuery.data?.wholesaleEnabled === true && (
                              <div className="text-xs text-muted-foreground">
                                {pricingContextLabel(s.pricingSnapshot)}
                              </div>
                            )}
                          </td>
                          <td className="px-5 py-3 text-right tabular-nums font-medium">
                            {formatARS(s.total)}
                          </td>
                          <td className="px-5 py-3">
                            {isCancelled ? (
                              <StatusBadge tone="destructive">
                                Anulada
                              </StatusBadge>
                            ) : isPending ? (
                              <StatusBadge tone="warning">
                                Pendiente
                              </StatusBadge>
                            ) : (
                              <StatusBadge tone="success">
                                Entregado
                              </StatusBadge>
                            )}
                          </td>
                          <td className="px-5 py-3">
                            {environment ? (
                              <StatusBadge
                                tone={
                                  invoice?.status === "authorized"
                                    ? "success"
                                    : "muted"
                                }
                              >
                                {invoice?.status === "authorized"
                                  ? "Facturado"
                                  : fiscalConfig?.enabled &&
                                      !isCancelled &&
                                      !invoice &&
                                      s.total > 0
                                    ? "Pendiente de facturar"
                                    : "No facturado"}
                              </StatusBadge>
                            ) : (
                              "—"
                            )}
                            {credited && (
                              <div className="mt-1 text-xs text-muted-foreground">
                                Con nota de crédito
                              </div>
                            )}
                            {(invoice?.status === "pending" ||
                              invoice?.status === "issuing" ||
                              invoice?.status === "rejected") && (
                              <div className="mt-1 text-xs text-muted-foreground">
                                {invoice.status === "rejected"
                                  ? "Rechazada por ARCA"
                                  : "Pendiente de verificación"}
                              </div>
                            )}
                          </td>
                          <td className="px-5 py-3 text-right">
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="h-8 w-8"
                                >
                                  <MoreHorizontal />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                {(!isCancelled ||
                                  (s.fiscalDocuments?.length ?? 0) > 0) && (
                                  <DropdownMenuItem
                                    onClick={() => setBillingSale(s)}
                                  >
                                    <FileText aria-hidden="true" />
                                    {s.fiscalDocuments?.some(
                                      (document) =>
                                        document.status !== "rejected",
                                    )
                                      ? "Ver facturación"
                                      : "Facturar"}
                                  </DropdownMenuItem>
                                )}
                                {import.meta.env.MODE !== "demo" &&
                                  shareableInvoice(
                                    s.fiscalDocuments,
                                    s.status,
                                  ) && (
                                    <DropdownMenuItem
                                      onSelect={() => setSharingSale(s)}
                                    >
                                      <MessageCircle aria-hidden="true" />
                                      Enviar factura por WhatsApp
                                    </DropdownMenuItem>
                                  )}
                                <DropdownMenuItem onClick={() => setViewing(s)}>
                                  <Eye /> Ver comprobante
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  disabled={printingSaleId !== null}
                                  onClick={() => void reprint(s)}
                                >
                                  <Printer />{" "}
                                  {printingSaleId === s.id
                                    ? "Imprimiendo..."
                                    : "Reimprimir"}
                                </DropdownMenuItem>
                                {isPending && (
                                  <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                      onClick={() => setDelivering(s)}
                                    >
                                      <Truck /> Marcar como entregado
                                    </DropdownMenuItem>
                                  </>
                                )}
                                {!isCancelled && (
                                  <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                      className="text-destructive focus:text-destructive"
                                      onClick={() => {
                                        if (
                                          s.fiscalDocuments?.some(
                                            (document) =>
                                              document.status !== "rejected",
                                          )
                                        )
                                          setBillingSale(s);
                                        else setCancelling(s);
                                      }}
                                    >
                                      <XCircle /> Anular venta
                                    </DropdownMenuItem>
                                  </>
                                )}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {(canShowMore(visibleSalesCount, filtered.length) ||
                canShowLess(
                  visibleSalesCount,
                  PAGE_LIST_INCREMENT,
                  filtered.length,
                )) && (
                <div className="border-t border-border px-5 py-3 flex justify-center gap-2">
                  {canShowMore(visibleSalesCount, filtered.length) && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setVisibleSalesCount((current) =>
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
                    visibleSalesCount,
                    PAGE_LIST_INCREMENT,
                    filtered.length,
                  ) && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setVisibleSalesCount(PAGE_LIST_INCREMENT)}
                    >
                      Ver menos
                    </Button>
                  )}
                </div>
              )}
              {salesQuery.hasNextPage && (
                <div className="border-t border-border px-5 py-3 flex justify-center">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={salesQuery.isFetching}
                    onClick={() => void salesQuery.fetchNextPage()}
                  >
                    {salesQuery.isFetching
                      ? "Cargando..."
                      : `Cargar ventas anteriores (${sales.length} cargadas)`}
                  </Button>
                </div>
              )}
            </Card>

            {/* Ver comprobante */}
            <Dialog
              open={viewing !== null}
              onOpenChange={(o) => !o && setViewing(null)}
            >
              <DialogContent className="max-w-4xl grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden p-3 sm:p-6">
                <DialogHeader className="pr-6">
                  <DialogTitle
                    className={receiptPreview.data ? "sr-only" : undefined}
                  >
                    Comprobante {viewing?.number}
                  </DialogTitle>
                  <DialogDescription className="sr-only">
                    Comprobante interno de la venta.
                  </DialogDescription>
                </DialogHeader>
                <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain">
                  {receiptPreview.data ? (
                    <div className="overflow-hidden rounded-md border">
                      <SaleReceiptDocument
                        receipt={receiptPreview.data}
                        comboTicketMode={
                          settingsQuery.data?.comboTicketMode ?? "ComboLine"
                        }
                      />
                    </div>
                  ) : receiptPreview.isError ? (
                    <div
                      className="flex flex-wrap items-center gap-3 p-2"
                      role="alert"
                    >
                      <p>No se pudo cargar el comprobante.</p>
                      <Button
                        variant="outline"
                        onClick={() => void receiptPreview.refetch()}
                      >
                        Reintentar
                      </Button>
                    </div>
                  ) : (
                    <p
                      className="p-2 text-sm text-muted-foreground"
                      role="status"
                    >
                      Cargando comprobante…
                    </p>
                  )}
                  {viewing &&
                    (viewing.finance?.payments ? (
                      <CombinedSalePaymentSummary
                        payments={viewing.finance.payments}
                        showCommission={viewing.status !== "Anulada"}
                      />
                    ) : viewing.status !== "Anulada" ? (
                      <SalePaymentCommission {...viewing} />
                    ) : null)}
                </div>
                <DialogFooter className="flex-row justify-end">
                  <Button
                    variant="outline"
                    disabled={printingSaleId !== null}
                    onClick={() => viewing && void reprint(viewing)}
                  >
                    <Printer /> {printingSaleId ? "Imprimiendo…" : "Reimprimir"}
                  </Button>
                  <Button onClick={() => setViewing(null)}>Cerrar</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            {/* Marcar como entregado */}
            <AlertDialog
              open={delivering !== null}
              onOpenChange={(o) => !o && setDelivering(null)}
            >
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Marcar como entregado</AlertDialogTitle>
                  <AlertDialogDescription>
                    ¿Confirmar que esta venta ya fue entregada? El stock ya está
                    descontado desde la reserva, no se descontará nuevamente.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancelar</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={() => delivering && markDelivered(delivering)}
                  >
                    <CheckCircle2 /> Confirmar entrega
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>

            {/* Anular venta */}
            <AlertDialog
              open={cancelling !== null}
              onOpenChange={(o) => {
                if (!o) {
                  setCancelling(null);
                  setCancelReason("");
                }
              }}
            >
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>
                    Anular venta {cancelling?.number}
                  </AlertDialogTitle>
                  <AlertDialogDescription>
                    {cancelling?.items.some((item) => item.cutModels?.length)
                      ? "Las láminas cortadas quedarán registradas como descarte y se devolverá el stock de los demás productos."
                      : cancelling?.delivery === "Pendiente"
                        ? "Se liberará el stock reservado."
                        : "Se devolverá el stock al inventario."}{" "}
                    La venta quedará marcada como anulada y se conservará el
                    comprobante.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <div className="space-y-1.5 py-1">
                  <Label className="text-xs text-muted-foreground">
                    Motivo de la anulación (opcional)
                  </Label>
                  <Textarea
                    rows={3}
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                    maxLength={200}
                    placeholder="Ej. Cliente se arrepintió, error de carga…"
                  />
                </div>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancelar</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={() =>
                      cancelling && annul(cancelling, cancelReason.trim())
                    }
                  >
                    <XCircle /> Anular venta
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </>
        ))}
      {billingSale && (
        <SaleFiscalDialog
          key={billingSale.id}
          sale={billingSale}
          close={() => setBillingSale(null)}
          onShareInvoice={() => {
            setSharingSale(billingSale);
            setBillingSale(null);
          }}
        />
      )}
      {sharingSale && (
        <InvoiceWhatsAppDialog
          key={sharingSale.id}
          sale={sharingSale}
          close={() => setSharingSale(null)}
        />
      )}
      {batchReview && (
        <SaleBillingBatchDialog
          sales={batchReview.sales}
          review={batchReview.settings}
          close={() => {
            setBatchReview(null);
            setSelectedSales(new Set());
          }}
        />
      )}
      {automaticReview && (
        <AlertDialog
          open
          onOpenChange={(open) => {
            if (!open && !automaticMutation.isPending) setAutomaticReview(null);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {automaticReview.automatic ? "Desactivar" : "Activar"}{" "}
                facturación automática
              </AlertDialogTitle>
              <AlertDialogDescription>
                {automaticReview.automatic
                  ? "Las próximas ventas quedarán disponibles para facturar desde el historial."
                  : `${fiscalEnvironmentLabel[automaticReview.environment]}. Al guardar una venta nueva sin cliente registrado y apta para Consumidor Final sin identificar, el sistema enviará una Factura C a ARCA. Las ventas que necesiten revisión quedarán disponibles para facturar individualmente.`}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={automaticMutation.isPending}>
                Cancelar
              </AlertDialogCancel>
              <AlertDialogAction
                disabled={automaticMutation.isPending}
                onClick={(event) => {
                  event.preventDefault();
                  automaticMutation.mutate(automaticReview);
                }}
              >
                {automaticReview.automatic ? "Desactivar" : "Activar"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </AppShell>
  );
}
