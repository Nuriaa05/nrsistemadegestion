import type { Customer } from "@/lib/collections";
import type {
  CategorySetting,
  LocalSettings,
  PurchaseStatus,
} from "@/lib/contracts";
import { customerDetailFields } from "@/lib/customer-details";
import { formatDateInputAR } from "@/lib/formatters";
import type { PriceList } from "@/lib/price-lists";
import type { ApiSale } from "@/lib/repositories/sales-repository";
import {
  supplierDetailFields,
  type SupplierDetails,
} from "@/lib/supplier-details";
import {
  DemoError,
  demoFind,
  demoInteger,
  demoPage,
  demoText,
  UNHANDLED,
  type DemoProduct,
  type DemoRequest,
} from "./demo-contracts";

type DemoSupplier = SupplierDetails & {
  id: string;
  name: string;
  phone: string;
  email: string;
  notes: string | null;
  active: boolean;
  lastPurchase: string | null;
};
type PurchaseItem = {
  id: string;
  productId: string;
  productName: string;
  name: string;
  qty: number;
  unitCostAmountCents: number;
  lineTotalAmountCents: number;
};
type DemoPurchase = {
  id: string;
  supplierId: string;
  supplier: DemoSupplier;
  date: string;
  documentNumber?: string | null;
  status: PurchaseStatus;
  items: PurchaseItem[];
  totalAmountCents: number;
  cancelReason: string | null;
  cancelledAt: string | null;
};
type DemoMovement = {
  id: string;
  date: string;
  productId: string;
  productName: string;
  type: "Ajuste" | "Compra" | "Venta" | "Reverso";
  qty: number;
  sourceType: string;
  sourceId: string;
  note: string | null;
  canReverse: boolean;
  reversalOf: string | null;
};

const generalPriceList: PriceList = {
  id: "general",
  name: "General",
  isGeneral: true,
  active: true,
  tiers: [],
};

