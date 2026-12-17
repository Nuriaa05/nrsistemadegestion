import { retailPriceAmountCents } from "@/lib/money";
import {
  unidentifiedConsumer,
  type BillingSettings,
  type FiscalDocument,
  type FiscalIssuer,
  type FiscalRecipient,
  type SaleBillingStatus,
} from "@/lib/billing";
import type {
  CombinedPaymentInput,
  Customer,
  SalePaymentPart,
} from "@/lib/collections";
import type {
  BusinessSettings,
  ReceiptSettings,
  SaleCutCount,
  SaleCutModel,
} from "@/lib/contracts";
import { formatDateInputAR } from "@/lib/formatters";
import type {
  PriceList,
  PricingLine,
  PricingPreview,
  PricingSnapshot,
} from "@/lib/price-lists";
import type { ApiSale } from "@/lib/repositories/sales-repository";
import { isOrderOverdue } from "@/lib/sales-order-follow-up";
import type { SalesOrder } from "@/lib/sales-orders";

import {
  DemoError,
  demoFind,
  demoText as stringValue,
  UNHANDLED,
  type CommerceCatalog,
  type DemoProduct,
  type DemoRequest,
} from "./demo-contracts";

type Catalog = CommerceCatalog & {
  settings: CommerceCatalog["settings"] & {
    business?: BusinessSettings;
    receipt?: ReceiptSettings;
  };
};
type Body = DemoRequest["body"];
type OrderItem = SalesOrder["items"][number];
type DemoSaleItem = OrderItem & { cutModels?: SaleCutModel[] };
type StockLine = Pick<OrderItem, "productId" | "qty">;
type Operation = { payload: string; resultId: string };
type OrderDetails = {
  customerId: string;
  paymentMethodId: string;
  pricing: PricingSnapshot;
  refundedAt?: string;
};

export type DemoCommerce = {
  sales: ApiSale[];
  orders: SalesOrder[];
  billingSettings: BillingSettings;
  fiscalDocuments: Record<
    string,
    { saleId: string; document: FiscalDocument; issueDate: string }
  >;
  orderDetails: Record<string, OrderDetails>;
  saleOperations: Record<string, Operation>;
  orderOperations: Record<string, Operation>;
};

const fiscalIssuer: FiscalIssuer = {
  cuit: "00000000000",
  name: "NR Comercio de Ejemplo",
  address: "Calle Demo 123",
  grossIncome: "DEMO",
  activityStart: "2020-01-01",
  pointOfSale: 1,
};
const fiscalRecipient: FiscalRecipient = {
  vatCondition: 6,
  documentType: 80,
  documentNumber: "00000000000",
  name: "Receptor de Ejemplo",
  address: "Calle Simulada 456",
};
const generalList: PriceList = {
  id: "general",
  name: "General",
  isGeneral: true,
  active: true,
  tiers: [],
};
const zeroDiscount = {
  couponId: null,
  couponCode: null,
  couponType: null,
  couponBasisPoints: null,
  couponValueAmountCents: null,
  discountAmountCents: 0,
};
const noCash = {
  cashReceivedAmountCents: null,
  changeAmountCents: null,
  cashShortfallAmountCents: 0,
};
const noSurcharge = { surchargeBasisPoints: 0, surchargeAmountCents: 0 };
const pageSize = 15;

class DemoPriceChanged extends DemoError {
  readonly code = "PRICE_CHANGED";

  constructor(message: string) {
    super(409, message);
  }
}

function record(value: unknown): Body {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Body)
    : {};
}

function integer(value: unknown, message: string, minimum = 0): number {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < minimum
  ) {
    throw new DemoError(400, message);
  }
  return value;
}

function numberLabel(value: number): string {
  return String(value).padStart(6, "0");
}

function getCustomer(
  catalog: Catalog,
  customerId: unknown,
  required = false,
): Customer | null {
  const id = stringValue(customerId);
  if (!id && !required) return null;
  const customer = catalog.customers.find(
    (entry) => entry.id === id && entry.active,
  );
  if (!customer) throw new DemoError(400, "Seleccioná un cliente activo.");
  return customer;
}

function getProduct(catalog: Catalog, id: string): DemoProduct {
  return demoFind(catalog.products, id, "Producto no encontrado.");
}

function getPayment(catalog: Catalog, methodId: unknown) {
  const payment = catalog.settings.paymentMethods.find(
    (entry) => entry.id === methodId && entry.enabled,
  );
  if (!payment)
    throw new DemoError(400, "Seleccioná un medio de pago habilitado.");
  return payment;
}

function fingerprint(value: unknown): string {
  const input = JSON.stringify(value);
  // A deterministic price revision for the browser demo.
  let hash = 2166136261;
  for (let index = 0; index < input.length; index++) {
    hash = Math.imul(hash ^ input.charCodeAt(index), 16777619);
  }
  return `demo-${(hash >>> 0).toString(16)}`;
}

