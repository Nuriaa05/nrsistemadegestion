import { SaleAttemptRecovery } from "@/components/sale-attempt-recovery";
import { ApiError } from "@/lib/api-client";
import {
  getPersistedWholesaleSaleAttempt,
  resolveWholesaleSaleAttempt,
  releaseWholesaleSaleAttempt,
} from "@/lib/sale-wholesale-attempt";
import { priceListsRepository } from "@/lib/repositories/price-lists-repository";
import { pricingContextLabel } from "@/lib/price-lists";
import { getResolvedItemPrice, hasCurrentPricing } from "@/lib/sale-wholesale";
import { SaleCustomerFields } from "@/components/sale-customer-fields";
import {
  CombinedSalePaymentFields,
  CombinedSalePaymentSummary,
} from "@/components/combined-sale-payment";
import {
  emptyCombinedMethod,
  prepareCombinedPayment,
} from "@/lib/combined-sale-payment";
import { SaleCutModelFields } from "@/components/sale-cut-model-fields";
import { SaleCatalogDialog } from "@/components/sale-catalog-dialog";
import { SaleItemPriceEditor } from "@/components/sale-item-price-editor";
import { Card, CardToolbar } from "@/components/ui/card";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SaleFiscalDialog } from "@/components/sale-fiscal-dialog";
import { InvoiceWhatsAppDialog } from "@/components/invoice-whatsapp-dialog";
import { billing } from "@/lib/billing";
import { AppShell } from "@/components/app-shell";
import {
  createEmptySaleDraft,
  useSaleDraft,
} from "@/components/sale-draft-context";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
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
  type Combo,
  type PaymentMethodSetting,
  type Product,
  type Sale,
  type SaleCatalogItem,
  type SaleQuote,
} from "@/lib/contracts";
import { formatARS, formatReceiptDateTimeAR } from "@/lib/formatters";
import {
  formatAmountCentsAsARS,
  pesosToAmountCents,
  retailPriceAmountCents,
  saleRoundingAmountCents,
} from "@/lib/money";
import {
  RECEIPT_FINAL_RULE,
  buildReceiptHeaderLines,
  getReceiptFooter,
} from "@/lib/receipt-view";
import {
  addOrIncrementLine,
  adjustLineQuantity,
  applyCouponCode,
  canConfirmQuotedSale,
  clearAppliedCoupon,
  filterSaleCatalogItems,
  getCartItemKey,
  getLineCutModels,
  getNegativeStockWarnings,
  getSaleCreationErrorMessage,
  isSalePriceChanged,
  setLineQuantity,
  type Line,
} from "@/lib/sale-cart";
import { buildSaleQuoteKey, parseOptionalCashInput } from "@/lib/sale-checkout";
import { basisPointsToPercentInput } from "@/lib/payment-pricing";
import { SalePaymentCommission } from "@/components/sale-payment-commission";
import {
  formatCardPayment,
  getAvailablePaymentMethods,
  isCardPaymentMethod,
  resolveSelectedPaymentMethodId,
} from "@/lib/payment-methods";
import type { CreateSaleInput } from "@/lib/repositories/sales-repository";
import { getSaleableProducts } from "@/lib/product-visibility";
import {
  productsRepository,
  catalogRepository,
  combosRepository,
  salesRepository,
  settingsRepository,
  stockRepository,
} from "@/lib/repositories";
import { isScannerSubmitKey } from "@/lib/scanner-input";
import { printReceiptBySaleId } from "@/lib/desktop-printer";
import {
  Banknote,
  CheckCircle2,
  Clock,
  CreditCard,
  FilePlus2,
  LoaderCircle,
  Printer,
  ScanLine,
  Search,
  Trash2,
  Undo2,
  Wallet,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

const CATALOG_PAGE_SIZE = 25;

export function NuevaVenta() {
  const queryClient = useQueryClient();
  const { draft, setDraft } = useSaleDraft();
  const productsQuery = useQuery({
    queryKey: ["products", "active"],
    queryFn: () => productsRepository.findActive(),
  });
  const combosQuery = useQuery({
    queryKey: ["combos", "active"],
    queryFn: () => combosRepository.findActive(),
  });
  const settingsQuery = useQuery({
    queryKey: ["settings"],
    queryFn: () => settingsRepository.getSettings(),
  });
  const fiscalSettings = useQuery({
    queryKey: ["billing", "settings"],
    queryFn: billing.settings,
    retry: false,
  });
  const stockQuery = useQuery({
    queryKey: ["stock", "products"],
    queryFn: () => stockRepository.getPhysicalStock(),
  });
  const createSaleMutation = useMutation({
    mutationFn: salesRepository.create,
    onSuccess: () => {
      setDraft(createEmptySaleDraft());
      void queryClient.invalidateQueries({ queryKey: ["sales"] });
      void queryClient.invalidateQueries({ queryKey: ["stock"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] });
      void queryClient.invalidateQueries({ queryKey: ["reports"] });
      void queryClient.invalidateQueries({ queryKey: ["collections"] });
      void queryClient.invalidateQueries({ queryKey: ["history"] });
    },
  });
  const cancelSaleMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      salesRepository.cancel(id, reason),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["sales"] });
      void queryClient.invalidateQueries({ queryKey: ["stock"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] });
      void queryClient.invalidateQueries({ queryKey: ["reports"] });
      void queryClient.invalidateQueries({ queryKey: ["collections"] });
      void queryClient.invalidateQueries({ queryKey: ["history"] });
    },
  });
  const stockByProductId = useMemo(
    () =>
      new Map((stockQuery.data ?? []).map((product) => [product.id, product])),
    [stockQuery.data],
  );
  const saleProducts = useMemo(() => {
    return getSaleableProducts(
      (productsQuery.data ?? []).map((product) => {
        const stockProduct = stockByProductId.get(
          product.filmPackId ?? product.id,
        );

        return {
          ...product,
          stock: stockProduct?.stock ?? product.stock,
          reservedStock: stockProduct?.reservedStock ?? product.reservedStock,
          availableStock:
            stockProduct?.availableStock ?? product.availableStock,
        };
      }),
    );
  }, [productsQuery.data, stockByProductId]);
  const saleCombos = useMemo(
    () =>
      (combosQuery.data ?? []).map((combo) =>
        enrichComboStock(combo, stockByProductId),
      ),
    [combosQuery.data, stockByProductId],
  );
  const saleCatalogItems = useMemo<SaleCatalogItem[]>(
    () => [...saleProducts, ...saleCombos],
    [saleProducts, saleCombos],
  );
  const [search, setSearch] = useState(draft.search);
  const [catalogDialogOpen, setCatalogDialogOpen] = useState(false);
  const [catalogPage, setCatalogPage] = useState(0);
  const [categoryId, setCategoryId] = useState<string>();
  const [subcategoryId, setSubcategoryId] = useState<string>();
  const { categories, subcategories } = useMemo(() => {
    const categoryOptions = new Map<string, string>();
    const subcategoryOptions = new Map<string, string>();

    for (const product of saleProducts) {
      if (!product.categoryId) continue;
      categoryOptions.set(product.categoryId, product.category);
      if (
        product.subcategoryId &&
        product.subcategory &&
        (!categoryId || product.categoryId === categoryId)
      ) {
        subcategoryOptions.set(
          product.subcategoryId,
          categoryId
            ? product.subcategory
            : `${product.category} / ${product.subcategory}`,
        );
      }
    }

    const compareLabels = ([, a]: [string, string], [, b]: [string, string]) =>
      a.localeCompare(b, "es-AR");
    return {
      categories: [...categoryOptions].sort(compareLabels),
      subcategories: [...subcategoryOptions].sort(compareLabels),
    };
  }, [saleProducts, categoryId]);
  const [lines, setLines] = useState<Line[]>(draft.lines);
  const [activeLineProductId, setActiveLineProductId] = useState<string | null>(
    draft.activeLineProductId,
  );
  const [paymentMethodId, setPaymentMethodId] = useState(draft.paymentMethodId);
  const [paymentDialogOpen, setPaymentDialogOpen] = useState(false);
  const [combinedPayment, setCombinedPayment] = useState(draft.combinedPayment);
  const [reviewInvoice, setReviewInvoice] = useState(
    draft.reviewInvoice ?? false,
  );
  const [fiscalDialog, setFiscalDialog] = useState<
    "review" | "whatsapp" | null
  >(null);
  const billingEnabled = fiscalSettings.data?.enabled === true;
  const reviewUnavailable = reviewInvoice && !billingEnabled;
  const [delivery, setDelivery] = useState<"Entregado" | "Pendiente">(
    draft.delivery,
  );
  const [couponInput, setCouponInput] = useState(draft.couponInput);
  const [appliedCouponCode, setAppliedCouponCode] = useState(
    draft.appliedCouponCode,
  );
  const [cashReceivedInput, setCashReceivedInput] = useState(
    draft.cashReceivedInput,
  );
  const [cardNameInput, setCardNameInput] = useState(draft.cardNameInput);
  const [cardInstallmentsInput, setCardInstallmentsInput] = useState(
    draft.cardInstallmentsInput,
  );
  const [paymentCardId, setPaymentCardId] = useState(draft.paymentCardId);
  const [cardPaymentPlanId, setCardPaymentPlanId] = useState(
    draft.cardPaymentPlanId,
  );
  const [customerName, setCustomerName] = useState(draft.customerName);
  const [customerPhone, setCustomerPhone] = useState(draft.customerPhone);
  const [customerId, setCustomerId] = useState(draft.customerId);
  const [saleAttempt, setSaleAttempt] = useState(() => ({
    operationId: draft.operationId,
    operationFingerprint: draft.operationFingerprint,
  }));
  const checkoutTerms = {
    customerId: customerId || undefined,
    paymentTerms: "Immediate" as const,
    applyRetailPricing: true,
  };
  const [customerFieldsKey, setCustomerFieldsKey] = useState(0);
  const [confirmed, setConfirmed] = useState(false);
  const [confirmedSale, setConfirmedSale] = useState<Sale | null>(null);
  const confirmedBilling = useQuery({
    queryKey: ["billing", "sale", confirmedSale?.id],
    queryFn: () => billing.sale(confirmedSale!.id),
    enabled:
      confirmedSale !== null &&
      (billingEnabled ||
        reviewInvoice ||
        !!confirmedSale.fiscalDocuments?.length),
    retry: false,
  });
  const saleHasFiscalDocument = (
    confirmedBilling.data?.documents ?? confirmedSale?.fiscalDocuments
  )?.some(
    ({ status }) =>
      status === "authorized" || status === "pending" || status === "issuing",
  );
  const [cancelled, setCancelled] = useState<{ reason: string } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [confirmNegativeStock, setConfirmNegativeStock] = useState(false);
  const [isPrintingReceipt, setIsPrintingReceipt] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [saleError, setSaleError] = useState<string | null>(null);
  const [pricingRevision, setPricingRevision] = useState(0);
  const [uncertainAttempt, setUncertainAttempt] = useState(
    Boolean(draft.operationFingerprint),
  );
  const pendingRecovery = uncertainAttempt
    ? getPersistedWholesaleSaleAttempt(saleAttempt)
    : null;
  const inputRef = useRef<HTMLInputElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const paymentButtonRef = useRef<HTMLButtonElement>(null);
  const receiptNumber = confirmedSale?.number ?? "000000";

  const locked = confirmed;
  const availablePaymentMethods = useMemo(
    () => getAvailablePaymentMethods(settingsQuery.data?.paymentMethods ?? []),
    [settingsQuery.data?.paymentMethods],
  );
  const selectedPaymentMethod = availablePaymentMethods.find(
    (method) => method.id === paymentMethodId,
  );
  const paymentLabel =
    confirmedSale?.payment ?? selectedPaymentMethod?.name ?? "";
  const recordCardPayment =
    selectedPaymentMethod !== undefined &&
    isCardPaymentMethod(selectedPaymentMethod);
  const supportsInstallments =
    selectedPaymentMethod?.supportsInstallments === true;
  const configuredCards = settingsQuery.data?.paymentCards ?? [];
  const compatiblePlan = (plan: { installmentCount: number }) =>
    supportsInstallments || plan.installmentCount === 1;
  const useConfiguredCardPlans =
    recordCardPayment &&
    configuredCards.some((card) => card.plans.some(compatiblePlan));
  const availableCards = useConfiguredCardPlans
    ? configuredCards.filter(
        (card) =>
          card.enabled &&
          card.plans.some((plan) => plan.enabled && compatiblePlan(plan)),
      )
    : [];
  const selectedCard = availableCards.find((card) => card.id === paymentCardId);
  const availableCardPlans =
    selectedCard?.plans.filter(
      (plan) => plan.enabled && compatiblePlan(plan),
    ) ?? [];
  const selectedCardPlan = availableCardPlans.find(
    (plan) => plan.id === cardPaymentPlanId,
  );
  const cardName = cardNameInput.trim();
  const cardInstallmentCount = supportsInstallments
    ? Number(cardInstallmentsInput)
    : 1;
  let cardPaymentIssue: string | null = null;
  if (useConfiguredCardPlans) {
    if (availableCards.length === 0) {
      cardPaymentIssue = "No hay planes habilitados para este medio de pago.";
    } else if (!selectedCard) {
      cardPaymentIssue = "Elegí la tarjeta.";
    } else if (!selectedCardPlan) {
      cardPaymentIssue = "Elegí el plan de cuotas.";
    }
  } else if (recordCardPayment) {
    if (!cardName) {
      cardPaymentIssue = "Ingresá el nombre de la tarjeta.";
    } else if (
      !Number.isInteger(cardInstallmentCount) ||
      cardInstallmentCount < 1 ||
      cardInstallmentCount > 120
    ) {
      cardPaymentIssue = "Ingresá una cantidad de cuotas entre 1 y 120.";
    }
  }
  const cardPayment =
    recordCardPayment && !useConfiguredCardPlans && !cardPaymentIssue
      ? { cardName, installmentCount: cardInstallmentCount }
      : undefined;
  const negativeStockWarnings = useMemo(
    () => getNegativeStockWarnings(lines, stockByProductId),
    [lines, stockByProductId],
  );
  const catalogLines = useMemo(
    () =>
      lines.map((line) => ({
        itemType:
          line.product.itemType === "Combo"
            ? ("Combo" as const)
            : ("Product" as const),
        itemId: line.product.id,
        qty: line.qty,
      })),
    [lines],
  );
  const catalogMatches = useMemo(() => {
    if (!catalogDialogOpen) return [];
    if (!search.trim() && !categoryId && !subcategoryId) {
      return saleCatalogItems;
    }
    const matches = filterSaleCatalogItems(saleCatalogItems, search, {
      categoryId,
      subcategoryId,
    });
    const exact = search.trim()
      ? findCatalogItemByBarcode(matches, search)?.item
      : undefined;
    return exact
      ? [exact, ...matches.filter((item) => item !== exact)]
      : matches;
  }, [catalogDialogOpen, saleCatalogItems, search, categoryId, subcategoryId]);
  const lastCatalogPage = Math.max(
    0,
    Math.ceil(catalogMatches.length / CATALOG_PAGE_SIZE) - 1,
  );
  const currentCatalogPage = Math.min(catalogPage, lastCatalogPage);
  const catalogOffset = currentCatalogPage * CATALOG_PAGE_SIZE;
  const visibleCatalogItems = catalogMatches.slice(
    catalogOffset,
    catalogOffset + CATALOG_PAGE_SIZE,
  );
  const previewInput = {
    customerId: checkoutTerms.customerId,
    items: catalogLines,
  };
  const catalogPreviewInput = {
    ...previewInput,
    catalogItems: visibleCatalogItems.map((item) => ({
      itemType: item.itemType,
      itemId: item.id,
    })),
  };
  const catalogPreviewQuery = useQuery({
    queryKey: ["sale-catalog-prices", catalogPreviewInput],
    queryFn: () => priceListsRepository.preview(catalogPreviewInput),
    enabled: catalogDialogOpen && !locked && visibleCatalogItems.length > 0,
    retry: false,
  });
  const quoteLines = catalogLines.map((item, index) => ({
    ...item,
    manualBasePriceAmountCents: lines[index].manualBasePriceAmountCents,
  }));
  const previewQuery = useQuery({
    queryKey: ["price-preview", previewInput],
    queryFn: () => priceListsRepository.preview(previewInput),
    enabled:
      !locked &&
      !pendingRecovery &&
      productsQuery.isSuccess &&
      combosQuery.isSuccess,
    placeholderData: (previous) => previous,
    retry: false,
  });
  const previewReady = hasCurrentPricing(previewQuery);
  const quoteAllowsNegativeStock = negativeStockWarnings.length > 0;
  let cashReceivedAmountCents: number | undefined;
  let cashInputError: string | null = null;
  if (!combinedPayment && selectedPaymentMethod?.cashHandling) {
    try {
      cashReceivedAmountCents = parseOptionalCashInput(cashReceivedInput);
    } catch {
      cashInputError = "Ingresá un importe válido en dinero recibido.";
    }
  }
  const priceInput = {
    ...checkoutTerms,
    pricingOnly: true,
    items: quoteLines,
    paymentMethodId,
    cardPaymentPlanId: combinedPayment ? undefined : selectedCardPlan?.id,
    deliveryStatus: delivery,
    allowNegativeStock: quoteAllowsNegativeStock,
    couponCode: appliedCouponCode || undefined,
  };
  const priceQuery = useQuery({
    queryKey: [
      "sale-price",
      priceInput,
      previewQuery.data?.fingerprint,
      selectedCard?.name,
      selectedCardPlan,
      pricingRevision,
    ],
    queryFn: () => salesRepository.quote(priceInput),
    enabled:
      !locked &&
      !pendingRecovery &&
      previewReady &&
      quoteLines.length > 0 &&
      Boolean(selectedPaymentMethod),
    placeholderData: (previous) => previous,
    retry: false,
  });
  const priceReady = Boolean(priceQuery.data && !priceQuery.isPlaceholderData);
  const netToSplit =
    priceReady && priceQuery.data
      ? pesosToAmountCents(priceQuery.data.net)
      : undefined;
  const combined = combinedPayment
    ? prepareCombinedPayment(
        combinedPayment,
        availablePaymentMethods,
        configuredCards,
        netToSplit,
      )
    : undefined;
  const checkoutPaymentInput = combinedPayment
    ? { combinedPayment: combined?.input }
    : {
        paymentMethodId,
        cardPaymentPlanId: selectedCardPlan?.id,
        cashReceivedAmountCents,
      };
  const quoteQuery = useQuery({
    queryKey: [
      ...buildSaleQuoteKey({
        ...checkoutTerms,
        lines: quoteLines,
        paymentMethodId,
        couponCode: appliedCouponCode,
        cashReceivedInput,
        deliveryStatus: delivery,
        allowNegativeStock: quoteAllowsNegativeStock,
      }),
      previewQuery.data?.fingerprint,
      selectedCard?.name,
      selectedCardPlan,
      combinedPayment
        ? (combined?.input ?? "incomplete-combined-payment")
        : null,
      combinedPayment ? configuredCards : null,
      pricingRevision,
    ],
    queryFn: () =>
      salesRepository.quote({
        ...checkoutTerms,
        ...checkoutPaymentInput,
        items: quoteLines,
        deliveryStatus: delivery,
        allowNegativeStock: quoteAllowsNegativeStock,
        couponCode: appliedCouponCode || undefined,
      }),
    enabled:
      !locked &&
      !pendingRecovery &&
      previewReady &&
      quoteLines.length > 0 &&
      Boolean(selectedPaymentMethod) &&
      !cashInputError &&
      (!combinedPayment || Boolean(combined?.input)) &&
      priceReady &&
      !priceQuery.isFetching &&
      !priceQuery.error,
    placeholderData: (previous) => previous,
    retry: false,
  });
  const currentPricing =
    (quoteQuery.isPlaceholderData ? undefined : quoteQuery.data) ??
    (priceQuery.isPlaceholderData ? undefined : priceQuery.data);
  const salePricing = confirmedSale
    ? confirmedSale.pricingSnapshot
    : currentPricing?.pricing;
  const resolvedSnapshot = salePricing ?? previewQuery.data;
  const displayLines = lines.map((line) => {
    const confirmedItem = confirmedSale?.items.find(
      (item) =>
        (item.itemType ?? "Product") === line.product.itemType &&
        (item.comboId ?? item.productId) === line.product.id,
    );
    const resolved = getResolvedItemPrice(
      resolvedSnapshot?.lines,
      line.product.itemType,
      line.product.id,
      !confirmedSale && !salePricing,
    );
    const manualBasePrice = line.manualBasePriceAmountCents;
    const product = {
      ...line.product,
      name: confirmedItem?.name ?? line.product.name,
      price:
        confirmedItem?.price ??
        (manualBasePrice === undefined
          ? undefined
          : retailPriceAmountCents(manualBasePrice) / 100) ??
        resolved?.price ??
        (confirmedSale
          ? line.product.price
          : retailPriceAmountCents(pesosToAmountCents(line.product.price)) /
            100),
    };
    if (product.itemType === "Combo" && confirmedItem?.components)
      product.items = confirmedItem.components.map((item) => ({
        ...item,
        qty: item.qty / confirmedItem.qty,
      }));
    const catalogPrice = confirmedSale
      ? null
      : getResolvedItemPrice(
          previewQuery.data?.lines,
          line.product.itemType,
          line.product.id,
        );
    const cartPrice =
      (manualBasePrice === undefined ? undefined : manualBasePrice / 100) ??
      resolved?.retailBasePrice ??
      catalogPrice?.price ??
      (confirmedSale ? product.price : line.product.price);
    return {
      ...line,
      qty: confirmedItem?.qty ?? line.qty,
      cutModels: confirmedItem?.cutModels ?? getLineCutModels(line),
      product,
      cartPrice,
      habitualPrice:
        manualBasePrice === undefined
          ? (catalogPrice?.habitualPrice ?? cartPrice)
          : (catalogPrice?.price ?? line.product.price),
    };
  });
  const subtotal =
    displayLines.reduce(
      (total, line) =>
        total + line.qty * pesosToAmountCents(line.product.price),
      0,
    ) / 100;
  const confirmedPricing = confirmedSale
    ? {
        pricing: confirmedSale.pricingSnapshot ?? undefined,
        finance: confirmedSale.finance,
        subtotal: confirmedSale.subtotal ?? subtotal,
        discount: confirmedSale.discount ?? 0,
        net:
          confirmedSale.net ??
          (confirmedSale.subtotal ?? subtotal) - (confirmedSale.discount ?? 0),
        surchargeBasisPoints: confirmedSale.surchargeBasisPoints ?? 0,
        surcharge: confirmedSale.surcharge ?? 0,
        paymentCommissionBasisPoints:
          confirmedSale.paymentCommissionBasisPoints,
        paymentCommissionAmountCents:
          confirmedSale.paymentCommissionAmountCents,
        total: confirmedSale.total,
        couponCode: confirmedSale.couponCode,
        cashReceived: confirmedSale.cashReceived ?? null,
        change: confirmedSale.change ?? null,
        cashShortfall: 0,
      }
    : null;
  const pricing: SaleQuote | null | undefined =
    confirmedPricing ?? (lines.length > 0 ? currentPricing : undefined);
  const paymentDialogPricing = combinedPayment
    ? combined?.input && !quoteQuery.isPlaceholderData
      ? quoteQuery.data
      : undefined
    : useConfiguredCardPlans && !selectedCardPlan
      ? undefined
      : pricing;
  const finalSubtotal = pricing?.subtotal ?? subtotal;
  const baseSubtotal = displayLines.reduce(
    (total, line) => total + line.qty * pesosToAmountCents(line.cartPrice),
    0,
  );
  const priceAdjustment = pesosToAmountCents(finalSubtotal) - baseSubtotal;
  const saleTotal = pricing?.total ?? Math.round(subtotal);
  const rounding = pricing
    ? saleRoundingAmountCents({
        subtotalAmountCents: pesosToAmountCents(pricing.subtotal),
        discountAmountCents: pesosToAmountCents(pricing.discount),
        surchargeAmountCents: pesosToAmountCents(pricing.surcharge),
        totalAmountCents: pesosToAmountCents(pricing.total),
      })
    : 0;
  const cashInputMissing =
    !combinedPayment &&
    selectedPaymentMethod?.cashHandling === true &&
    cashReceivedInput.trim().length === 0;
  const cutLines = lines.filter(
    ({ product }) =>
      product.itemType === "Product" &&
      (product.requiresCutModel || product.filmPackId),
  );
  const cutIssue =
    cutLines.length > 0 && delivery === "Pendiente"
      ? "Elegí Entregar ahora para registrar los cortes."
      : cutLines.some((line) => {
            const cuts = getLineCutModels(line);
            return (
              cuts.some(({ model }) => !model.trim()) ||
              cuts.reduce((total, { qty }) => total + qty, 0) !== line.qty
            );
          })
        ? "Completá el modelo de celular de cada lámina."
        : null;
  const canSubmitQuotedSale =
    !cutIssue &&
    (combinedPayment ? Boolean(combined?.input) : !cardPaymentIssue) &&
    canConfirmQuotedSale({
      hasLines: lines.length > 0,
      hasPaymentMethod: Boolean(selectedPaymentMethod),
      quotePending:
        quoteQuery.isFetching || priceQuery.isFetching || !previewReady,
      quoteError: Boolean(
        quoteQuery.error ||
        priceQuery.error ||
        previewQuery.error ||
        cashInputError,
      ),
      quoteAvailable:
        Boolean(quoteQuery.data?.pricing?.fingerprint) &&
        !quoteQuery.isPlaceholderData &&
        !priceQuery.isPlaceholderData &&
        previewReady &&
        !cashInputMissing &&
        priceReady,
      cashShortfall: quoteQuery.data?.cashShortfall ?? 0,
    });
  const quoteError = previewQuery.error ?? priceQuery.error ?? quoteQuery.error;
  const quoteErrorMessage = quoteError
    ? getSaleCreationErrorMessage(quoteError)
    : null;
  const paymentEntryIssue =
    lines.length === 0
      ? "Agregá al menos un producto para empezar."
      : (cutIssue ??
        (availablePaymentMethods.length === 0
          ? "Activá al menos un medio de pago en Configuración."
          : null));
  const quoteBlockingMessage =
    lines.length === 0
      ? "Agregá al menos un producto para empezar."
      : (cutIssue ??
        (combinedPayment ? combined?.issue : cardPaymentIssue) ??
        (!selectedPaymentMethod
          ? "Seleccioná un medio de pago habilitado."
          : (cashInputError ??
            (cashInputMissing
              ? "Ingresá el dinero recibido para calcular el vuelto."
              : (quoteErrorMessage ??
                ((quoteQuery.data?.cashShortfall ?? 0) > 0
                  ? `Faltan ${formatARS(quoteQuery.data?.cashShortfall ?? 0)} para completar la venta.`
                  : quoteQuery.isFetching ||
                      priceQuery.isFetching ||
                      !previewReady
                    ? "Calculando el total de la venta..."
                    : !quoteQuery.data
                      ? "No se pudo obtener el total final. Revisá los datos e intentá nuevamente."
                      : null))))));

  useEffect(() => {
    if (confirmed) return;

    setDraft((current) => ({
      ...current,
      ...saleAttempt,
      reviewInvoice,
      customerId,
      paymentTerms: "Immediate",
      search,
      lines,
      activeLineProductId,
      paymentMethodId,
      delivery,
      couponInput,
      appliedCouponCode,
      cashReceivedInput,
      cardNameInput,
      cardInstallmentsInput,
      paymentCardId,
      cardPaymentPlanId,
      combinedPayment,
      customerName,
      customerPhone,
    }));
  }, [
    saleAttempt,
    reviewInvoice,
    customerId,
    search,
    lines,
    activeLineProductId,
    paymentMethodId,
    delivery,
    couponInput,
    appliedCouponCode,
    cashReceivedInput,
    cardNameInput,
    cardInstallmentsInput,
    paymentCardId,
    cardPaymentPlanId,
    combinedPayment,
    customerName,
    customerPhone,
    confirmed,
    setDraft,
  ]);

  useEffect(() => {
    if (locked || pendingRecovery) return;
    setPaymentMethodId((current) =>
      availablePaymentMethods.some((method) => method.id === current)
        ? current
        : (availablePaymentMethods[0]?.id ?? ""),
    );
  }, [availablePaymentMethods, locked, pendingRecovery]);

  const resetSale = () => {
    setSaleAttempt(releaseWholesaleSaleAttempt());
    setCustomerId("");
    setCustomerFieldsKey((key) => key + 1);
    setLines([]);
    setActiveLineProductId(null);
    setConfirmed(false);
    setConfirmedSale(null);
    setPaymentDialogOpen(false);
    setReviewInvoice(false);
    setFiscalDialog(null);
    setCancelled(null);
    setSaleError(null);
    setUncertainAttempt(false);
    setIsPrintingReceipt(false);
    setConfirmNegativeStock(false);
    setCouponInput("");
    setAppliedCouponCode("");
    setCashReceivedInput("");
    setCardNameInput("");
    setCardInstallmentsInput("");
    setPaymentCardId("");
    setCardPaymentPlanId("");
    setCombinedPayment(undefined);
    setCustomerName("");
    setCustomerPhone("");
    setDelivery("Entregado");
    setPaymentMethodId(
      resolveSelectedPaymentMethodId("", availablePaymentMethods),
    );
    setSearch("");
    setCatalogDialogOpen(false);
    setCatalogPage(0);
    inputRef.current?.focus();
  };

  const clearCart = () => {
    setLines([]);
    setActiveLineProductId(null);
    setSaleError(null);
    setConfirmClear(false);
    setConfirmNegativeStock(false);
  };

  const applyCoupon = () => {
    const code = applyCouponCode(couponInput);
    if (!code) {
      toast.error("Ingresá un código de cupón.");
      return;
    }

    setCouponInput(code);
    setAppliedCouponCode(code);
    setSaleError(null);
  };

  const removeCoupon = () => {
    setCouponInput("");
    setAppliedCouponCode(clearAppliedCoupon());
    setSaleError(null);
  };

  const annulSale = async () => {
    const r = cancelReason.trim();
    if (!confirmedSale) return;
    await cancelSaleMutation.mutateAsync({ id: confirmedSale.id, reason: r });
    setCancelled({ reason: r || "Sin motivo informado" });
    setConfirmCancel(false);
    setCancelReason("");
  };

  useEffect(() => {
    const handleQuantityShortcut = (event: KeyboardEvent) => {
      if (
        locked ||
        pendingRecovery ||
        paymentDialogOpen ||
        catalogDialogOpen ||
        createSaleMutation.isPending ||
        !event.altKey ||
        event.ctrlKey ||
        event.metaKey
      )
        return;

      const key = event.key.toLowerCase();
      const code = event.code.toLowerCase();
      const isIncrease =
        key === "+" || key === "=" || code === "equal" || code === "numpadadd";
      const isDecrease =
        key === "-" ||
        key === "_" ||
        code === "minus" ||
        code === "numpadsubtract";

      if (!isIncrease && !isDecrease) return;

      const itemKey =
        activeLineProductId ??
        (lines.at(-1) ? getCartItemKey(lines.at(-1)!.product) : null);
      if (!itemKey) return;

      event.preventDefault();
      setActiveLineProductId(itemKey);
      setLines((current) =>
        adjustLineQuantity(current, itemKey, isIncrease ? 1 : -1),
      );
      inputRef.current?.focus();
    };

    window.addEventListener("keydown", handleQuantityShortcut);
    return () => window.removeEventListener("keydown", handleQuantityShortcut);
  }, [
    activeLineProductId,
    lines,
    locked,
    pendingRecovery,
    paymentDialogOpen,
    catalogDialogOpen,
    createSaleMutation.isPending,
  ]);

  const acceptConfirmedSale = (sale: Sale, openInvoiceReview: boolean) => {
    setUncertainAttempt(false);
    setPaymentDialogOpen(false);
    setConfirmedSale(sale);
    setReviewInvoice(openInvoiceReview);
    if (openInvoiceReview) setFiscalDialog("review");
    setCustomerId((current) => sale.customerId ?? current);
    setCustomerName(sale.customerName ?? "");
    setCustomerPhone(sale.customerPhone ?? "");
    setConfirmed(true);
    setConfirmNegativeStock(false);
    setCouponInput("");
    setAppliedCouponCode("");
    setCashReceivedInput("");
    const fiscal = sale.automaticBilling;
    toast.success(`Venta ${sale.number} confirmada.`, {
      description:
        fiscal?.status === "authorized"
          ? `Factura C ${fiscal.number} autorizada.`
          : fiscal?.status === "skipped"
            ? (fiscal.message ?? undefined)
            : undefined,
    });
    if (
      fiscal &&
      fiscal.status !== "authorized" &&
      fiscal.status !== "skipped"
    ) {
      toast.warning("Revisá la facturación de esta venta en Ventas.", {
        description: fiscal.message ?? undefined,
      });
    }
  };
  const handleSaleFailure = (error: unknown) => {
    const definitiveRejection =
      error instanceof ApiError && error.status >= 400 && error.status < 500;
    if (definitiveRejection) {
      setSaleAttempt(releaseWholesaleSaleAttempt());
      setUncertainAttempt(false);
      if (selectedCardPlan || combinedPayment) {
        void queryClient.invalidateQueries({ queryKey: ["settings"] });
      }
      if (isSalePriceChanged(error)) {
        setPricingRevision((revision) => revision + 1);
        void previewQuery.refetch();
      }
    } else {
      setUncertainAttempt(true);
    }
    const message = getSaleCreationErrorMessage(error);
    setSaleError(message);
    toast.error(message);
    inputRef.current?.focus();
  };
  const recoverSale = async (payload: CreateSaleInput) => {
    setSaleError(null);
    try {
      const sale = await createSaleMutation.mutateAsync(payload);
      acceptConfirmedSale(sale, payload.reviewInvoice === true);
      return sale;
    } catch (error) {
      handleSaleFailure(error);
    }
  };
  if (pendingRecovery && !locked) {
    return (
      <AppShell
        title="Nueva venta"
        subtitle="Comprobá el resultado de la venta anterior"
      >
        <div className="grid min-w-0 grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <div
            className="min-w-0 xl:col-start-2"
            role="region"
            aria-label="Resumen de venta"
          >
            <SaleAttemptRecovery
              payload={pendingRecovery}
              pending={createSaleMutation.isPending}
              error={saleError}
              onRecover={recoverSale}
            />
          </div>
        </div>
      </AppShell>
    );
  }

  if (
    !locked &&
    (productsQuery.isLoading ||
      combosQuery.isLoading ||
      settingsQuery.isLoading ||
      stockQuery.isLoading)
  ) {
    return (
      <AppShell
        title="Nueva venta"
        subtitle="Escaneá un código o buscá el producto"
      >
        <Card className="app-card-body text-sm text-muted-foreground">
          Cargando productos...
        </Card>
      </AppShell>
    );
  }

  if (
    !locked &&
    (productsQuery.error ||
      combosQuery.error ||
      settingsQuery.error ||
      stockQuery.error)
  ) {
    return (
      <AppShell
        title="Nueva venta"
        subtitle="Escaneá un código o buscá el producto"
      >
        <Card className="app-card-body text-sm text-destructive">
          No se pudo cargar la venta.
        </Card>
      </AppShell>
    );
  }

  if (!locked && !settingsQuery.data) {
    return (
      <AppShell
        title="Nueva venta"
        subtitle="Escaneá un código o buscá el producto"
      >
        <Card className="app-card-body text-sm text-destructive">
          No se pudo cargar la configuración de venta.
        </Card>
      </AppShell>
    );
  }

  const receiptHeaderLines = settingsQuery.data
    ? buildReceiptHeaderLines(settingsQuery.data)
    : ["Comprobante de venta"];
  const receiptFooter = getReceiptFooter(
    settingsQuery.data?.receipt ?? { header: "", footer: "" },
  );

  const addProduct = (p: SaleCatalogItem) => {
    if (locked) return;
    if (
      p.archived ||
      (p.itemType === "Product" && (p.isFilmPack || p.saleEnabled === false))
    ) {
      toast.error("El producto o combo no está disponible para esta venta.");
      return;
    }
    setLines((curr) => {
      const next = addOrIncrementLine(curr, p);
      const activeLine = next.find(
        (line) =>
          getCartItemKey(line.product) === getCartItemKey(p) ||
          (!!line.product.barcode && line.product.barcode === p.barcode),
      );
      setActiveLineProductId(
        activeLine ? getCartItemKey(activeLine.product) : getCartItemKey(p),
      );
      return next;
    });
    setSaleError(null);
    inputRef.current?.focus();
  };

  const removeProduct = (itemKey: string) => {
    setLines((current) => {
      const next = current.filter(
        (line) => getCartItemKey(line.product) !== itemKey,
      );
      setActiveLineProductId((activeId) =>
        activeId === itemKey
          ? next.at(-1)
            ? getCartItemKey(next.at(-1)!.product)
            : null
          : activeId,
      );
      return next;
    });
  };

  const openCatalog = () => {
    setCatalogPage(0);
    setCatalogDialogOpen(true);
  };

  const selectCatalogItem = (item: SaleCatalogItem) => {
    addProduct(item);
    setSearch("");
    setCatalogDialogOpen(false);
  };

  const submitCatalogSearch = async () => {
    if (locked) return;
    const query = search.trim();
    if (!query) {
      openCatalog();
      return;
    }

    try {
      const found =
        (await catalogRepository.findByBarcode(query)) ??
        findCatalogItemByBarcode(saleCatalogItems, query);
      if (found) {
        addProduct(
          found.itemType === "Combo"
            ? enrichComboStock(found.item, stockByProductId)
            : (saleProducts.find((product) => product.id === found.item.id) ??
                found.item),
        );
        setSearch((current) => (current.trim() === query ? "" : current));
      } else {
        openCatalog();
      }
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "No se pudo buscar el producto o combo. Intentá nuevamente.",
      );
    }
    inputRef.current?.focus();
  };

  const submitSale = async (allowNegativeStock: boolean) => {
    if (lines.length === 0 || reviewUnavailable) return;
    if (!selectedPaymentMethod) {
      toast.error("No hay métodos de pago activos para completar la venta.");
      return;
    }
    if (!canSubmitQuotedSale) {
      toast.error(
        quoteBlockingMessage ??
          "Esperá a que se calcule el total final de la venta.",
      );
      return;
    }

    setSaleError(null);

    try {
      const payload: CreateSaleInput = {
        ...checkoutTerms,
        ...checkoutPaymentInput,
        reviewInvoice: reviewInvoice || undefined,
        expectedPricingFingerprint: quoteQuery.data?.pricing?.fingerprint,
        customerName: customerName.trim() || undefined,
        customerPhone: customerPhone.trim() || undefined,
        cardPayment: combinedPayment ? undefined : cardPayment,
        deliveryStatus: delivery,
        items: quoteLines.map((item, index) => {
          const line = lines[index];
          if (line.product.itemType === "Product" && line.product.filmPackId)
            return item;
          const cuts = getLineCutModels(line);
          return cuts.length
            ? {
                ...item,
                cutModels: cuts.map((cut) => ({
                  ...cut,
                  model: cut.model.trim(),
                })),
              }
            : item;
        }),
        allowNegativeStock,
        couponCode: appliedCouponCode || undefined,
      };
      const attempt = resolveWholesaleSaleAttempt(saleAttempt, payload);
      setSaleAttempt({
        operationId: attempt.operationId,
        operationFingerprint: attempt.operationFingerprint,
      });
      const sale = await createSaleMutation.mutateAsync(attempt.payload);
      acceptConfirmedSale(sale, attempt.payload.reviewInvoice === true);
    } catch (error) {
      handleSaleFailure(error);
    }
  };

  const confirmSale = async () => {
    if (reviewUnavailable) return;
    if (!canSubmitQuotedSale) {
      toast.error(
        quoteBlockingMessage ??
          "Esperá a que se calcule el total final de la venta.",
      );
      return;
    }

    if (negativeStockWarnings.length > 0) {
      setConfirmNegativeStock(true);
      return;
    }

    await submitSale(false);
  };

  const printReceipt = async () => {
    if (isPrintingReceipt) return;

    if (!confirmedSale) {
      toast.error("Primero confirmá la venta para imprimir el comprobante.");
      return;
    }

    setIsPrintingReceipt(true);
    try {
      await printReceiptBySaleId({
        saleId: confirmedSale.id,
        source: "new-sale",
        printerBridge: window.retailCore?.printer,
      });
      toast.success("Comprobante enviado a impresión.");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "No se pudo imprimir el comprobante.",
      );
    } finally {
      setIsPrintingReceipt(false);
    }
  };

  return (
    <AppShell
      title="Nueva venta"
      subtitle="Escaneá un código o buscá el producto"
    >
      <fieldset
        disabled={createSaleMutation.isPending}
        className="grid min-w-0 grid-cols-1 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-5 items-start pb-20 xl:pb-0"
      >
        <div className="flex min-w-0 flex-col gap-5">
          <Card className="app-card-body">
            <div className="flex items-center gap-2">
              <div className="relative min-w-0 flex-1">
                <ScanLine className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-accent" />
                <Input
                  ref={inputRef}
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  onKeyDown={(event) => {
                    if (isScannerSubmitKey(event.key)) {
                      event.preventDefault();
                      void submitCatalogSearch();
                    }
                  }}
                  aria-label="Código del producto"
                  placeholder="Ingresá o escaneá un código"
                  className="h-14 pl-12 text-base placeholder:text-muted-foreground"
                  autoComplete="off"
                  disabled={locked}
                  autoFocus
                />
              </div>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-14 w-14 shrink-0 text-accent [&_svg]:size-5"
                onClick={openCatalog}
                aria-label="Buscar productos"
                aria-haspopup="dialog"
                aria-expanded={catalogDialogOpen}
                disabled={locked}
              >
                <Search aria-hidden="true" />
              </Button>
            </div>
          </Card>

          <Card className="overflow-hidden">
            <CardToolbar className="flex items-center justify-between gap-3">
              <h2 className="font-semibold app-card-title">
                Carrito ({lines.length})
              </h2>
              {!locked && lines.length > 0 && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-muted-foreground hover:text-destructive"
                  onClick={() => setConfirmClear(true)}
                >
                  <Trash2 /> Vaciar carrito
                </Button>
              )}
              {locked && !cancelled && (
                <span className="text-xs text-success">✓ Confirmada</span>
              )}
              {cancelled && (
                <span className="text-xs text-destructive">✕ Anulada</span>
              )}
            </CardToolbar>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead className="text-left text-sm text-foreground border-b border-border bg-card">
                  <tr>
                    <th className="app-table-heading font-medium">Producto</th>
                    <th className="app-table-heading font-medium text-center w-32">
                      Cantidad
                    </th>
                    <th className="app-table-heading font-medium text-right w-32">
                      {locked && priceAdjustment === 0
                        ? "Precio"
                        : "Precio base"}
                    </th>
                    <th className="app-table-heading font-medium text-right w-32">
                      Subtotal
                    </th>
                    <th className="w-10"></th>
                  </tr>
                </thead>
                <tbody>
                  {lines.length === 0 && (
                    <tr>
                      <td
                        colSpan={5}
                        className="px-5 py-10 text-center text-muted-foreground text-sm"
                      >
                        Escaneá un código o buscá por nombre o modelo de
                        celular.
                      </td>
                    </tr>
                  )}
                  {displayLines.map((l) => {
                    const product = l.product;
                    const itemKey = getCartItemKey(product);
                    const isCombo = product.itemType === "Combo";

                    return (
                      <tr
                        key={itemKey}
                        onMouseDown={() => setActiveLineProductId(itemKey)}
                        className={cn(
                          "border-b border-border/60 last:border-0",
                          activeLineProductId === itemKey &&
                            !locked &&
                            "bg-muted/25",
                          locked && "text-muted-foreground",
                        )}
                      >
                        <td className="px-5 py-3">
                          <div className="flex items-center gap-2 font-medium">
                            <span>{l.product.name}</span>
                            {isCombo && (
                              <span className="rounded-full bg-accent/10 px-2 py-0.5 text-[10px] font-medium text-accent">
                                Combo
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-muted-foreground font-mono">
                            {l.product.barcode || (isCombo ? "Sin código" : "")}
                          </div>
                          {isCombo && product.items.length > 0 && (
                            <div className="mt-1 text-[11px] text-muted-foreground">
                              {product.items
                                .map(
                                  (item) => `${item.qty}x ${item.productName}`,
                                )
                                .join(" + ")}
                            </div>
                          )}
                          {l.cutModels.length > 0 &&
                            (locked || (!isCombo && product.filmPackId) ? (
                              <div className="mt-1 text-xs text-muted-foreground">
                                {l.cutModels
                                  .map(({ model, qty }) => `${qty}× ${model}`)
                                  .join(" · ")}
                              </div>
                            ) : (
                              <SaleCutModelFields
                                models={l.cutModels}
                                quantity={l.qty}
                                onChange={(cutModels) =>
                                  setLines((current) =>
                                    current.map((line) =>
                                      getCartItemKey(line.product) === itemKey
                                        ? { ...line, cutModels }
                                        : line,
                                    ),
                                  )
                                }
                              />
                            ))}
                        </td>
                        <td className="px-5 py-3">
                          {locked ? (
                            <div className="text-center tabular-nums">
                              {l.qty}
                            </div>
                          ) : (
                            <div className="flex items-center justify-center gap-1.5">
                              <button
                                type="button"
                                aria-label={`Disminuir cantidad de ${l.product.name}`}
                                onFocus={() => setActiveLineProductId(itemKey)}
                                onClick={() =>
                                  setLines((ls) =>
                                    setLineQuantity(ls, itemKey, l.qty - 1),
                                  )
                                }
                                className="h-7 w-7 rounded border border-border hover:bg-muted"
                              >
                                -
                              </button>
                              <Input
                                type="number"
                                min={1}
                                value={l.qty}
                                aria-label={`Cantidad de ${l.product.name}`}
                                onFocus={() => setActiveLineProductId(itemKey)}
                                onChange={(e) =>
                                  setLines((ls) =>
                                    setLineQuantity(
                                      ls,
                                      itemKey,
                                      e.target.value,
                                    ),
                                  )
                                }
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    inputRef.current?.focus();
                                  }
                                }}
                                onBlur={() =>
                                  setLines((ls) =>
                                    setLineQuantity(ls, itemKey, l.qty),
                                  )
                                }
                                className="h-8 w-16 text-center tabular-nums"
                              />
                              <button
                                type="button"
                                aria-label={`Aumentar cantidad de ${l.product.name}`}
                                onFocus={() => setActiveLineProductId(itemKey)}
                                onClick={() =>
                                  setLines((ls) =>
                                    setLineQuantity(ls, itemKey, l.qty + 1),
                                  )
                                }
                                className="h-7 w-7 rounded border border-border hover:bg-muted"
                              >
                                +
                              </button>
                            </div>
                          )}
                        </td>
                        <td className="px-5 py-3 text-right tabular-nums text-muted-foreground">
                          <span className="inline-flex items-center gap-1">
                            <span>{formatARS(l.cartPrice)}</span>
                            {!locked && (
                              <SaleItemPriceEditor
                                name={l.product.name}
                                priceAmountCents={pesosToAmountCents(
                                  l.cartPrice,
                                )}
                                hasManualPrice={
                                  l.manualBasePriceAmountCents !== undefined
                                }
                                disabled={createSaleMutation.isPending}
                                onApply={(manualBasePriceAmountCents) => {
                                  setLines((current) =>
                                    current.map((line) =>
                                      getCartItemKey(line.product) === itemKey
                                        ? {
                                            ...line,
                                            manualBasePriceAmountCents,
                                          }
                                        : line,
                                    ),
                                  );
                                  setSaleError(null);
                                }}
                              />
                            )}
                          </span>
                          {l.habitualPrice !== l.cartPrice ? (
                            <span className="block text-xs text-muted-foreground">
                              Habitual {formatARS(l.habitualPrice)}
                            </span>
                          ) : null}
                        </td>
                        <td className="px-5 py-3 text-right tabular-nums font-medium">
                          {formatARS(l.cartPrice * l.qty)}
                        </td>
                        <td className="px-2 py-3">
                          {!locked && (
                            <button
                              type="button"
                              onClick={() => removeProduct(itemKey)}
                              className="h-7 w-7 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 inline-flex items-center justify-center"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </div>

        <div
          ref={summaryRef}
          className="flex min-w-0 flex-col gap-5"
          role="region"
          aria-label="Resumen de venta"
        >
          <Card className="app-card-body">
            <h2 className="font-semibold mb-3 app-card-title">
              Resumen de venta
            </h2>
            <div className="space-y-2 text-sm">
              {uncertainAttempt && !locked ? (
                <p role="status" className="text-sm text-muted-foreground">
                  No se recibió una respuesta de la venta. Al reintentar se
                  comprobará la misma operación con sus importes originales para
                  evitar duplicados, si mantenés los datos de la venta.
                </p>
              ) : null}
              {settingsQuery.data?.wholesaleEnabled === true && (
                <p
                  className="rounded-md bg-muted/40 px-3 py-2 text-sm font-medium"
                  aria-label="Lista y escala de venta"
                >
                  {pricingContextLabel(
                    confirmedSale
                      ? confirmedSale.pricingSnapshot
                      : previewQuery.data,
                    true,
                  )}
                </p>
              )}
              {!locked &&
              (previewQuery.isFetching ||
                priceQuery.isFetching ||
                quoteQuery.isFetching ||
                previewQuery.isPlaceholderData ||
                priceQuery.isPlaceholderData ||
                quoteQuery.isPlaceholderData) ? (
                <p role="status" className="text-xs text-muted-foreground">
                  Recalculando...
                </p>
              ) : null}
              <Row
                label="Subtotal"
                value={formatAmountCentsAsARS(baseSubtotal)}
              />
              {priceAdjustment !== 0 && (
                <Row
                  label="Ajuste de precio (21%)"
                  value={formatAmountCentsAsARS(priceAdjustment)}
                  muted
                />
              )}
              {(pricing?.discount ?? 0) > 0 && pricing?.couponCode && (
                <Row
                  label={`Cupón ${pricing.couponCode}`}
                  value={`-${formatARS(pricing.discount)}`}
                  muted
                />
              )}
              {(pricing?.surcharge ?? 0) > 0 && (
                <Row
                  label={
                    pricing?.finance?.payments
                      ? "Recargo"
                      : `Recargo ${paymentLabel} ${basisPointsToPercentInput(pricing?.surchargeBasisPoints ?? 0)}%`
                  }
                  value={formatARS(pricing?.surcharge ?? 0)}
                  muted
                />
              )}
              {rounding !== 0 && (
                <Row
                  label="Redondeo"
                  value={formatAmountCentsAsARS(rounding)}
                  muted
                />
              )}
              <div className="border-t border-border my-3" />
              <div className="flex justify-between text-base">
                <span className="font-semibold">Total</span>
                <span
                  className="font-semibold tabular-nums"
                  data-testid="sale-total"
                >
                  {formatARS(saleTotal)}
                </span>
              </div>
              {locked && pricing && !cancelled && (
                <SalePaymentCommission {...pricing} />
              )}
              {locked && pricing?.finance?.payments && (
                <CombinedSalePaymentSummary
                  payments={pricing.finance.payments}
                  showCommission
                />
              )}
              {pricing?.finance?.cardPayment && (
                <Row
                  label="Tarjeta"
                  value={formatCardPayment(pricing.finance.cardPayment)}
                />
              )}
              {pricing?.finance?.paymentTerms === "DirectInstallments" ? (
                <p className="text-xs text-muted-foreground">
                  {pricing.finance.installments.length} cuotas mensuales ·
                  primer vencimiento {pricing.finance.installments[0]?.dueDate}
                </p>
              ) : pricing?.finance?.cardPlan ? (
                <p className="text-xs text-muted-foreground">
                  {pricing.finance.cardPlan.installmentCount} cuotas con tarjeta
                  · {pricing.finance.cardPlan.processor}
                </p>
              ) : null}
              {locked && pricing?.cashReceived != null && (
                <Row
                  label="Dinero recibido"
                  value={formatARS(pricing.cashReceived)}
                />
              )}
              {locked && pricing?.change != null && (
                <Row label="Vuelto" value={formatARS(pricing.change)} />
              )}
            </div>

            {!locked ? (
              <section
                className="mt-5 space-y-4 border-t border-border pt-4"
                aria-labelledby="sale-customer-title"
              >
                <h3 id="sale-customer-title" className="text-sm font-semibold">
                  Cliente
                </h3>
                <SaleCustomerFields
                  key={customerFieldsKey}
                  customerId={customerId}
                  name={customerName}
                  phone={customerPhone}
                  required={false}
                  wholesaleEnabled={
                    settingsQuery.data?.wholesaleEnabled === true
                  }
                  onSelect={(id, name, phone) => {
                    setCustomerId(id);
                    setCustomerName(name);
                    setCustomerPhone(phone);
                  }}
                  onDetailsChange={(name, phone) => {
                    setCustomerName(name);
                    setCustomerPhone(phone);
                  }}
                />
              </section>
            ) : null}

            {!locked && (
              <div className="mt-4 space-y-2 border-t border-border pt-4">
                <Label
                  htmlFor="sale-coupon"
                  className="text-xs text-muted-foreground"
                >
                  Cupón de descuento
                </Label>
                <div className="flex gap-2">
                  <Input
                    id="sale-coupon"
                    value={couponInput}
                    onChange={(event) => setCouponInput(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        applyCoupon();
                      }
                    }}
                    placeholder="Ingresar código"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!couponInput.trim()}
                    onClick={applyCoupon}
                  >
                    Aplicar
                  </Button>
                </div>
                {appliedCouponCode && (
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-muted-foreground">
                      {priceQuery.isFetching
                        ? `Validando ${appliedCouponCode}...`
                        : priceQuery.data?.couponCode === appliedCouponCode
                          ? `Cupón aplicado: ${appliedCouponCode}`
                          : `Código ingresado: ${appliedCouponCode}`}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2"
                      onClick={removeCoupon}
                    >
                      Quitar
                    </Button>
                  </div>
                )}
              </div>
            )}

            <div className="mt-5">
              <div className="text-xs text-muted-foreground mb-2">Entrega</div>
              <div className="grid grid-cols-2 gap-2">
                <PagoBtn
                  icon={<CheckCircle2 className="h-4 w-4" />}
                  label="Entregar ahora"
                  active={delivery === "Entregado"}
                  onClick={() => !locked && setDelivery("Entregado")}
                  disabled={locked}
                />
                <PagoBtn
                  icon={<Clock className="h-4 w-4" />}
                  label="Pendiente"
                  active={delivery === "Pendiente"}
                  onClick={() => !locked && setDelivery("Pendiente")}
                  disabled={locked || cutLines.length > 0}
                />
              </div>
              {!locked && delivery === "Pendiente" && (
                <p className="text-[11px] text-muted-foreground mt-2">
                  El stock quedará reservado hasta marcar la venta como
                  entregada.
                </p>
              )}
            </div>

            {!locked && negativeStockWarnings.length > 0 && (
              <div className="mt-4 rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-foreground">
                Hay productos que dejarán stock negativo si confirmás la venta.
              </div>
            )}

            {!locked && paymentEntryIssue ? (
              <div
                id="sale-confirmation-issue"
                role="status"
                className="mt-4 rounded-md border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground"
              >
                {paymentEntryIssue}
              </div>
            ) : null}
            {!locked && priceQuery.isFetching && lines.length > 0 ? (
              <p className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                Actualizando total...
              </p>
            ) : null}
            {saleError && !paymentDialogOpen && (
              <div
                role="alert"
                className="mt-4 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {saleError}
              </div>
            )}

            <div className="mt-5 space-y-2">
              {!locked && (
                <Button
                  ref={paymentButtonRef}
                  type="button"
                  className="w-full"
                  aria-haspopup="dialog"
                  aria-expanded={paymentDialogOpen}
                  aria-describedby={
                    paymentEntryIssue ? "sale-confirmation-issue" : undefined
                  }
                  onClick={() => setPaymentDialogOpen(true)}
                  disabled={Boolean(paymentEntryIssue)}
                >
                  <Wallet /> Elegir medio de pago
                </Button>
              )}
              {locked && !cancelled && (
                <>
                  <Button
                    variant="outline"
                    className="w-full"
                    disabled={isPrintingReceipt}
                    onClick={() => void printReceipt()}
                  >
                    <Printer />{" "}
                    {isPrintingReceipt
                      ? "Imprimiendo..."
                      : "Imprimir comprobante interno"}
                  </Button>
                  {(billingEnabled ||
                    reviewInvoice ||
                    saleHasFiscalDocument) && (
                    <Button
                      variant="outline"
                      className="w-full"
                      onClick={() => setFiscalDialog("review")}
                    >
                      {saleHasFiscalDocument
                        ? "Ver facturación"
                        : "Facturar venta"}
                    </Button>
                  )}
                  {!saleHasFiscalDocument && (
                    <Button
                      variant="outline"
                      className="w-full text-destructive hover:text-destructive"
                      onClick={() => setConfirmCancel(true)}
                    >
                      <Undo2 /> Anular venta
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    className="w-full"
                    onClick={resetSale}
                  >
                    <FilePlus2 /> Nueva venta
                  </Button>
                </>
              )}
              {locked && cancelled && (
                <Button className="w-full" onClick={resetSale}>
                  <FilePlus2 /> Nueva venta
                </Button>
              )}
            </div>
          </Card>

          {locked ? (
            <Card className="app-card-body">
              <h2 className="mb-3 app-card-title font-semibold">
                Comprobante de venta
              </h2>
              <div
                className={cn(
                  "receipt-preview bg-white border border-dashed border-border rounded-md p-4 font-mono text-[11px] text-foreground leading-5",
                  cancelled && "opacity-60",
                )}
              >
                <div className="text-center font-semibold text-sm">
                  {receiptHeaderLines[0]}
                </div>
                {receiptHeaderLines.slice(1).map((line) => (
                  <div key={line} className="text-center text-muted-foreground">
                    {line}
                  </div>
                ))}
                <div className="border-t border-dashed border-border my-2" />
                <div className="flex justify-between">
                  <span>Comp.</span>
                  <span>{receiptNumber}</span>
                </div>
                <div className="flex justify-between">
                  <span>Fecha</span>
                  <span>{formatReceiptDateTimeAR(confirmedSale?.date)}</span>
                </div>
                <div className="border-t border-dashed border-border my-2" />
                {settingsQuery.data?.wholesaleEnabled === true && (
                  <p>
                    {pricingContextLabel(
                      confirmedSale
                        ? confirmedSale.pricingSnapshot
                        : previewQuery.data,
                    )}
                  </p>
                )}
                {displayLines.map((l) => {
                  const product = l.product;
                  const showComboComponents =
                    product.itemType === "Combo" &&
                    settingsQuery.data?.comboTicketMode ===
                      "ComboWithComponents";

                  return (
                    <div
                      key={getCartItemKey(l.product)}
                      className="space-y-0.5"
                    >
                      <div className="flex justify-between gap-2">
                        <span className="truncate">
                          {l.qty}x {l.product.name}
                        </span>
                        <span className="tabular-nums">
                          {formatARS(l.product.price * l.qty)}
                        </span>
                      </div>
                      {showComboComponents &&
                        product.items.map((item) => (
                          <div
                            key={item.productId}
                            className="pl-3 text-muted-foreground"
                          >
                            {item.qty * l.qty}x {item.productName}
                          </div>
                        ))}
                    </div>
                  );
                })}
                <div className="border-t border-dashed border-border my-2" />
                {pricing &&
                  ((pricing.discount ?? 0) > 0 ||
                    (pricing.surcharge ?? 0) > 0 ||
                    rounding !== 0) && (
                    <div className="flex justify-between">
                      <span>Subtotal</span>
                      <span className="tabular-nums">
                        {formatARS(pricing.subtotal)}
                      </span>
                    </div>
                  )}
                {(pricing?.discount ?? 0) > 0 && pricing?.couponCode && (
                  <div className="flex justify-between gap-2">
                    <span className="truncate">Cupón {pricing.couponCode}</span>
                    <span className="tabular-nums">
                      -{formatARS(pricing.discount)}
                    </span>
                  </div>
                )}
                {(pricing?.surcharge ?? 0) > 0 && (
                  <div className="flex justify-between gap-2">
                    <span className="truncate">
                      {pricing?.finance?.payments
                        ? "Recargo"
                        : `Recargo ${basisPointsToPercentInput(pricing?.surchargeBasisPoints ?? 0)}%`}
                    </span>
                    <span className="tabular-nums">
                      {formatARS(pricing?.surcharge ?? 0)}
                    </span>
                  </div>
                )}
                {rounding !== 0 && (
                  <div className="flex justify-between gap-2">
                    <span>Redondeo</span>
                    <span>{formatAmountCentsAsARS(rounding)}</span>
                  </div>
                )}
                <div className="flex justify-between font-semibold">
                  <span>TOTAL</span>
                  <span className="tabular-nums">{formatARS(saleTotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Pago</span>
                  <span>{paymentLabel || "Sin método"}</span>
                </div>
                {pricing?.finance?.payments && (
                  <CombinedSalePaymentSummary
                    payments={pricing.finance.payments}
                  />
                )}
                {pricing?.finance?.paymentTerms === "DirectInstallments" ? (
                  <div className="my-2 border-y border-dashed border-border py-2">
                    <div>
                      Anticipo:{" "}
                      {formatARS(pricing.finance.upfrontAmountCents / 100)}
                    </div>
                    <div>
                      Saldo en cuotas:{" "}
                      {formatARS(pricing.finance.financedAmountCents / 100)}
                    </div>
                    {pricing.finance.installments.map((item) => (
                      <div key={item.number}>
                        Cuota {item.number} · {item.dueDate} ·{" "}
                        {formatARS(item.amountCents / 100)}
                      </div>
                    ))}
                  </div>
                ) : pricing?.finance?.cardPlan ? (
                  <div className="my-2 border-y border-dashed border-border py-2">
                    {pricing.finance.cardPlan.installmentCount} cuotas con
                    tarjeta · {pricing.finance.cardPlan.processor}
                  </div>
                ) : null}
                {pricing?.cashReceived != null && (
                  <div className="flex justify-between">
                    <span>Recibido</span>
                    <span>{formatARS(pricing.cashReceived)}</span>
                  </div>
                )}
                {pricing?.change != null && (
                  <div className="flex justify-between">
                    <span>Vuelto</span>
                    <span>{formatARS(pricing.change)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span>Entrega</span>
                  <span>{delivery}</span>
                </div>
                {cancelled && (
                  <div className="text-center mt-2 text-destructive font-semibold">
                    ** VENTA ANULADA **
                  </div>
                )}
                <div className="text-center mt-2 text-muted-foreground">
                  {receiptFooter}
                </div>
                <div
                  className="text-center mt-1 text-muted-foreground"
                  aria-hidden="true"
                >
                  {RECEIPT_FINAL_RULE}
                </div>
              </div>
              {confirmed && !cancelled && (
                <div className="mt-3 text-xs text-success">
                  ✓ Venta {receiptNumber} confirmada.{" "}
                  {delivery === "Entregado"
                    ? "Stock actualizado."
                    : "Stock reservado hasta la entrega."}
                </div>
              )}
              {cancelled && (
                <div className="mt-3 text-xs text-destructive">
                  ✕ Venta {receiptNumber} anulada.{" "}
                  {cutLines.length > 0
                    ? "Se registraron las láminas cortadas como descarte."
                    : "Stock devuelto al inventario."}
                  <div className="text-muted-foreground mt-1">
                    Motivo: {cancelled.reason}
                  </div>
                </div>
              )}
            </Card>
          ) : null}
        </div>
      </fieldset>

      {!locked ? (
        <div className="fixed inset-x-0 bottom-0 z-20 flex items-center justify-between gap-3 border-t border-border bg-background/95 px-6 py-3 backdrop-blur xl:hidden">
          <div className="text-sm">
            <span className="text-muted-foreground">Total de la venta</span>
            <div className="text-lg font-semibold tabular-nums">
              {formatARS(saleTotal)}
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              summaryRef.current?.scrollIntoView({ block: "start" })
            }
          >
            Ver resumen
          </Button>
        </div>
      ) : null}

      <SaleCatalogDialog
        open={catalogDialogOpen && !locked}
        onOpenChange={setCatalogDialogOpen}
        returnFocus={() => inputRef.current?.focus()}
        search={search}
        onSearchChange={(value) => {
          setSearch(value);
          setCatalogPage(0);
        }}
        onSearchSubmit={() => {
          if (!search.trim()) return;
          const item =
            findCatalogItemByBarcode(catalogMatches, search)?.item ??
            (catalogMatches.length === 1 ? catalogMatches[0] : undefined);
          if (item) selectCatalogItem(item);
        }}
        categories={categories}
        categoryId={categoryId}
        onCategoryChange={(id) => {
          setCategoryId(id);
          setSubcategoryId(undefined);
          setCatalogPage(0);
        }}
        subcategories={subcategories}
        subcategoryId={subcategoryId}
        onSubcategoryChange={(id) => {
          setSubcategoryId(id);
          setCatalogPage(0);
        }}
        items={visibleCatalogItems}
        prices={catalogPreviewQuery.data?.catalogPrices}
        pricesLoading={catalogPreviewQuery.isPending}
        pricesError={catalogPreviewQuery.isError}
        onSelect={selectCatalogItem}
        page={currentCatalogPage}
        offset={catalogOffset}
        total={catalogMatches.length}
        hasNextPage={currentCatalogPage < lastCatalogPage}
        onPageChange={setCatalogPage}
      />

      <Dialog
        open={paymentDialogOpen}
        onOpenChange={(open) => {
          if (!createSaleMutation.isPending) setPaymentDialogOpen(open);
        }}
      >
        <DialogContent
          className="sm:max-w-lg"
          onCloseAutoFocus={(event) => {
            if (paymentButtonRef.current) {
              event.preventDefault();
              paymentButtonRef.current.focus();
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>Medio de pago</DialogTitle>
            <DialogDescription>Elegí cómo se cobró la venta.</DialogDescription>
          </DialogHeader>

          <fieldset
            className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3"
            aria-label="Métodos habilitados"
            disabled={createSaleMutation.isPending}
          >
            {availablePaymentMethods.map((method) => (
              <PagoBtn
                key={method.id}
                icon={getPaymentMethodIcon(method)}
                label={method.name}
                active={!combinedPayment && paymentMethodId === method.id}
                onClick={() => {
                  setCombinedPayment(undefined);
                  setSaleError(null);
                  if (paymentMethodId === method.id) return;
                  setPaymentMethodId(method.id);
                  setCashReceivedInput("");
                  setCardNameInput("");
                  setCardInstallmentsInput("");
                  setPaymentCardId("");
                  setCardPaymentPlanId("");
                  setSaleError(null);
                }}
              />
            ))}
            {availablePaymentMethods.length > 1 && (
              <PagoBtn
                icon={<Wallet className="h-4 w-4" />}
                label="Combinado"
                active={Boolean(combinedPayment)}
                onClick={() => {
                  setCombinedPayment(
                    (previous) =>
                      previous ?? {
                        firstAmount: "",
                        methods: [
                          emptyCombinedMethod(paymentMethodId),
                          emptyCombinedMethod(),
                        ],
                      },
                  );
                  setSaleError(null);
                }}
              />
            )}
          </fieldset>

          {combinedPayment && (
            <CombinedSalePaymentFields
              value={combinedPayment}
              methods={availablePaymentMethods}
              cards={configuredCards}
              netAmountCents={netToSplit}
              firstAmountCents={combined?.firstAmountCents}
              disabled={createSaleMutation.isPending}
              onChange={(next) => {
                setCombinedPayment(next);
                setSaleError(null);
              }}
            />
          )}

          {!combinedPayment &&
            useConfiguredCardPlans &&
            availableCards.length > 0 && (
              <fieldset
                className="grid min-w-0 gap-3 sm:grid-cols-2"
                aria-label="Tarjeta y plan"
              >
                <div className="space-y-2">
                  <Label htmlFor="sale-payment-card">Tarjeta</Label>
                  <Select
                    value={selectedCard?.id ?? ""}
                    disabled={createSaleMutation.isPending}
                    onValueChange={(id) => {
                      setPaymentCardId(id);
                      setCardPaymentPlanId("");
                      setSaleError(null);
                    }}
                  >
                    <SelectTrigger id="sale-payment-card" className="w-full">
                      <SelectValue placeholder="Elegir tarjeta" />
                    </SelectTrigger>
                    <SelectContent>
                      {availableCards.map((card) => (
                        <SelectItem key={card.id} value={card.id}>
                          {card.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="sale-card-plan">Plan de cuotas</Label>
                  <Select
                    value={selectedCardPlan?.id ?? ""}
                    disabled={!selectedCard || createSaleMutation.isPending}
                    onValueChange={(id) => {
                      setCardPaymentPlanId(id);
                      setSaleError(null);
                    }}
                  >
                    <SelectTrigger id="sale-card-plan" className="w-full">
                      <SelectValue placeholder="Elegir plan" />
                    </SelectTrigger>
                    <SelectContent>
                      {availableCardPlans.map((plan) => (
                        <SelectItem key={plan.id} value={plan.id}>
                          {plan.installmentCount}{" "}
                          {plan.installmentCount === 1 ? "cuota" : "cuotas"}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </fieldset>
            )}

          {!combinedPayment && recordCardPayment && !useConfiguredCardPlans && (
            <fieldset
              className="grid min-w-0 gap-3 sm:grid-cols-[1fr_9rem]"
              aria-label="Datos de la tarjeta"
              disabled={createSaleMutation.isPending}
            >
              <div className="space-y-2">
                <Label htmlFor="sale-card-name">Tarjeta</Label>
                <Input
                  id="sale-card-name"
                  value={cardNameInput}
                  placeholder="Ej. Tuya o Visa"
                  maxLength={100}
                  required
                  onChange={(event) => {
                    setCardNameInput(event.target.value);
                    setSaleError(null);
                  }}
                />
              </div>
              {selectedPaymentMethod?.supportsInstallments && (
                <div className="space-y-2">
                  <Label htmlFor="sale-card-installments">
                    Cantidad de cuotas
                  </Label>
                  <Input
                    id="sale-card-installments"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={120}
                    step={1}
                    placeholder="Ej. 6"
                    required
                    value={cardInstallmentsInput}
                    onChange={(event) => {
                      setCardInstallmentsInput(event.target.value);
                      setSaleError(null);
                    }}
                  />
                </div>
              )}
            </fieldset>
          )}

          <div className="space-y-2 rounded-md border border-border p-3 text-sm">
            {!combinedPayment && (paymentDialogPricing?.surcharge ?? 0) > 0 && (
              <Row
                label="Recargo al cliente"
                value={formatARS(paymentDialogPricing?.surcharge ?? 0)}
              />
            )}
            <div className="flex items-center justify-between gap-2 font-semibold">
              <span>Total a cobrar</span>
              <output className="text-lg tabular-nums">
                {paymentDialogPricing
                  ? formatARS(paymentDialogPricing.total)
                  : "—"}
              </output>
            </div>
            {paymentDialogPricing && (
              <SalePaymentCommission {...paymentDialogPricing} />
            )}
            {paymentDialogPricing?.finance?.payments && (
              <CombinedSalePaymentSummary
                payments={paymentDialogPricing.finance.payments}
                showCommission
              />
            )}
          </div>

          {!combinedPayment && selectedPaymentMethod?.cashHandling && (
            <div className="space-y-2">
              <Label htmlFor="cash-received">Dinero recibido</Label>
              <Input
                id="cash-received"
                inputMode="decimal"
                value={cashReceivedInput}
                onChange={(event) => {
                  setCashReceivedInput(event.target.value);
                  setSaleError(null);
                }}
                placeholder="Ej. $10.000"
                disabled={createSaleMutation.isPending}
              />
              {pricing?.change != null && (
                <Row label="Vuelto" value={formatARS(pricing.change)} />
              )}
            </div>
          )}

          <fieldset className="min-w-0" disabled={createSaleMutation.isPending}>
            <legend className="mb-2 text-sm font-medium">Comprobante</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="flex min-h-10 items-center gap-2 rounded-md border px-3 py-2 text-sm has-checked:border-accent has-checked:bg-accent/10">
                <input
                  type="radio"
                  name="sale-receipt"
                  className="accent-primary"
                  checked={!reviewInvoice}
                  onChange={() => setReviewInvoice(false)}
                />
                comprobante
              </label>
              <label className="flex min-h-10 items-center gap-2 rounded-md border px-3 py-2 text-sm has-checked:border-accent has-checked:bg-accent/10 has-disabled:opacity-60">
                <input
                  type="radio"
                  name="sale-receipt"
                  className="accent-primary"
                  checked={reviewInvoice}
                  disabled={!billingEnabled}
                  onChange={() => setReviewInvoice(true)}
                />
                Facturar
              </label>
            </div>
            {!billingEnabled && (
              <p className="mt-2 text-xs text-muted-foreground">
                {fiscalSettings.isPending
                  ? "Consultando la configuración fiscal…"
                  : fiscalSettings.isError
                    ? "No se pudo consultar la configuración fiscal."
                    : "Habilitá la emisión en Configuración → Facturación."}
              </p>
            )}
            {!reviewInvoice && fiscalSettings.data?.automatic && (
              <p className="mt-2 text-xs text-muted-foreground">
                La facturación automática sigue activa.
              </p>
            )}
          </fieldset>

          {quoteBlockingMessage && !saleError && (
            <p
              id="payment-confirmation-issue"
              role="status"
              className="text-sm text-muted-foreground"
            >
              {quoteBlockingMessage}
            </p>
          )}
          {saleError && (
            <p role="alert" className="text-sm text-destructive">
              {saleError}
            </p>
          )}

          <DialogFooter>
            <DialogClose asChild>
              <Button
                type="button"
                variant="outline"
                disabled={createSaleMutation.isPending}
              >
                Volver
              </Button>
            </DialogClose>
            <Button
              type="button"
              aria-describedby={
                quoteBlockingMessage && !saleError
                  ? "payment-confirmation-issue"
                  : undefined
              }
              onClick={() => void confirmSale()}
              disabled={
                !canSubmitQuotedSale ||
                reviewUnavailable ||
                createSaleMutation.isPending
              }
            >
              {createSaleMutation.isPending
                ? "Confirmando..."
                : reviewInvoice
                  ? "Confirmar y revisar factura"
                  : "Confirmar venta"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {confirmedSale && fiscalDialog === "review" && (
        <SaleFiscalDialog
          key={confirmedSale.id}
          sale={confirmedSale}
          close={() => setFiscalDialog(null)}
          onShareInvoice={() => setFiscalDialog("whatsapp")}
        />
      )}
      {confirmedSale && fiscalDialog === "whatsapp" && (
        <InvoiceWhatsAppDialog
          sale={confirmedSale}
          close={() => setFiscalDialog(null)}
        />
      )}

      <AlertDialog
        open={confirmNegativeStock}
        onOpenChange={setConfirmNegativeStock}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirmar stock negativo</AlertDialogTitle>
            <AlertDialogDescription>
              Esta venta dejará productos con stock disponible negativo. Si
              confirmás, el stock se actualizará igual.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-2 text-sm">
            {negativeStockWarnings.map((warning) => (
              <div
                key={warning.productId}
                className="rounded-md border border-border bg-muted/40 px-3 py-2"
              >
                <div className="font-medium">{warning.productName}</div>
                <div className="text-xs text-muted-foreground">
                  Disponible: {warning.availableStock}. Venta:{" "}
                  {warning.requestedQty}. Quedará: {warning.resultingStock}.
                </div>
              </div>
            ))}
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Volver</AlertDialogCancel>
            <AlertDialogAction
              disabled={
                !canSubmitQuotedSale ||
                reviewUnavailable ||
                createSaleMutation.isPending
              }
              onClick={() => void submitSale(true)}
            >
              Confirmar venta
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmClear} onOpenChange={setConfirmClear}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Vaciar carrito</AlertDialogTitle>
            <AlertDialogDescription>
              Se eliminarán los {lines.length} ítems del carrito. La venta no se
              llegó a confirmar.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Volver</AlertDialogCancel>
            <AlertDialogAction onClick={clearCart}>Vaciar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={confirmCancel}
        onOpenChange={(o) => {
          setConfirmCancel(o);
          if (!o) setCancelReason("");
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Anular venta {receiptNumber}</AlertDialogTitle>
            <AlertDialogDescription>
              {cutLines.length > 0
                ? "Las láminas cortadas quedarán registradas como descarte y se devolverá el stock de los demás productos."
                : "Se devolverá el stock al inventario."}{" "}
              La venta quedará marcada como anulada y se conservará el
              comprobante.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1.5 py-1">
            <Label className="text-xs text-muted-foreground">
              Motivo de la anulación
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
            <AlertDialogAction onClick={annulSale}>
              <XCircle /> Anular venta
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppShell>
  );
}

function Row({
  label,
  value,
  muted,
}: {
  label: string;
  value: string;
  muted?: boolean;
}) {
  return (
    <div className="flex justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span className={cn("tabular-nums", muted && "text-muted-foreground")}>
        {value}
      </span>
    </div>
  );
}

function enrichComboStock(
  combo: Combo,
  stockByProductId: Map<string, Product>,
): Combo {
  return {
    ...combo,
    items: combo.items.map((item) => {
      const stockProduct = stockByProductId.get(item.productId);

      return {
        ...item,
        stock: stockProduct?.stock ?? item.stock,
        availableStock: stockProduct?.availableStock ?? item.availableStock,
      };
    }),
  };
}

function findCatalogItemByBarcode(
  items: SaleCatalogItem[],
  barcode: string,
):
  | { itemType: "Product"; item: Product }
  | { itemType: "Combo"; item: Combo }
  | undefined {
  const normalized = barcode.trim();
  const item = items.find((candidate) => candidate.barcode === normalized);

  if (!item) {
    return undefined;
  }

  return item.itemType === "Combo"
    ? { itemType: "Combo", item }
    : { itemType: "Product", item };
}

function getPaymentMethodIcon(method: PaymentMethodSetting) {
  if (method.cashHandling || /efectivo/i.test(method.name)) {
    return <Banknote className="h-4 w-4" />;
  }

  if (isCardPaymentMethod(method)) {
    return <CreditCard className="h-4 w-4" />;
  }

  return <Wallet className="h-4 w-4" />;
}

function PagoBtn({
  icon,
  label,
  active,
  onClick,
  disabled,
}: {
  icon: React.ReactNode;
  label: string;
  active: boolean;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      className={cn(
        "flex flex-col items-center justify-center gap-1 py-3 rounded-md border text-xs font-medium transition-colors",
        active
          ? "border-accent bg-accent/10 text-accent"
          : "border-border text-muted-foreground hover:bg-muted",
        disabled && "opacity-60 cursor-not-allowed hover:bg-transparent",
      )}
    >
      {icon}
      {label}
    </button>
  );
}