export function createDemoCatalog() {
  const now = new Date().toISOString();
  const categories: CategorySetting[] = [
    {
      id: "accesorios",
      name: "Accesorios",
      subcategories: [
        { id: "fundas", name: "Fundas" },
        { id: "cables", name: "Cables" },
        { id: "protectores", name: "Protectores de pantalla" },
      ],
    },
    {
      id: "audio",
      name: "Audio",
      subcategories: [{ id: "auriculares", name: "Auriculares" }],
    },
    {
      id: "energia",
      name: "Energía",
      subcategories: [{ id: "cargadores", name: "Cargadores" }],
    },
  ];
  const suppliers: DemoSupplier[] = [
    {
      id: "proveedor-1",
      name: "Tecno Distribución Demo",
      phone: "1100000101",
      email: "ventas@example.test",
      active: true,
      notes: "Proveedor ficticio",
      lastPurchase: now,
    },
    {
      id: "proveedor-2",
      name: "Audio Mayorista Demo",
      phone: "1100000102",
      email: "audio@example.test",
      active: true,
      notes: null,
      lastPurchase: null,
    },
  ];
  const products: DemoProduct[] = (
    [
      [
        "funda",
        "Funda transparente iPhone 15",
        550000,
        890000,
        24,
        "accesorios",
        "fundas",
        0,
      ],
      [
        "usb",
        "Cable USB-C reforzado 1 m",
        440000,
        720000,
        32,
        "accesorios",
        "cables",
        0,
      ],
      [
        "hidrogel",
        "Protector de hidrogel universal",
        260000,
        490000,
        16,
        "accesorios",
        "protectores",
        0,
      ],
      [
        "buds",
        "Auriculares Bluetooth Move",
        1670000,
        2490000,
        8,
        "audio",
        "auriculares",
        1,
      ],
      [
        "auricular",
        "Auriculares USB-C con micrófono",
        610000,
        990000,
        4,
        "audio",
        "auriculares",
        1,
      ],
      [
        "carga",
        "Cargador USB-C rápido 20 W",
        980000,
        1490000,
        14,
        "energia",
        "cargadores",
        0,
      ],
      [
        "carga-doble",
        "Cargador doble USB 30 W",
        1250000,
        1890000,
        0,
        "energia",
        "cargadores",
        0,
      ],
    ] as const
  ).map(
    (
      [
        id,
        name,
        costAmountCents,
        priceAmountCents,
        physicalStock,
        categoryId,
        subcategoryId,
        supplier,
      ],
      index,
    ) => {
      const category = demoFind(
        categories,
        categoryId,
        "Rubro de muestra inválido.",
      );
      return {
        id,
        name,
        barcode: `20000000000${10 + index}`,
        costAmountCents,
        priceAmountCents,
        physicalStock,
        marginPct: Math.round((priceAmountCents / costAmountCents - 1) * 100),
        minStock: 5,
        archived: false,
        reservedStock: 0,
        category,
        subcategory: category.subcategories?.find(
          (entry) => entry.id === subcategoryId,
        ),
        supplier: suppliers[supplier],
      };
    },
  );
  const customers: Customer[] = [
    "Camila Demo",
    "Martín Demo",
    "Rocío Demo",
  ].map((name, index) => ({
    id: `cliente-${index + 1}`,
    name,
    phone: `110000000${index + 1}`,
    notes: "Cliente ficticio",
    active: true,
    createdAt: now,
    updatedAt: now,
    priceListId: null,
  }));
  const settings: LocalSettings & { defaultMarginPct: number } = {
    business: {
      name: "NR Sistema de Gestión · Demo",
      address: "Local de demostración",
      phone: "1100000000",
      cuit: "",
    },
    receipt: {
      header: "DEMOSTRACIÓN · SIN VALIDEZ FISCAL",
      footer: "Comprobante con datos ficticios",
    },
    defaultMargin: 45,
    defaultMarginPct: 45,
    comboTicketMode: "ComboLine",
    categories,
    paymentMethods: [
      {
        id: "cash",
        name: "Efectivo",
        enabled: true,
        surchargeBasisPoints: 0,
        cashHandling: true,
      },
      {
        id: "transfer",
        name: "Transferencia",
        enabled: true,
        surchargeBasisPoints: 0,
        cashHandling: false,
      },
      {
        id: "card",
        name: "Tarjeta",
        enabled: true,
        surchargeBasisPoints: 0,
        cashHandling: false,
      },
      {
        id: "card-installments",
        name: "Tarjeta crédito cuotas",
        enabled: true,
        surchargeBasisPoints: 0,
        cashHandling: false,
        supportsInstallments: true,
      },
    ],
  };
  const purchases: DemoPurchase[] = [
    {
      id: "compra-demo-1",
      supplierId: suppliers[0].id,
      supplier: suppliers[0],
      date: formatDateInputAR(now),
      status: "Registrada",
      items: [
        {
          id: "linea-demo-1",
          productId: products[0].id,
          name: products[0].name,
          productName: products[0].name,
          qty: 10,
          unitCostAmountCents: products[0].costAmountCents,
          lineTotalAmountCents: 10 * products[0].costAmountCents,
        },
      ],
      totalAmountCents: 10 * products[0].costAmountCents,
      cancelReason: null,
      cancelledAt: null,
    },
  ];
  const priceLists: PriceList[] = [
    structuredClone(generalPriceList),
    {
      id: "mayorista-demo",
      name: "Mayorista Demo",
      active: true,
      isGeneral: false,
      tiers: [
        {
          minimumQty: 5,
          prices: products.map((product) => ({
            itemId: product.id,
            itemType: "Product",
            priceAmountCents: Math.round(product.priceAmountCents * 0.9),
          })),
        },
      ],
    },
  ];
  return {
    products,
    customers,
    settings,
    suppliers,
    purchases,
    priceLists,
    stockMovements: [] as DemoMovement[],
  };
}

export type DemoCatalog = ReturnType<typeof createDemoCatalog>;

function matches(text: string, filter: string | null) {
  return (
    !filter ||
    text.toLocaleLowerCase("es").includes(filter.toLocaleLowerCase("es"))
  );
}