function previewPricing(
  catalog: Catalog,
  customer: Customer | null,
  body: Body,
): PricingPreview {
  const byProduct = new Map<string, number>();
  const input = Array.isArray(body.items) ? body.items : [];
  for (const inputItem of input) {
    const item = record(inputItem);
    if (item.itemType !== undefined && item.itemType !== "Product") {
      throw new DemoError(
        400,
        "La demo permite cotizar productos individuales.",
      );
    }
    const id = stringValue(item.itemId ?? item.productId);
    const qty = integer(
      item.qty,
      "La cantidad debe ser un entero positivo.",
      1,
    );
    byProduct.set(
      id,
      integer(
        (byProduct.get(id) ?? 0) + qty,
        "La cantidad es demasiado grande.",
      ),
    );
  }

  const lists = catalog.priceLists ?? [];
  const list = catalog.settings.wholesaleEnabled
    ? customer?.priceListId
      ? lists.find((entry) => entry.id === customer.priceListId)
      : (lists.find((entry) => entry.isGeneral) ?? generalList)
    : generalList;
  if (!list?.active)
    throw new DemoError(400, "La lista de precios no está disponible.");

  const countedUnits = integer(
    [...byProduct.values()].reduce((sum, qty) => sum + qty, 0),
    "La cantidad total es demasiado grande.",
  );
  const tiers = list.tiers
    .filter((tier) => tier.minimumQty <= countedUnits)
    .sort((a, b) => b.minimumQty - a.minimumQty);
  function priceLine(product: DemoProduct, qty: number): PricingLine {
    const tier = tiers.find((entry) =>
      entry.prices.some(
        (price) => price.itemType === "Product" && price.itemId === product.id,
      ),
    );
    const price = tier?.prices.find(
      (entry) => entry.itemType === "Product" && entry.itemId === product.id,
    );
    return {
      itemType: "Product",
      itemId: product.id,
      qty,
      basePriceAmountCents: product.priceAmountCents,
      appliedPriceAmountCents:
        price?.priceAmountCents ?? product.priceAmountCents,
      origin: price ? "List" : "Catalog",
      effectiveMinimumQty: tier?.minimumQty ?? null,
      components: [],
    };
  }

  const lines = [...byProduct]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, qty]) => {
      const product = getProduct(catalog, id);
      if (product.archived || product.saleEnabled === false)
        throw new DemoError(
          400,
          "El producto indicado está deshabilitado para vender.",
        );
      return priceLine(product, qty);
    });
  const context = {
    listId: list.id,
    listName: list.name,
    countedUnits,
    globalMinimumQty: tiers[0]?.minimumQty ?? null,
    lines,
  };
  const catalogPrices = Array.isArray(body.catalogItems)
    ? body.catalogItems.flatMap((value) => {
        const item = record(value);
        const product = catalog.products.find(
          (entry) =>
            !entry.archived &&
            entry.saleEnabled !== false &&
            entry.id === item.itemId,
        );
        return product && item.itemType === "Product"
          ? [priceLine(product, 0)]
          : [];
      })
    : [];
  return {
    ...context,
    catalogPrices,
    fingerprint: fingerprint({ customerId: customer?.id ?? null, ...context }),
  };
}

function priceCart(
  catalog: Catalog,
  customer: Customer | null,
  body: Body,
  applyRetailPricing = false,
  manualPrices = new Map<string, number>(),
) {
  const { catalogPrices: _, ...pricing } = previewPricing(
    catalog,
    customer,
    body,
  );
  void _;
  if (pricing.lines.length === 0)
    throw new DemoError(400, "Agregá al menos un producto.");
  if (applyRetailPricing) {
    pricing.lines = pricing.lines.map((line) => {
      const retailBasePriceAmountCents =
        manualPrices.get(line.itemId) ?? line.appliedPriceAmountCents;
      return {
        ...line,
        retailBasePriceAmountCents,
        basePriceAmountCents: retailPriceAmountCents(line.basePriceAmountCents),
        appliedPriceAmountCents: retailPriceAmountCents(
          retailBasePriceAmountCents,
        ),
      };
    });
    pricing.fingerprint = fingerprint({
      pricing: pricing.fingerprint,
      applyRetailPricing,
      ...(manualPrices.size > 0
        ? {
            manualPrices: [...manualPrices].sort(([a], [b]) =>
              a.localeCompare(b),
            ),
          }
        : {}),
    });
  }
  const items = pricing.lines.map((line) => ({
    productId: line.itemId,
    productName: getProduct(catalog, line.itemId).name,
    qty: line.qty,
    unitPriceAmountCents: line.appliedPriceAmountCents,
  }));
  const subtotal = items.reduce(
    (sum, item) => sum + item.qty * item.unitPriceAmountCents,
    0,
  );
  return {
    items,
    pricing,
    subtotal: integer(subtotal, "El importe total es demasiado grande."),
  };
}

function checkStock(
  catalog: Catalog,
  lines: StockLine[],
  allowNegative = false,
) {
  for (const line of lines) {
    const product = getProduct(catalog, line.productId);
    if (allowNegative && product.reservedStock === 0) continue;
    const available = Math.max(
      0,
      product.physicalStock - product.reservedStock,
    );
    if (line.qty > available)
      throw new DemoError(
        409,
        `${product.name}: hay ${available} unidades disponibles.`,
      );
  }
}

function moveStock(
  catalog: Catalog,
  lines: StockLine[],
  physical: number,
  reserved: number,
) {
  const products = lines.map((line) => ({
    product: getProduct(catalog, line.productId),
    qty: line.qty,
  }));
  for (const { product, qty } of products) {
    product.physicalStock += qty * physical;
    product.reservedStock += qty * reserved;
  }
}

function comparePrice(body: Body, pricing: PricingSnapshot, message: string) {
  if (
    body.expectedPricingFingerprint &&
    body.expectedPricingFingerprint !== pricing.fingerprint
  ) {
    throw new DemoPriceChanged(message);
  }
}

function payloadKey(body: Body): string {
  return JSON.stringify(body, (_key, value: unknown) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(
          Object.entries(value).sort(([a], [b]) => a.localeCompare(b)),
        )
      : value,
  );
}

function operationResult<T extends { id: string }>(
  entries: T[],
  operations: Record<string, Operation>,
  body: Body,
  create: () => T,
): T {
  const id = stringValue(body.operationId);
  if (!id) return create();
  const key = `operation:${id}`;
  const payload = payloadKey(body);
  const previous = operations[key];
  if (previous) {
    if (previous.payload !== payload) {
      throw new DemoError(
        409,
        "El identificador de operación ya se utilizó con otros datos.",
      );
    }
    const entry = entries.find((element) => element.id === previous.resultId);
    if (entry) return entry;
  }
  const result = create();
  operations[key] = { payload, resultId: result.id };
  return result;
}

