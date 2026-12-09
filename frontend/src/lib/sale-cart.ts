import { ApiError } from "@/lib/api-client";
import type { Product, SaleCatalogItem, SaleCutModel } from "@/lib/contracts";

export type Line = {
  product: SaleCatalogItem;
  qty: number;
  manualBasePriceAmountCents?: number;
  cutModels?: SaleCutModel[];
};

export function getLineCutModels(line: Line): SaleCutModel[] {
  const { product, qty } = line;
  if (product.itemType !== "Product") return [];
  if (product.filmPackId && product.compatiblePhoneModel)
    return [{ model: product.compatiblePhoneModel, qty }];
  if (!product.requiresCutModel) return [];
  if (!line.cutModels?.length) return [{ model: "", qty: line.qty }];
  if (line.cutModels.length === 1)
    return [{ ...line.cutModels[0], qty: line.qty }];
  return line.cutModels;
}

const STOCK_CONFLICT_FALLBACK =
  "No hay stock disponible suficiente para completar esta venta.";

export type QuotedSaleConfirmationState = {
  hasLines: boolean;
  hasPaymentMethod: boolean;
  quotePending: boolean;
  quoteError: boolean;
  quoteAvailable: boolean;
  cashShortfall: number;
};

export function applyCouponCode(input: string): string {
  return input.trim().toUpperCase();
}

export function clearAppliedCoupon(): string {
  return "";
}

export function filterSaleCatalogItems<Item extends SaleCatalogItem>(
  items: Item[],
  query: string,
  {
    categoryId,
    subcategoryId,
  }: { categoryId?: string; subcategoryId?: string } = {},
): Item[] {
  const normalizedQuery = query.trim().toLocaleLowerCase("es-AR");
  if (!normalizedQuery && !categoryId && !subcategoryId) return [];

  return items.filter((item) => {
    if (
      (categoryId || subcategoryId) &&
      (item.itemType !== "Product" ||
        (categoryId && item.categoryId !== categoryId) ||
        (subcategoryId && item.subcategoryId !== subcategoryId))
    ) {
      return false;
    }

    return (
      !normalizedQuery ||
      item.name.toLocaleLowerCase("es-AR").includes(normalizedQuery) ||
      item.barcode.toLocaleLowerCase("es-AR").includes(normalizedQuery) ||
      (item.itemType === "Product" &&
        item.compatiblePhoneModel
          ?.toLocaleLowerCase("es-AR")
          .includes(normalizedQuery))
    );
  });
}

export function canConfirmQuotedSale(
  state: QuotedSaleConfirmationState,
): boolean {
  return (
    state.hasLines &&
    state.hasPaymentMethod &&
    !state.quotePending &&
    !state.quoteError &&
    state.quoteAvailable &&
    state.cashShortfall === 0
  );
}

export function normalizeCartQty(value: string | number): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? Math.max(1, Math.trunc(parsed)) : 1;
}

function getItemType(item: SaleCatalogItem): "Product" | "Combo" {
  return item.itemType === "Combo" ? "Combo" : "Product";
}

export function getCartItemKey(item: SaleCatalogItem): string {
  return `${getItemType(item)}:${item.id}`;
}

function isSameCartProduct(
  first: SaleCatalogItem,
  second: SaleCatalogItem,
): boolean {
  const sameType = getItemType(first) === getItemType(second);

  return (
    (sameType && first.id === second.id) ||
    (!!first.barcode && first.barcode === second.barcode)
  );
}

function isSameCartKey(line: Line, itemKeyOrProductId: string): boolean {
  return (
    getCartItemKey(line.product) === itemKeyOrProductId ||
    (getItemType(line.product) === "Product" &&
      line.product.id === itemKeyOrProductId)
  );
}

export type NegativeStockWarning = {
  productId: string;
  productName: string;
  requestedQty: number;
  availableStock: number;
  resultingStock: number;
};

export function getNegativeStockWarnings(
  lines: Line[],
  stockByProductId?: ReadonlyMap<string, Product>,
): NegativeStockWarning[] {
  const requests = new Map<string, NegativeStockWarning>();
  const requestStock = (
    productId: string,
    productName: string,
    requestedQty: number,
    fallbackStock: number,
  ) => {
    const stockProduct = stockByProductId?.get(productId);
    const availableStock =
      stockProduct?.availableStock ?? stockProduct?.stock ?? fallbackStock;
    const totalQty =
      (requests.get(productId)?.requestedQty ?? 0) + requestedQty;
    requests.set(productId, {
      productId,
      productName,
      requestedQty: totalQty,
      availableStock,
      resultingStock: availableStock - totalQty,
    });
  };

  for (const line of lines) {
    if (line.product.itemType === "Combo") {
      for (const component of line.product.items) {
        requestStock(
          component.productId,
          component.productName,
          component.qty * line.qty,
          component.availableStock ?? component.stock ?? 0,
        );
      }
      continue;
    }

    const { product, qty } = line;
    requestStock(
      product.filmPackId ?? product.id,
      product.filmPack?.name ?? product.name,
      qty,
      product.availableStock ?? product.stock,
    );
  }

  return [...requests.values()].filter(
    ({ resultingStock }) => resultingStock < 0,
  );
}

export function addOrIncrementLine(
  lines: Line[],
  product: SaleCatalogItem,
): Line[] {
  const matchingQty = lines
    .filter((line) => isSameCartProduct(line.product, product))
    .reduce((total, line) => total + line.qty, 0);

  if (matchingQty === 0) {
    return [...lines, { product, qty: 1 }];
  }

  let merged = false;

  return lines.reduce<Line[]>((nextLines, line) => {
    if (!isSameCartProduct(line.product, product)) {
      return [...nextLines, line];
    }

    if (merged) {
      return nextLines;
    }

    merged = true;
    return [...nextLines, { ...line, qty: matchingQty + 1 }];
  }, []);
}

export function setLineQuantity(
  lines: Line[],
  itemKeyOrProductId: string,
  value: string | number,
): Line[] {
  const qty = normalizeCartQty(value);
  return lines.map((line) =>
    isSameCartKey(line, itemKeyOrProductId) ? { ...line, qty } : line,
  );
}

export function adjustLineQuantity(
  lines: Line[],
  itemKeyOrProductId: string,
  delta: number,
): Line[] {
  return lines.map((line) =>
    isSameCartKey(line, itemKeyOrProductId)
      ? { ...line, qty: normalizeCartQty(line.qty + delta) }
      : line,
  );
}

export function getSaleCreationErrorMessage(error: unknown): string {
  if (isSalePriceChanged(error))
    return "Los precios cambiaron. Revisá el nuevo total antes de confirmar.";
  if (error instanceof ApiError && error.status === 409) {
    const message = error.message.trim();
    if (message.toLowerCase().includes("stock")) {
      return message;
    }

    return STOCK_CONFLICT_FALLBACK;
  }

  return error instanceof Error
    ? error.message
    : "No se pudo confirmar la venta.";
}

export function isSalePriceChanged(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.status === 409 &&
    typeof error.details === "object" &&
    error.details !== null &&
    "code" in error.details &&
    error.details.code === "PRICE_CHANGED"
  );
}