export function demoStockRows(catalog: DemoCatalog, sales: ApiSale[]) {
  const now = Date.now();
  const since = now - 30 * 24 * 60 * 60 * 1000;
  const packByModel = new Map(
    catalog.products.map(({ id, filmPackId }) => [id, filmPackId]),
  );
  const recentlySold = new Set<string>();
  for (const sale of sales) {
    const date = Date.parse(sale.date);
    if (sale.status !== "Confirmada" || !(date >= since && date <= now))
      continue;
    for (const item of sale.items) {
      if (item.productId) {
        recentlySold.add(packByModel.get(item.productId) ?? item.productId);
      }
      for (const component of item.components ?? []) {
        recentlySold.add(component.productId);
      }
    }
  }
  return catalog.products
    .filter((product) => !product.filmPackId)
    .map((product) => {
      const availableStock = product.physicalStock - product.reservedStock;
      return {
        ...product,
        productId: product.id,
        productName: product.name,
        availableStock,
        hasStockAlert:
          !product.archived &&
          (availableStock <= 0
            ? recentlySold.has(product.id)
            : product.minStock > 0 && availableStock <= product.minStock),
      };
    });
}

export function recordDemoStockMove(
  catalog: DemoCatalog,
  product: DemoProduct,
  qty: number,
  type: DemoMovement["type"],
  sourceId = "",
  note: string | null = null,
  reversalOf: string | null = null,
) {
  const id = crypto.randomUUID();
  const movement: DemoMovement = {
    id,
    productId: product.id,
    productName: product.name,
    date: new Date().toISOString(),
    type,
    qty,
    sourceType: type,
    sourceId: sourceId || id,
    note,
    canReverse: type === "Ajuste",
    reversalOf,
  };
  catalog.stockMovements.unshift(movement);
  return movement;
}

function saveProduct(
  catalog: DemoCatalog,
  body: DemoRequest["body"],
  current?: DemoProduct,
) {
  const category = demoFind(
    catalog.settings.categories,
    demoText(body.categoryId) || current?.category.id || "",
    "Elegí un rubro válido.",
  );
  const subcategory =
    body.subcategoryId === undefined && current?.category.id === category.id
      ? current.subcategory
      : category.subcategories?.find(
          (entry) => entry.id === body.subcategoryId,
        );
  const product: DemoProduct = {
    id: current?.id ?? crypto.randomUUID(),
    name: demoText(body.name) || current?.name || "",
    description:
      body.description === undefined
        ? current?.description
        : demoText(body.description) || null,
    saleEnabled:
      typeof body.saleEnabled === "boolean"
        ? body.saleEnabled
        : current?.saleEnabled,
    duxProductType: current?.duxProductType,
    duxStockable: current?.duxStockable,
    duxAllowsNegativeStock: current?.duxAllowsNegativeStock,
    barcode:
      body.barcode === undefined
        ? (current?.barcode ?? null)
        : demoText(body.barcode) || null,
    category,
    subcategory: subcategory ?? null,
    supplier:
      body.supplierId === undefined
        ? (current?.supplier ?? null)
        : (catalog.suppliers.find(
            (supplier) => supplier.id === body.supplierId,
          ) ?? null),
    costAmountCents: demoInteger(
      body.costAmountCents,
      current?.costAmountCents,
    ),
    priceAmountCents: demoInteger(
      body.priceAmountCents,
      current?.priceAmountCents,
    ),
    marginPct: demoInteger(body.marginPct, current?.marginPct),
    physicalStock: current?.physicalStock ?? demoInteger(body.physicalStock),
    minStock: demoInteger(body.minStock, current?.minStock),
    idealStock:
      body.idealStock === undefined
        ? (current?.idealStock ?? null)
        : body.idealStock === null
          ? null
          : demoInteger(body.idealStock),
    requiresCutModel:
      typeof body.requiresCutModel === "boolean"
        ? body.requiresCutModel
        : (current?.requiresCutModel ?? false),
    compatiblePhoneModel:
      body.compatiblePhoneModel === undefined
        ? (current?.compatiblePhoneModel ?? null)
        : demoText(body.compatiblePhoneModel).replace(/\s+/g, " ") || null,
    archived: current?.archived ?? false,
    reservedStock: current?.reservedStock ?? 0,
  };
  if (!product.name)
    throw new DemoError(400, "Ingresá el nombre del producto.");
  if (!current && !product.barcode)
    throw new DemoError(400, "Ingresá un código para el producto.");
  if (
    product.barcode &&
    catalog.products.some(
      (entry) => entry.id !== product.id && entry.barcode === product.barcode,
    )
  ) {
    throw new DemoError(409, "El código ya está en uso.");
  }
  if (current) Object.assign(current, product);
  else {
    catalog.products.push(product);
    if (product.physicalStock)
      recordDemoStockMove(
        catalog,
        product,
        product.physicalStock,
        "Ajuste",
        "",
        "Stock inicial",
      );
  }
  return product;
}