function resolveDemoPayment(catalog: Catalog, input: Body) {
  const payment = getPayment(catalog, input.paymentMethodId);
  const cardPlanId = stringValue(input.cardPaymentPlanId);
  const card = cardPlanId
    ? catalog.settings.paymentCards?.find((item) =>
        item.plans.some((plan) => plan.id === cardPlanId),
      )
    : undefined;
  const plan = card?.plans.find((plan) => plan.id === cardPlanId);
  if (cardPlanId && (!card?.enabled || !plan?.enabled)) {
    throw new DemoError(400, "El plan de tarjeta no está disponible.");
  }
  const manual = input.cardPayment as
    | { cardName?: unknown; installmentCount?: unknown }
    | undefined;
  const cardPayment =
    card && plan
      ? {
          planId: plan.id,
          cardName: card.name,
          installmentCount: plan.installmentCount,
        }
      : manual
        ? {
            cardName: stringValue(manual.cardName),
            installmentCount: integer(
              manual.installmentCount,
              "Ingresá una cantidad válida de cuotas.",
            ),
          }
        : undefined;
  if (
    cardPayment &&
    ((plan && manual) ||
      !cardPayment.cardName ||
      cardPayment.cardName.length > 100 ||
      cardPayment.installmentCount < 1 ||
      cardPayment.installmentCount > 120 ||
      payment.cashHandling ||
      (cardPayment.installmentCount > 1 && !payment.supportsInstallments))
  ) {
    throw new DemoError(400, "Revisá los datos del pago con tarjeta.");
  }
  if (!payment.cashHandling && input.cashReceivedAmountCents !== undefined) {
    throw new DemoError(
      400,
      "Este medio de pago no admite registrar efectivo recibido.",
    );
  }
  return {
    payment,
    cardPayment,
    surchargeBasisPoints:
      plan?.surchargeBasisPoints ?? payment.surchargeBasisPoints,
    paymentCommissionBasisPoints:
      plan?.commissionBasisPoints ?? payment.commissionBasisPoints ?? 0,
  };
}

function demoCombinedTotals(
  catalog: Catalog,
  input: CombinedPaymentInput,
  net: number,
  round: boolean,
) {
  const first = integer(
    input.firstAmountCents,
    "Ingresá el importe del primer medio.",
    1,
  );
  if (
    !Array.isArray(input.methods) ||
    input.methods.length !== 2 ||
    input.methods[0].paymentMethodId === input.methods[1].paymentMethodId ||
    first >= net
  ) {
    throw new DemoError(
      400,
      "Elegí dos medios distintos y asigná un importe a cada uno.",
    );
  }
  const amounts = [first, net - first];
  const methods = input.methods.map((method) =>
    resolveDemoPayment(catalog, method),
  );
  const surcharges = methods.map((method, index) =>
    Math.round((amounts[index] * method.surchargeBasisPoints) / 10_000),
  );
  const surchargeAmountCents = surcharges[0] + surcharges[1];
  const beforeRounding = net + surchargeAmountCents;
  const totalAmountCents = round
    ? Math.round(beforeRounding / 100) * 100
    : beforeRounding;
  const roundingIndex =
    amounts[0] + surcharges[0] >= amounts[1] + surcharges[1] ? 0 : 1;
  let receivedSum = 0;
  let changeSum = 0;
  let cashShortfallAmountCents = 0;
  let hasCash = false;
  const payments: SalePaymentPart[] = methods.map((method, index) => {
    const amountCents =
      amounts[index] +
      surcharges[index] +
      (index === roundingIndex ? totalAmountCents - beforeRounding : 0);
    if (amountCents <= 0)
      throw new DemoError(
        400,
        "Cada cobro debe tener un importe mayor a cero.",
      );
    const received = method.payment.cashHandling
      ? integer(
          input.methods[index].cashReceivedAmountCents ?? amountCents,
          "Ingresá un importe válido en efectivo.",
        )
      : null;
    const change =
      received !== null && received >= amountCents
        ? received - amountCents
        : null;
    if (received !== null) {
      hasCash = true;
      receivedSum += received;
      changeSum += change ?? 0;
      cashShortfallAmountCents += Math.max(amountCents - received, 0);
    }
    return {
      paymentMethodId: method.payment.id,
      paymentMethodName: method.payment.name,
      cardPayment: method.cardPayment,
      baseAmountCents: amounts[index],
      amountCents,
      surchargeBasisPoints: method.surchargeBasisPoints,
      surchargeAmountCents: surcharges[index],
      commissionBasisPoints: method.paymentCommissionBasisPoints,
      commissionAmountCents: Math.round(
        (amountCents * method.paymentCommissionBasisPoints) / 10_000,
      ),
      cashReceivedAmountCents: received,
      changeAmountCents: change,
    };
  });
  return {
    payments,
    totalAmountCents,
    surchargeAmountCents,
    cashReceivedAmountCents: hasCash ? receivedSum : null,
    changeAmountCents: hasCash && !cashShortfallAmountCents ? changeSum : null,
    cashShortfallAmountCents,
    paymentCommissionAmountCents: payments.reduce(
      (sum, payment) => sum + payment.commissionAmountCents,
      0,
    ),
  };
}

