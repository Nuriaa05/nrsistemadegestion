import type { Customer } from "@/lib/collections";
import type { PaymentCardSetting, PaymentMethodSetting } from "@/lib/contracts";
import type { PriceList } from "@/lib/price-lists";
import type { ApiProduct } from "@/lib/repositories/products-repository";

export type DemoRequest = {
  method: string;
  path: string;
  query: URLSearchParams;
  body: Record<string, unknown>;
};

export type DemoProduct = ApiProduct & { reservedStock: number };

export type CommerceCatalog = {
  products: DemoProduct[];
  customers: Customer[];
  settings: {
    paymentMethods: PaymentMethodSetting[];
    paymentCards?: PaymentCardSetting[];
    wholesaleEnabled?: boolean;
  };
  priceLists?: PriceList[];
};

export const UNHANDLED = Symbol("demo-request-unhandled");

export class DemoError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function demoText(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

export function demoInteger(value: unknown, fallback = 0) {
  return typeof value === "number" && Number.isSafeInteger(value)
    ? value
    : fallback;
}

export function demoFind<T extends { id: string }>(
  items: T[],
  id: string,
  message: string,
) {
  const item = items.find((entry) => entry.id === id);
  if (!item) throw new DemoError(404, message);
  return item;
}

export function demoPage<T>(
  items: T[],
  query: URLSearchParams,
  defaultSize = 20,
) {
  const limit = Math.max(
    1,
    Math.min(
      250,
      Number(query.get("pageSize") ?? query.get("limit")) || defaultSize,
    ),
  );
  const page = Math.max(1, Number(query.get("page")) || 1);
  const offset = (page - 1) * limit;
  return {
    items: items.slice(offset, offset + limit),
    total: items.length,
    hasMore: offset + limit < items.length,
  };
}