function stockSummary(catalog: DemoCatalog, query: URLSearchParams) {
  const products = catalog.products.filter(
    (product) =>
      !product.archived &&
      matches(`${product.name} ${product.barcode ?? ""}`, query.get("q")),
  );
  const sums = products.reduce(
    (totals, product) => {
      const qty = product.physicalStock;
      return {
        physicalStock: totals.physicalStock + qty,
        reservedStock: totals.reservedStock + product.reservedStock,
        totalValueCents: totals.totalValueCents + qty * product.costAmountCents,
        retailValueCents:
          totals.retailValueCents + qty * product.priceAmountCents,
      };
    },
    {
      physicalStock: 0,
      reservedStock: 0,
      totalValueCents: 0,
      retailValueCents: 0,
    },
  );
  const wholesale = catalog.settings.wholesaleEnabled
    ? catalog.priceLists.find((list) => list.active && !list.isGeneral)
    : undefined;
  const tier = wholesale?.tiers[0];
  return {
    ...sums,
    availableStock: sums.physicalStock - sums.reservedStock,
    paidQty: 0,
    creditQty: 0,
    unclassifiedQty: sums.physicalStock,
    paidValueCents: 0,
    creditValueCents: 0,
    unclassifiedValueCents: sums.totalValueCents,
    supplierDebtCents: 0,
    netRetailValueCents: sums.retailValueCents,
    wholesaleEnabled: catalog.settings.wholesaleEnabled === true,
    wholesaleValueCents: tier
      ? products.reduce(
          (sum, product) =>
            sum +
            product.physicalStock *
              (tier.prices.find((price) => price.itemId === product.id)
                ?.priceAmountCents ?? product.priceAmountCents),
          0,
        )
      : null,
    wholesaleReference:
      tier && wholesale
        ? {
            listName: wholesale.name,
            quantity: tier.minimumQty,
            fallbackProductCount: 0,
          }
        : null,
  };
}

function setPurchaseStock(
  catalog: DemoCatalog,
  purchase: DemoPurchase,
  direction: 1 | -1,
) {
  const products = purchase.items.map((item) => ({
    item,
    product: demoFind(
      catalog.products,
      item.productId,
      "Producto no encontrado.",
    ),
  }));
  if (
    direction === -1 &&
    products.some(
      ({ item, product }) =>
        product.physicalStock - item.qty < product.reservedStock,
    )
  ) {
    throw new DemoError(
      409,
      "Las unidades de esta compra ya fueron vendidas o reservadas.",
    );
  }
  for (const { item, product } of products) {
    product.physicalStock += direction * item.qty;
    recordDemoStockMove(
      catalog,
      product,
      direction * item.qty,
      "Compra",
      purchase.id,
    );
  }
}