function prepareSale(catalog: Catalog, body: Body) {
  if (body.paymentTerms !== undefined && body.paymentTerms !== "Immediate") {
    throw new DemoError(400, "La demo permite registrar ventas de contado.");
  }
  if (stringValue(body.couponCode)) {
    throw new DemoError(
      400,
      "No hay cupones de descuento disponibles en esta demo.",
    );
  }
  const customer = getCustomer(catalog, body.customerId);
  const applyRetailPricing = body.applyRetailPricing === true;
  const manualPrices = new Map<string, number>();
  for (const value of Array.isArray(body.items) ? body.items : []) {
    const item = record(value);
    if (item.manualBasePriceAmountCents === undefined) continue;
    if (!applyRetailPricing)
      throw new DemoError(
        400,
        "El precio manual solo se aplica en Nueva venta.",
      );
    const amount = integer(
      item.manualBasePriceAmountCents,
      "Ingresá un precio base válido.",
      1,
    );
    const id = stringValue(item.itemId ?? item.productId);
    const previous = manualPrices.get(id);
    if (previous !== undefined && previous !== amount)
      throw new DemoError(
        400,
        "Usá un único precio para todas las unidades del artículo.",
      );
    manualPrices.set(id, amount);
  }
  const { items, pricing, subtotal } = priceCart(
    catalog,
    customer,
    body,
    applyRetailPricing,
    manualPrices,
  );
  checkStock(catalog, items, body.allowNegativeStock === true);
  if (body.combinedPayment != null) {
    const { payments, ...totals } = demoCombinedTotals(
      catalog,
      body.combinedPayment as CombinedPaymentInput,
      subtotal,
      applyRetailPricing,
    );
    pricing.fingerprint = fingerprint({
      pricing: pricing.fingerprint,
      payments,
    });
    return {
      customer,
      items,
      payment: { id: null, name: "Combinado", cashHandling: false },
      cardPayment: undefined,
      quote: {
        pricing,
        ...zeroDiscount,
        ...totals,
        subtotalAmountCents: subtotal,
        netAmountCents: subtotal,
        surchargeBasisPoints: 0,
        paymentCommissionBasisPoints: 0,
        finance: {
          paymentTerms: "Immediate" as const,
          upfrontAmountCents: totals.totalAmountCents,
          financedAmountCents: 0,
          installments: [],
          payments,
        },
      },
    };
  }
  const {
    payment,
    cardPayment,
    surchargeBasisPoints,
    paymentCommissionBasisPoints,
  } = resolveDemoPayment(catalog, body);
  if (cardPayment?.planId || paymentCommissionBasisPoints > 0) {
    pricing.fingerprint = fingerprint({
      pricing: pricing.fingerprint,
      paymentCommissionBasisPoints,
      ...(cardPayment?.planId ? { cardPayment, surchargeBasisPoints } : {}),
    });
  }
  const surchargeAmountCents = Math.round(
    (subtotal * surchargeBasisPoints) / 10_000,
  );
  const amountBeforeRounding = subtotal + surchargeAmountCents;
  const totalAmountCents = integer(
    applyRetailPricing
      ? Math.round(amountBeforeRounding / 100) * 100
      : amountBeforeRounding,
    "El importe total es demasiado grande.",
  );
  if (
    manualPrices.size > 0 &&
    Math.max(subtotal, surchargeAmountCents, totalAmountCents) > 2_147_483_647
  )
    throw new DemoError(400, "El importe total es demasiado grande.");
  const cashAmount = body.cashReceivedAmountCents;
  const cash =
    cashAmount === undefined
      ? null
      : integer(cashAmount, "Ingresá un importe válido en efectivo.");
  return {
    customer,
    items,
    payment,
    cardPayment,
    quote: {
      pricing,
      ...zeroDiscount,
      subtotalAmountCents: subtotal,
      netAmountCents: subtotal,
      surchargeBasisPoints,
      surchargeAmountCents,
      paymentCommissionBasisPoints,
      paymentCommissionAmountCents: Math.round(
        (totalAmountCents * paymentCommissionBasisPoints) / 10_000,
      ),
      totalAmountCents,
      cashReceivedAmountCents: cash,
      changeAmountCents:
        cash === null ? null : Math.max(cash - totalAmountCents, 0),
      cashShortfallAmountCents:
        cash === null ? 0 : Math.max(totalAmountCents - cash, 0),
    },
  };
}

function saleById(state: DemoCommerce, id: string) {
  return demoFind(state.sales, id, "Venta no encontrada.");
}

function addSale(
  state: DemoCommerce,
  catalog: Catalog,
  items: DemoSaleItem[],
  values: Omit<
    ApiSale,
    "id" | "number" | "items" | "status" | "cancelReason" | "date"
  >,
) {
  const number = numberLabel(state.sales.length + 1);
  const id = `demo-sale-${number}`;
  const sale: ApiSale = {
    id,
    number,
    date: new Date().toISOString(),
    status: "Confirmada",
    cancelReason: null,
    fiscalDocuments: [],
    ...values,
    items: items.map((item, index) => ({
      ...item,
      id: `${id}-line-${index + 1}`,
      itemType: "Product",
      name: item.productName,
      barcode: getProduct(catalog, item.productId).barcode ?? "",
      lineTotalAmountCents: item.qty * item.unitPriceAmountCents,
    })),
  };
  state.sales.unshift(sale);
  return sale;
}

function createSale(state: DemoCommerce, catalog: Catalog, body: Body) {
  return operationResult(state.sales, state.saleOperations, body, () => {
    const { customer, items, payment, quote, cardPayment } = prepareSale(
      catalog,
      body,
    );
    let finance: ApiSale["finance"];
    if ("finance" in quote) {
      finance = quote.finance;
    } else if (cardPayment) {
      finance = {
        paymentTerms: "Immediate",
        upfrontAmountCents: quote.totalAmountCents,
        financedAmountCents: 0,
        installments: [],
        cardPayment,
      };
    }
    comparePrice(
      body,
      quote.pricing,
      "Los precios cambiaron. Actualizá la cotización antes de confirmar.",
    );
    const deliveryStatus = body.deliveryStatus;
    if (deliveryStatus !== "Entregado" && deliveryStatus !== "Pendiente") {
      throw new DemoError(400, "Indicá el estado de entrega.");
    }
    const cutsByProduct = new Map<string, SaleCutModel[]>();
    for (const input of Array.isArray(body.items) ? body.items : []) {
      if (!Array.isArray(input.cutModels) || input.cutModels.length === 0)
        continue;
      const productId = stringValue(input.itemId ?? input.productId);
      const cuts = cutsByProduct.get(productId) ?? [];
      for (const cut of input.cutModels) {
        const model = stringValue(cut?.model).replace(/\s+/g, " ");
        const qty = cut?.qty;
        if (
          !model ||
          model.length > 100 ||
          !Number.isSafeInteger(qty) ||
          qty < 1
        )
          throw new DemoError(400, "Indicá un modelo y una cantidad válida.");
        cuts.push({ model, qty });
      }
      cutsByProduct.set(productId, cuts);
    }
    const saleItems = items.map((item): DemoSaleItem => {
      const cuts = cutsByProduct.get(item.productId) ?? [];
      if (!getProduct(catalog, item.productId).requiresCutModel) {
        if (cuts.length)
          throw new DemoError(400, "El producto no requiere modelos de corte.");
        return item;
      }
      if (deliveryStatus !== "Entregado")
        throw new DemoError(
          400,
          "Las láminas cortadas se registran con entrega inmediata.",
        );
      if (cuts.reduce((total, cut) => total + cut.qty, 0) !== item.qty)
        throw new DemoError(400, "Indicá el modelo de celular de cada lámina.");
      return { ...item, cutModels: cuts };
    });
    if (
      (payment.cashHandling && quote.cashReceivedAmountCents === null) ||
      quote.cashShortfallAmountCents > 0
    ) {
      throw new DemoError(
        400,
        "El efectivo recibido debe cubrir el total de la venta.",
      );
    }
    moveStock(
      catalog,
      items,
      deliveryStatus === "Entregado" ? -1 : 0,
      deliveryStatus === "Pendiente" ? 1 : 0,
    );
    const sale = addSale(state, catalog, saleItems, {
      ...quote,
      ...(finance ? { finance } : {}),
      customerId: customer?.id ?? null,
      customerName: customer?.name ?? (stringValue(body.customerName) || null),
      customerPhone:
        customer?.phone ?? (stringValue(body.customerPhone) || null),
      pricingSnapshot: quote.pricing,
      payment: payment.name,
      paymentMethodId: payment.id,
      paymentTerms: "Immediate",
      deliveryStatus,
    });
    if (body.reviewInvoice !== true) applyAutomaticInvoice(state, sale);
    return sale;
  });
}

function stockLines(sale: ApiSale, restoring = false): StockLine[] {
  return sale.items.flatMap((item) =>
    item.productId && !(restoring && item.cutModels?.length)
      ? [{ productId: item.productId, qty: item.qty }]
      : [],
  );
}

function cancelSale(
  state: DemoCommerce,
  catalog: Catalog,
  sale: ApiSale,
  reason: string | null,
) {
  if (sale.status === "Anulada")
    throw new DemoError(409, "La venta ya está anulada.");
  const delivered = sale.deliveryStatus === "Entregado";
  moveStock(
    catalog,
    stockLines(sale, delivered),
    delivered ? 1 : 0,
    delivered ? 0 : -1,
  );
  sale.status = "Anulada";
  sale.cancelReason = reason;
  sale.cancelledAt = new Date().toISOString();
  const order = state.orders.find((entry) => entry.sale?.id === sale.id);
  if (order?.sale) order.sale.status = sale.status;
  return sale;
}

function quoteOrder(catalog: Catalog, body: Body) {
  const customer = getCustomer(catalog, body.customerId, true)!;
  const { items, pricing, subtotal } = priceCart(catalog, customer, body, true);
  if (
    items.some(
      ({ productId }) => getProduct(catalog, productId).requiresCutModel,
    )
  )
    throw new DemoError(
      400,
      "Cargá las láminas personalizadas desde Nueva venta.",
    );
  checkStock(catalog, items);
  return {
    customer,
    pricing,
    items,
    totalAmountCents: Math.round(subtotal / 100) * 100,
    fingerprint: pricing.fingerprint,
  };
}

function readPickupDate(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(`${value}T12:00:00Z`);
    if (Number.isFinite(date.getTime()) && date.toISOString().startsWith(value))
      return value;
  }
  throw new DemoError(400, "La fecha de retiro no es válida.");
}

function createOrder(state: DemoCommerce, catalog: Catalog, body: Body) {
  return operationResult(state.orders, state.orderOperations, body, () => {
    const { customer, pricing, items, totalAmountCents } = quoteOrder(
      catalog,
      body,
    );
    comparePrice(
      body,
      pricing,
      "Los precios cambiaron. Volvé a revisar el total del pedido.",
    );
    const deposit = integer(
      body.depositAmountCents,
      "Ingresá una seña mayor que cero.",
      1,
    );
    if (deposit > totalAmountCents)
      throw new DemoError(400, "La seña supera el total del pedido.");
    const payment = getPayment(catalog, body.paymentMethodId);
    const number = numberLabel(state.orders.length + 1);
    const shipping = body.shipping ?? customer;
    if (typeof shipping !== "object" || Array.isArray(shipping))
      throw new DemoError(400, "Los datos de envío no son válidos.");
    const { address, postalCode, province } = shipping as Body;
    const order: SalesOrder = {
      id: `demo-order-${number}`,
      number,
      status: "Reserved",
      createdAt: new Date().toISOString(),
      customerName: customer.name,
      customerPhone: customer.phone ?? "",
      pickupDate: readPickupDate(body.pickupDate ?? null),
      shipping: {
        address: stringValue(address),
        postalCode: stringValue(postalCode),
        province: stringValue(province),
      },
      totalAmountCents,
      depositAmountCents: deposit,
      depositPaymentMethod: payment.name,
      balanceAmountCents: totalAmountCents - deposit,
      balancePaymentMethod: null,
      refundAmountCents: 0,
      refundPaymentMethod: null,
      notes: stringValue(body.notes),
      cancelReason: null,
      items,
      sale: null,
    };
    moveStock(catalog, items, 0, 1);
    state.orderDetails[order.id] = {
      customerId: customer.id,
      paymentMethodId: payment.id,
      pricing,
    };
    state.orders.unshift(order);
    return order;
  });
}

function completeOrder(
  state: DemoCommerce,
  catalog: Catalog,
  order: SalesOrder,
  body: Body,
) {
  if (order.status === "Completed") return order;
  if (order.status !== "Reserved")
    throw new DemoError(409, "El pedido no está reservado.");
  const balancePayment =
    order.balanceAmountCents > 0
      ? getPayment(catalog, body.paymentMethodId)
      : null;
  const details = state.orderDetails[order.id];
  const depositPayment = order.depositPaymentMethod;
  const total = order.totalAmountCents;
  const subtotal = order.items.reduce(
    (sum, item) => sum + item.qty * item.unitPriceAmountCents,
    0,
  );
  moveStock(catalog, order.items, -1, -1);
  const sale = addSale(state, catalog, order.items, {
    ...zeroDiscount,
    ...noSurcharge,
    ...noCash,
    customerId: details.customerId,
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    payment:
      balancePayment && balancePayment.name !== depositPayment
        ? `Seña: ${depositPayment} · Saldo: ${balancePayment.name}`
        : depositPayment,
    paymentMethodId: balancePayment?.id ?? details.paymentMethodId,
    paymentTerms: "Immediate",
    deliveryStatus: "Entregado",
    totalAmountCents: total,
    subtotalAmountCents: subtotal,
    netAmountCents: subtotal,
    pricingSnapshot: details.pricing,
  });
  order.status = "Completed";
  order.balancePaymentMethod = balancePayment?.name ?? null;
  order.balanceAmountCents = 0;
  order.sale = { id: sale.id, number: sale.number, status: sale.status };
  applyAutomaticInvoice(state, sale);
  return { ...order, automaticBilling: sale.automaticBilling?.status };
}

function orderById(state: DemoCommerce, id: string) {
  return demoFind(state.orders, id, "Pedido no encontrado.");
}

function cancelOrder(catalog: Catalog, order: SalesOrder, body: Body) {
  const reason = stringValue(body.reason);
  if (!reason) throw new DemoError(400, "Indicá el motivo de anulación.");
  if (order.status === "Cancelled") return order;
  if (order.status !== "Reserved")
    throw new DemoError(409, "El pedido no está reservado.");
  moveStock(catalog, order.items, 0, -1);
  order.status = "Cancelled";
  order.cancelReason = reason;
  order.balanceAmountCents = 0;
  return order;
}