function catalogStorageRequest(
  catalog: DemoCatalog,
  { method, path, query, body }: DemoRequest,
  sales: ApiSale[],
) {
  const [, resource, rawId, action, nestedId] = path.split("/");
  const id = decodeURIComponent(rawId ?? "");
  if (resource === "products") {
    if (method === "POST" && !id) return saveProduct(catalog, body);
    if (method === "PATCH") {
      const current = demoFind(catalog.products, id, "Producto no encontrado.");
      if (action === "archive") {
        current.archived = body.archived === true;
        return current;
      }
      return saveProduct(catalog, body, current);
    }
    if (method === "GET") {
      let items = catalog.products.filter(
        (product) =>
          (query.get("includeArchived") === "true" || !product.archived) &&
          matches(product.name, query.get("q")),
      );
      if (id === "alerts")
        items = items.filter(
          (product) => product.physicalStock <= product.minStock,
        );
      else if (id === "barcode") {
        const product = items.find(
          (entry) => entry.barcode === decodeURIComponent(action ?? ""),
        );
        if (!product) throw new DemoError(404, "Producto no encontrado.");
        return product;
      } else if (id)
        return demoFind(catalog.products, id, "Producto no encontrado.");
      return items.slice(0, Number(query.get("limit")) || items.length);
    }
  }
  if (resource === "stock") {
    if (method === "GET") {
      if (id === "summary") return stockSummary(catalog, query);
      if (id === "movements") return catalog.stockMovements;
      if (!id) return demoStockRows(catalog, sales);
    }
    if (method === "POST" && id === "adjustments") {
      const product = demoFind(
        catalog.products,
        demoText(body.productId),
        "Producto no encontrado.",
      );
      const qty =
        body.type === "ConteoFisico"
          ? demoInteger(body.physicalStock) - product.physicalStock
          : demoInteger(body.qty) * (body.type === "Egreso" ? -1 : 1);
      if (product.physicalStock + qty < product.reservedStock)
        throw new DemoError(
          409,
          "No alcanza el stock disponible para este ajuste.",
        );
      product.physicalStock += qty;
      return recordDemoStockMove(
        catalog,
        product,
        qty,
        "Ajuste",
        "",
        demoText(body.reason),
      );
    }
    if (method === "POST" && id === "movements" && nestedId === "reverse") {
      const current = demoFind(
        catalog.stockMovements,
        action,
        "Movimiento no encontrado.",
      );
      if (!current.canReverse)
        throw new DemoError(409, "Este movimiento no se puede revertir.");
      const product = demoFind(
        catalog.products,
        current.productId,
        "Producto no encontrado.",
      );
      if (product.physicalStock - current.qty < product.reservedStock)
        throw new DemoError(409, "No alcanza el stock disponible.");
      product.physicalStock -= current.qty;
      current.canReverse = false;
      return recordDemoStockMove(
        catalog,
        product,
        -current.qty,
        "Reverso",
        "",
        demoText(body.reason),
        current.id,
      );
    }
  }
  if (resource === "purchases") {
    if (method === "GET")
      return id
        ? demoFind(catalog.purchases, id, "Compra no encontrada.")
        : catalog.purchases;
    const current = id
      ? demoFind(catalog.purchases, id, "Compra no encontrada.")
      : undefined;
    if (current && method === "PATCH" && action === "document-number") {
      if (current.status !== "Registrada")
        throw new DemoError(409, "La compra debe estar registrada.");
      if (body.documentNumber !== undefined)
        current.documentNumber = demoText(body.documentNumber).trim() || null;
      return current;
    }
    if (
      current &&
      (method === "DELETE" || action === "register" || action === "cancel")
    ) {
      if (method === "DELETE" && current.status === "Pendiente") {
        catalog.purchases = catalog.purchases.filter(
          (entry) => entry.id !== id,
        );
        return undefined;
      }
      if (action === "register" && current.status === "Pendiente") {
        setPurchaseStock(catalog, current, 1);
        current.status = "Registrada";
        return current;
      }
      if (action === "cancel" && current.status === "Registrada") {
        setPurchaseStock(catalog, current, -1);
        current.status = "Anulada";
        current.cancelledAt = new Date().toISOString();
        current.cancelReason = demoText(body.reason);
        return current;
      }
      throw new DemoError(409, "La compra ya no admite esta acción.");
    }
    if (method === "POST" || method === "PATCH") {
      if (current && current.status !== "Pendiente")
        throw new DemoError(409, "Solo se pueden editar los borradores.");
      const supplier = demoFind(
        catalog.suppliers,
        demoText(body.supplierId),
        "Proveedor no encontrado.",
      );
      const payload = Array.isArray(body.items)
        ? (body.items as DemoRequest["body"][])
        : [];
      const items = payload.map((item) => {
        const product = demoFind(
          catalog.products,
          demoText(item.productId),
          "Producto no encontrado.",
        );
        const qty = demoInteger(item.qty);
        const unitCostAmountCents = demoInteger(item.unitCostAmountCents);
        if (qty < 1 || unitCostAmountCents < 0)
          throw new DemoError(400, "Revisá cantidades y costos.");
        return {
          id: crypto.randomUUID(),
          productId: product.id,
          name: product.name,
          productName: product.name,
          qty,
          unitCostAmountCents,
          lineTotalAmountCents: qty * unitCostAmountCents,
        };
      });
      if (!items.length)
        throw new DemoError(400, "Agregá al menos un producto.");
      const purchase: DemoPurchase = {
        id: current?.id ?? crypto.randomUUID(),
        supplierId: supplier.id,
        supplier,
        date: demoText(body.date) || formatDateInputAR(new Date()),
        documentNumber:
          body.documentNumber === undefined
            ? (current?.documentNumber ?? null)
            : demoText(body.documentNumber).trim() || null,
        status: body.status === "Registrada" ? "Registrada" : "Pendiente",
        items,
        totalAmountCents: items.reduce(
          (sum, item) => sum + item.lineTotalAmountCents,
          0,
        ),
        cancelReason: null,
        cancelledAt: null,
      };
      if (purchase.status === "Registrada")
        setPurchaseStock(catalog, purchase, 1);
      if (current) Object.assign(current, purchase);
      else catalog.purchases.unshift(purchase);
      return purchase;
    }
  }
  return UNHANDLED;
}