function refundOrder(
  state: DemoCommerce,
  catalog: Catalog,
  order: SalesOrder,
  body: Body,
) {
  if (order.status !== "Cancelled") {
    throw new DemoError(
      409,
      "La devolución de la seña corresponde a un pedido anulado.",
    );
  }
  if (order.refundAmountCents !== 0) return order;
  const payment = getPayment(catalog, body.paymentMethodId);
  order.refundAmountCents = order.depositAmountCents;
  order.refundPaymentMethod = payment.name;
  state.orderDetails[order.id].refundedAt = new Date().toISOString();
  return order;
}

function saleDocuments(state: DemoCommerce, saleId: string): FiscalDocument[] {
  return Object.values(state.fiscalDocuments)
    .filter((entry) => entry.saleId === saleId)
    .map((entry) => entry.document);
}

function addFiscalDocument(
  state: DemoCommerce,
  sale: ApiSale,
  type: FiscalDocument["type"],
  recipient: FiscalRecipient,
  issueDate: string,
): FiscalDocument {
  const number = numberLabel(Object.keys(state.fiscalDocuments).length + 1);
  const id = `demo-fiscal-${number}`;
  const expiration = new Date(`${issueDate}T12:00:00Z`);
  expiration.setUTCDate(expiration.getUTCDate() + 10);
  const document: FiscalDocument = {
    id,
    type,
    status: "authorized",
    environment: "homologation",
    number: `DEMO-${number}`,
    cae: `DEMO-${number}`,
    caeExpiresAt: formatDateInputAR(expiration),
    message: "Emisión simulada. Comprobante sin validez fiscal.",
    snapshot: { recipient: { ...recipient } },
  };
  state.fiscalDocuments[id] = { saleId: sale.id, document, issueDate };
  sale.fiscalDocuments = saleDocuments(state, sale.id);
  return document;
}

function applyAutomaticInvoice(state: DemoCommerce, sale: ApiSale) {
  const settings = state.billingSettings;
  if (!settings.enabled || !settings.automatic) return;
  if (
    sale.customerId ||
    sale.customerName ||
    sale.customerPhone ||
    sale.totalAmountCents >= settings.recipientIdentificationLimitCents ||
    sale.totalAmountCents <= 0
  ) {
    sale.automaticBilling = {
      environment: settings.environment,
      status: "skipped",
      message: "La venta quedó pendiente de revisión fiscal en Ventas.",
    };
    return;
  }
  const document = addFiscalDocument(
    state,
    sale,
    11,
    unidentifiedConsumer,
    formatDateInputAR(),
  );
  sale.automaticBilling = {
    environment: settings.environment,
    status: "authorized",
    number: document.number,
    message: document.message,
  };
}

function billingStatus(state: DemoCommerce, sale: ApiSale): SaleBillingStatus {
  return {
    environment: state.billingSettings.environment,
    enabled: state.billingSettings.enabled,
    issuer: { ...fiscalIssuer },
    date: formatDateInputAR(),
    customerName: sale.customerName ?? null,
    saleStatus: sale.status,
    totalAmountCents: sale.totalAmountCents,
    requiresRecipientId:
      sale.totalAmountCents >=
      state.billingSettings.recipientIdentificationLimitCents,
    subtotalAmountCents: sale.subtotalAmountCents ?? sale.totalAmountCents,
    discountAmountCents: sale.discountAmountCents ?? 0,
    surchargeAmountCents: sale.surchargeAmountCents ?? 0,
    lines: sale.items.map(({ productName, qty, lineTotalAmountCents }) => ({
      productName,
      qty,
      lineTotalAmountCents,
    })),
    documents: saleDocuments(state, sale.id),
  };
}

function issueFiscalDocument(
  state: DemoCommerce,
  catalog: Catalog,
  sale: ApiSale,
  body: Body,
  type: FiscalDocument["type"],
) {
  if (!state.billingSettings.enabled || body.environment !== "homologation") {
    throw new DemoError(
      409,
      "La simulación fiscal requiere habilitar el ambiente de demostración.",
    );
  }
  const documents = saleDocuments(state, sale.id);
  const previous = documents.find((document) => document.type === type);
  if (previous) return previous;
  if (sale.status !== "Confirmada")
    throw new DemoError(409, "La venta no está confirmada.");
  const date = stringValue(body.issueDate);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(Date.parse(date)) ||
    new Date(date).toISOString().slice(0, 10) !== date
  ) {
    throw new DemoError(400, "Ingresá una fecha de emisión válida.");
  }
  if (type === 13) {
    const invoice = documents.find((document) => document.type === 11);
    const reason = stringValue(body.reason);
    if (!invoice || !reason)
      throw new DemoError(
        400,
        "Seleccioná una factura e indicá el motivo de anulación.",
      );
    cancelSale(state, catalog, sale, reason);
    return addFiscalDocument(
      state,
      sale,
      type,
      invoice.snapshot.recipient,
      date,
    );
  }
  const recipient = record(body.recipient);
  const identified = recipient.documentType !== 99;
  if (!identified && billingStatus(state, sale).requiresRecipientId) {
    throw new DemoError(
      400,
      "Seleccioná un receptor de ejemplo identificado para emitir.",
    );
  }
  let sampleRecipient = identified
    ? fiscalRecipient
    : {
        ...unidentifiedConsumer,
        name: stringValue(recipient.name) || "Consumidor final",
        address: stringValue(recipient.address) || undefined,
      };
  if (
    identified &&
    recipient.vatCondition === 5 &&
    typeof recipient.documentType === "number"
  ) {
    sampleRecipient = {
      ...fiscalRecipient,
      vatCondition: 5,
      documentType: recipient.documentType,
      documentNumber:
        recipient.documentType === 96
          ? "12345678"
          : fiscalRecipient.documentNumber,
      address: stringValue(recipient.address).trim()
        ? fiscalRecipient.address
        : undefined,
    };
  }
  return addFiscalDocument(state, sale, type, sampleRecipient, date);
}

function billingRequest(
  state: DemoCommerce,
  catalog: Catalog,
  req: DemoRequest,
) {
  const { method, path, body } = req;
  const fiscal = state.billingSettings;
  if (path === "/billing/settings" && method === "GET")
    return { ...fiscal, issueDate: formatDateInputAR() };
  if (path === "/billing/settings" && method === "PATCH") {
    const issuer = record(body.issuer);
    if (
      "certificate" in body ||
      "privateKey" in body ||
      body.environment === "production" ||
      Object.entries(issuer).some(
        ([key, value]) => fiscalIssuer[key as keyof FiscalIssuer] !== value,
      )
    ) {
      throw new DemoError(
        403,
        "La demo solo admite el emisor ficticio y no recibe certificados, claves ni credenciales.",
      );
    }
    if (typeof body.enabled === "boolean") {
      fiscal.enabled = body.enabled;
      if (!fiscal.enabled) fiscal.automatic = false;
      if (fiscal.profiles.homologation)
        fiscal.profiles.homologation.enabled = body.enabled;
    }
    return { ...fiscal, issueDate: formatDateInputAR() };
  }
  if (path === "/billing/automatic" && method === "PATCH") {
    if (body.environment !== "homologation" || !fiscal.enabled) {
      throw new DemoError(409, "Habilitá la facturación simulada primero.");
    }
    fiscal.automatic = body.automatic === true;
    return { ...fiscal, issueDate: formatDateInputAR() };
  }
  if (path === "/billing/test-connection" && method === "POST") {
    return { ok: true, pointOfSale: fiscalIssuer.pointOfSale, simulated: true };
  }
  if (path === "/billing/recipient-conditions" && method === "GET") {
    return [
      { id: 5, name: "Consumidor final" },
      { id: 6, name: "Responsable monotributo" },
    ];
  }
  if (path === "/billing/recipient-lookup" && method === "POST") {
    if (body.environment !== "homologation")
      throw new DemoError(403, "Solo se ofrecen datos fiscales ficticios.");
    return {
      cuit: fiscalRecipient.documentNumber,
      name: fiscalRecipient.name,
      address: fiscalRecipient.address,
      vatCondition: fiscalRecipient.vatCondition,
    };
  }

  const salePath =
    /^\/billing\/sales\/([^/]+)(?:\/(invoice|credit-note))?$/.exec(path);
  if (salePath) {
    const sale = saleById(state, decodeURIComponent(salePath[1]));
    if (method === "GET" && !salePath[2]) return billingStatus(state, sale);
    if (method === "POST" && salePath[2]) {
      return issueFiscalDocument(
        state,
        catalog,
        sale,
        body,
        salePath[2] === "invoice" ? 11 : 13,
      );
    }
  }
  const documentPath =
    /^\/billing\/documents\/([^/]+)\/(reconcile|print)$/.exec(path);
  if (documentPath) {
    const documentId = decodeURIComponent(documentPath[1]);
    if (!Object.hasOwn(state.fiscalDocuments, documentId))
      throw new DemoError(404, "Comprobante de demostración no encontrado.");
    const entry = state.fiscalDocuments[documentId];
    if (method === "POST" && documentPath[2] === "reconcile")
      return entry.document;
    if (method === "GET" && documentPath[2] === "print") {
      return {
        ...entry,
        issuer: { ...fiscalIssuer },
        sale: saleById(state, entry.saleId),
      };
    }
  }
  return UNHANDLED;
}

function saleReceipt(state: DemoCommerce, catalog: Catalog, sale: ApiSale) {
  const order = state.orders.find((entry) => entry.sale?.id === sale.id);
  return {
    business: catalog.settings.business ?? fiscalIssuer,
    receipt: catalog.settings.receipt ?? {
      header: "Comprobante de demostración",
      footer: "Comprobante sin validez fiscal",
    },
    sale,
    shipping: order?.shipping ?? null,
    items: sale.items,
    totals: {
      subtotalAmountCents: sale.subtotalAmountCents,
      discountAmountCents: sale.discountAmountCents,
      netAmountCents: sale.netAmountCents,
      surchargeAmountCents: sale.surchargeAmountCents,
      totalAmountCents: sale.totalAmountCents,
      cashReceivedAmountCents: sale.cashReceivedAmountCents,
      changeAmountCents: sale.changeAmountCents,
    },
    wholesaleEnabled: catalog.settings.wholesaleEnabled === true,
    legend: "Comprobante de demostración sin validez fiscal.",
  };
}