export function demoCatalogRequest(
  catalog: DemoCatalog,
  request: DemoRequest,
  sales: ApiSale[],
): unknown {
  const first = catalogStorageRequest(catalog, request, sales);
  if (first !== UNHANDLED) return first;
  const { method, path, query, body } = request;
  const [, resource, id = "", action = "", nestedId = ""] = path.split("/");
  const { settings } = catalog;
  if (resource === "customers") {
    if (method === "GET" && !id) {
      const q =
        query.get("q") ??
        query.get("query") ??
        query.get("search") ??
        query.get("phone");
      return demoPage(
        catalog.customers.filter(
          (customer) =>
            (query.get("activeOnly") !== "true" || customer.active) &&
            matches(
              [
                customer.name,
                customer.phone,
                customer.documentNumber,
                customer.taxId,
              ].join(" "),
              q,
            ),
        ),
        query,
      );
    }
    if (method === "GET" && action === "account")
      return {
        customer: demoFind(catalog.customers, id, "Cliente no encontrado."),
        plans: [],
        installments: [],
        collections: [],
        refunds: [],
        sales: [],
        balanceAmountCents: 0,
        overdueAmountCents: 0,
        cardPendingAmountCents: 0,
        cardUnscheduledAmountCents: 0,
      };
    if ((method === "POST" && !id) || method === "PATCH") {
      if (body.priceListId !== undefined && !settings.wholesaleEnabled)
        throw new DemoError(409, "La operatoria mayorista está desactivada.");
      const now = new Date().toISOString();
      const existing = id
        ? demoFind(catalog.customers, id, "Cliente no encontrado.")
        : undefined;
      const customer: Customer = {
        ...Object.fromEntries(
          customerDetailFields.map(({ key }) => [
            key,
            body[key] === undefined
              ? existing?.[key]
              : demoText(body[key]) || null,
          ]),
        ),
        id: existing?.id ?? crypto.randomUUID(),
        name: demoText(body.name) || existing?.name || "",
        address:
          body.address === undefined
            ? existing?.address
            : demoText(body.address).trim() || null,
        postalCode:
          body.postalCode === undefined
            ? existing?.postalCode
            : demoText(body.postalCode).trim() || null,
        phone:
          body.phone === undefined
            ? (existing?.phone ?? null)
            : demoText(body.phone) || null,
        phoneModel:
          body.phoneModel === undefined
            ? (existing?.phoneModel ?? null)
            : demoText(body.phoneModel) || null,
        notes:
          body.notes === undefined
            ? (existing?.notes ?? null)
            : demoText(body.notes) || null,
        active:
          typeof body.active === "boolean"
            ? body.active
            : (existing?.active ?? true),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        priceListId:
          body.priceListId === undefined
            ? existing?.priceListId
            : demoText(body.priceListId) || null,
      };
      if (!customer.name || !customer.phone)
        throw new DemoError(400, "Ingresá el nombre y el celular.");
      if (existing) Object.assign(existing, customer);
      else catalog.customers.push(customer);
      return customer;
    }
  }
  if (resource === "suppliers") {
    if (method === "GET")
      return id
        ? demoFind(catalog.suppliers, id, "Proveedor no encontrado.")
        : catalog.suppliers.filter(
            (supplier) => query.get("activeOnly") !== "true" || supplier.active,
          );
    if (method === "POST" || method === "PATCH") {
      const existing = id
        ? demoFind(catalog.suppliers, id, "Proveedor no encontrado.")
        : undefined;
      const supplier: DemoSupplier = {
        ...Object.fromEntries(
          supplierDetailFields.map(({ key }) => [
            key,
            body[key] === undefined
              ? existing?.[key]
              : demoText(body[key]) || null,
          ]),
        ),
        id: existing?.id ?? crypto.randomUUID(),
        name: demoText(body.name) || existing?.name || "",
        phone:
          body.phone === undefined
            ? (existing?.phone ?? "")
            : demoText(body.phone),
        email:
          body.email === undefined
            ? (existing?.email ?? "")
            : demoText(body.email),
        notes:
          body.notes === undefined
            ? (existing?.notes ?? null)
            : demoText(body.notes) || null,
        active:
          typeof body.active === "boolean"
            ? body.active
            : (existing?.active ?? true),
        lastPurchase: existing?.lastPurchase ?? null,
      };
      if (!supplier.name)
        throw new DemoError(400, "Ingresá el nombre del proveedor.");
      if (existing) Object.assign(existing, supplier);
      else catalog.suppliers.push(supplier);
      return supplier;
    }
  }
  if (resource === "settings") {
    if (method === "GET" && !id)
      return {
        ...settings,
        wholesaleEnabled: settings.wholesaleEnabled === true,
      };
    if (id === "categories") {
      if (method === "GET") return settings.categories;
      if (method === "POST" && !action) {
        const name = demoText(body.name);
        if (!name || settings.categories.some((item) => item.name === name))
          throw new DemoError(409, "Ingresá un nombre de rubro disponible.");
        const category = { id: crypto.randomUUID(), name, subcategories: [] };
        settings.categories.push(category);
        return category;
      }
      const category = demoFind(
        settings.categories,
        action,
        "Rubro no encontrado.",
      );
      if (nestedId === "subcategories") {
        const childId = path.split("/")[5];
        category.subcategories ??= [];
        if (method === "POST") {
          const name = demoText(body.name);
          if (
            !name ||
            category.subcategories.some((item) => item.name === name)
          )
            throw new DemoError(
              409,
              "Ingresá un nombre de subrubro disponible.",
            );
          const child = { id: crypto.randomUUID(), name };
          category.subcategories.push(child);
          return child;
        }
        const child = demoFind(
          category.subcategories,
          childId,
          "Subrubro no encontrado.",
        );
        if (method === "PATCH" && demoText(body.name)) {
          child.name = demoText(body.name);
          for (const product of catalog.products)
            if (product.subcategory?.id === child.id)
              product.subcategory = child;
          return child;
        }
        if (method === "DELETE") {
          if (
            catalog.products.some(
              (product) => product.subcategory?.id === child.id,
            )
          )
            throw new DemoError(409, "El subrubro tiene productos asociados.");
          category.subcategories = category.subcategories.filter(
            (item) => item.id !== child.id,
          );
          return undefined;
        }
      }
      if (method === "DELETE") {
        if (
          category.subcategories?.length ||
          catalog.products.some(
            (product) => product.category.id === category.id,
          )
        )
          throw new DemoError(409, "El rubro está en uso.");
        settings.categories = settings.categories.filter(
          (item) => item.id !== category.id,
        );
        return undefined;
      }
    }
    if (id === "payment-cards" && (method === "POST" || method === "PATCH")) {
      const cards = (settings.paymentCards ??= []);
      const card = action
        ? demoFind(cards, action, "Tarjeta no encontrada.")
        : null;
      if (typeof body.enabled !== "boolean") {
        throw new DemoError(400, "Indicá si está habilitado para cobrar.");
      }
      if (nestedId || path.endsWith("/plans")) {
        if (!card) throw new DemoError(404, "Tarjeta no encontrada.");
        const existing = nestedId
          ? demoFind(card.plans, nestedId, "Plan de tarjeta no encontrado.")
          : null;
        const installmentCount = demoInteger(body.installmentCount, -1);
        const surchargeBasisPoints = demoInteger(body.surchargeBasisPoints, -1);
        const commissionBasisPoints = demoInteger(
          body.commissionBasisPoints,
          -1,
        );
        if (
          installmentCount < 1 ||
          installmentCount > 120 ||
          [surchargeBasisPoints, commissionBasisPoints].some(
            (value) => value < 0 || value > 10_000,
          )
        ) {
          throw new DemoError(
            400,
            "Revisá las cuotas y los porcentajes del plan.",
          );
        }
        if (
          card.plans.some(
            (plan) =>
              plan.id !== existing?.id &&
              plan.installmentCount === installmentCount,
          )
        ) {
          throw new DemoError(
            409,
            "La tarjeta ya tiene un plan con esa cantidad de cuotas.",
          );
        }
        const plan = {
          id: existing?.id ?? crypto.randomUUID(),
          installmentCount,
          surchargeBasisPoints,
          commissionBasisPoints,
          enabled: body.enabled,
        };
        if (existing) Object.assign(existing, plan);
        else card.plans.push(plan);
        card.plans.sort((a, b) => a.installmentCount - b.installmentCount);
        return plan;
      }
      const name = demoText(body.name);
      if (!name || name.length > 100)
        throw new DemoError(400, "Ingresá el nombre de la tarjeta.");
      if (cards.some((item) => item.id !== card?.id && item.name === name)) {
        throw new DemoError(409, "Ya existe una tarjeta con ese nombre.");
      }
      const saved = {
        id: card?.id ?? crypto.randomUUID(),
        name,
        enabled: body.enabled,
        plans: card?.plans ?? [],
      };
      if (card) Object.assign(card, saved);
      else cards.push(saved);
      cards.sort((a, b) => a.name.localeCompare(b.name));
      return saved;
    }
    if (id === "payment-methods") {
      if (method === "GET") return settings.paymentMethods;
      if (method === "PATCH" && action) {
        const fields = [
          "surchargeBasisPoints",
          "commissionBasisPoints",
        ] as const;
        const field = fields.find((key) => body[key] !== undefined);
        if (field) {
          const payment = demoFind(
            settings.paymentMethods,
            action,
            "Medio de pago no encontrado.",
          );
          const rate = body[field];
          if (
            typeof rate !== "number" ||
            !Number.isInteger(rate) ||
            rate < 0 ||
            rate > 10_000
          ) {
            throw new DemoError(
              400,
              "El porcentaje debe estar entre 0% y 100%.",
            );
          }
          payment[field] = rate;
          return payment;
        }
      }
    }
    if (method === "PATCH") {
      if (id === "business") {
        settings.business = { ...settings.business, ...body };
        return settings.business;
      }
      if (id === "receipt") {
        settings.receipt = { ...settings.receipt, ...body };
        return settings.receipt;
      }
      if (id === "default-margin") {
        settings.defaultMargin = settings.defaultMarginPct = demoInteger(
          body.defaultMarginPct,
        );
        return settings;
      }
      if (id === "combo-ticket-mode") {
        settings.comboTicketMode =
          body.comboTicketMode === "ComboWithComponents"
            ? "ComboWithComponents"
            : "ComboLine";
        return settings;
      }
    }
  }
  if (resource === "price-lists" && id !== "preview" && method === "GET") {
    return id
      ? demoFind(catalog.priceLists, id, "Lista no encontrada.")
      : catalog.priceLists;
  }
  if (resource === "catalog" && method === "GET" && id === "barcode") {
    const product = catalog.products.find(
      (entry) =>
        entry.barcode === decodeURIComponent(action) && !entry.archived,
    );
    if (!product) throw new DemoError(404, "Producto no encontrado.");
    return { itemType: "Product", item: product };
  }
  if (
    (resource === "combos" || resource === "coupons") &&
    method === "GET" &&
    !id
  )
    return [];
  return UNHANDLED;
}