export function demoCommerceRequest(
  state: DemoCommerce,
  catalog: Catalog,
  req: DemoRequest,
): unknown {
  const { method, path, query, body } = req;
  if (path.startsWith("/billing/")) return billingRequest(state, catalog, req);
  if (path === "/price-lists/preview" && method === "POST") {
    return previewPricing(catalog, getCustomer(catalog, body.customerId), body);
  }
  if (path === "/sales/quote" && method === "POST")
    return prepareSale(catalog, body).quote;
  if (path === "/sales/cuts" && method === "GET") {
    const from = query.get("from");
    const to = query.get("to");
    const start = from === null ? -Infinity : Date.parse(from);
    const end = to === null ? Infinity : Date.parse(to);
    if (
      (from === null) !== (to === null) ||
      Number.isNaN(start) ||
      Number.isNaN(end) ||
      start >= end
    )
      throw new DemoError(400, "El intervalo de fechas no es válido.");
    const counts = new Map<string, SaleCutCount>();
    for (const sale of state.sales) {
      const date = Date.parse(sale.date);
      if (sale.deliveryStatus !== "Entregado" || date < start || date >= end)
        continue;
      for (const item of sale.items) {
        const productName =
          catalog.products.find(({ id }) => id === item.productId)?.name ??
          item.productName;
        for (const { model, qty } of item.cutModels ?? []) {
          const key = JSON.stringify([
            item.productId ?? productName,
            model.toLocaleLowerCase("es-AR"),
          ]);
          const count = counts.get(key) ?? {
            productId: item.productId,
            productName,
            model,
            sold: 0,
            discarded: 0,
            revenueAmountCents: 0,
          };
          if (sale.status === "Anulada") {
            count.discarded += qty;
          } else {
            count.sold += qty;
            count.revenueAmountCents += qty * item.unitPriceAmountCents;
          }
          counts.set(key, count);
        }
      }
    }
    return [...counts.values()].sort(
      (a, b) =>
        a.productName.localeCompare(b.productName, "es-AR") ||
        a.model.localeCompare(b.model, "es-AR", { numeric: true }),
    );
  }
  if (path === "/sales") {
    if (method === "GET") {
      const categoryId = query.get("categoryId");
      const subcategoryId = query.get("subcategoryId");
      let sales = state.sales;
      if (categoryId || subcategoryId) {
        const matchingProductIds = new Set(
          catalog.products
            .filter(
              (product) =>
                (!categoryId || product.category.id === categoryId) &&
                (!subcategoryId || product.subcategory?.id === subcategoryId),
            )
            .map((product) => product.id),
        );
        sales = sales.filter((sale) =>
          sale.items.some(
            (item) =>
              (item.productId && matchingProductIds.has(item.productId)) ||
              item.components?.some(({ productId }) =>
                matchingProductIds.has(productId),
              ),
          ),
        );
      }
      const skip = Math.max(0, Number(query.get("skip")) || 0);
      const take = query.has("take")
        ? Math.max(0, Number(query.get("take")) || 0)
        : sales.length;
      return sales.slice(skip, skip + take);
    }
    if (method === "POST") return createSale(state, catalog, body);
  }
  const salePath = /^\/sales\/([^/]+)(?:\/(receipt|deliver|cancel))?$/.exec(
    path,
  );
  if (salePath) {
    const sale = saleById(state, decodeURIComponent(salePath[1]));
    const action = salePath[2];
    if (method === "GET" && !action) return sale;
    if (method === "GET" && action === "receipt")
      return saleReceipt(state, catalog, sale);
    if (method === "PATCH" && action === "deliver") {
      if (sale.status !== "Confirmada" || sale.deliveryStatus !== "Pendiente") {
        throw new DemoError(409, "La venta no está pendiente de entrega.");
      }
      moveStock(catalog, stockLines(sale), -1, -1);
      sale.deliveryStatus = "Entregado";
      return sale;
    }
    if (method === "POST" && action === "cancel") {
      if (
        saleDocuments(state, sale.id).some((document) => document.type === 11)
      ) {
        throw new DemoError(
          409,
          "Anulá la venta desde Facturación mediante una nota de crédito C.",
        );
      }
      return cancelSale(state, catalog, sale, stringValue(body.reason) || null);
    }
  }

  if (path === "/sales-orders/quote" && method === "POST") {
    const {
      items,
      totalAmountCents,
      fingerprint: reviewedPrice,
    } = quoteOrder(catalog, body);
    return { items, totalAmountCents, fingerprint: reviewedPrice };
  }
  if (path === "/sales-orders") {
    if (method === "POST") return createOrder(state, catalog, body);
    if (method === "GET") {
      const status = query.get("status");
      const search = stringValue(query.get("search"))
        .toLowerCase()
        .replace(/^ped-/, "");
      const today = formatDateInputAR();
      const matchesStatus = (order: SalesOrder) => {
        if (status === "Overdue") return isOrderOverdue(order, today);
        if (status === "PendingBalance")
          return order.status === "Reserved" && order.balanceAmountCents > 0;
        return !status || order.status === status;
      };
      const orders = state.orders.filter(
        (order) =>
          matchesStatus(order) &&
          (!search ||
            [order.number, order.customerName, order.customerPhone].some(
              (entry) => entry.toLowerCase().includes(search),
            )),
      );
      const offset = Math.max(0, Number(query.get("page")) || 0) * pageSize;
      return {
        items: orders.slice(offset, offset + pageSize),
        ...(status === "PendingBalance" ? { total: orders.length } : {}),
        hasMore: orders.length > offset + pageSize,
      };
    }
  }
  const orderPath =
    /^\/sales-orders\/([^/]+)\/(receipt|complete|cancel|refund|pickup-date)$/.exec(
      path,
    );
  if (orderPath) {
    const order = orderById(state, decodeURIComponent(orderPath[1]));
    const action = orderPath[2];
    if (method === "PATCH" && action === "pickup-date") {
      if (order.status !== "Reserved")
        throw new DemoError(409, "El pedido ya no está reservado.");
      order.pickupDate = readPickupDate(body.pickupDate);
      return order;
    }
    if (method === "GET" && action === "receipt") {
      return { order, business: catalog.settings.business ?? fiscalIssuer };
    }
    if (method === "POST") {
      if (action === "complete")
        return completeOrder(state, catalog, order, body);
      if (action === "cancel") return cancelOrder(catalog, order, body);
      if (action === "refund") return refundOrder(state, catalog, order, body);
    }
  }
  return UNHANDLED;
}

export function createDemoCommerce(catalog: Catalog): DemoCommerce {
  const state: DemoCommerce = {
    sales: [],
    orders: [],
    billingSettings: {
      environment: "homologation",
      enabled: true,
      automatic: false,
      issueDate: formatDateInputAR(),
      recipientIdentificationLimitCents: 25_000_000,
      profiles: {
        homologation: {
          enabled: true,
          issuer: { ...fiscalIssuer },
          hasCredentials: false,
        },
        production: null,
      },
    },
    fiscalDocuments: {},
    orderDetails: {},
    saleOperations: {},
    orderOperations: {},
  };
  const products = catalog.products.filter(
    (product) =>
      !product.archived &&
      product.priceAmountCents > 0 &&
      product.physicalStock - product.reservedStock >= 4,
  );
  const customers = catalog.customers.filter((customer) => customer.active);
  const payment = catalog.settings.paymentMethods.find(
    (entry) => entry.enabled && !entry.cashHandling,
  );
  if (!payment || products.length === 0) return state;

  for (const [index, product] of products.slice(0, 3).entries()) {
    createSale(state, catalog, {
      items: [{ productId: product.id, qty: index === 1 ? 2 : 1 }],
      customerId: customers[index % customers.length]?.id,
      paymentMethodId: payment.id,
      deliveryStatus: index === 1 ? "Pendiente" : "Entregado",
    });
  }
  const customer = customers[0];
  if (customer) {
    const product = products[1] ?? products[0];
    const body = {
      customerId: customer.id,
      items: [{ productId: product.id, qty: 2 }],
    };
    const { totalAmountCents } = quoteOrder(catalog, body);
    if (totalAmountCents > 0) {
      createOrder(state, catalog, {
        ...body,
        depositAmountCents: Math.max(1, Math.floor(totalAmountCents / 3)),
        paymentMethodId: payment.id,
        notes: "Pedido ficticio listo para completar.",
      });
    }
  }
  return state;
}
