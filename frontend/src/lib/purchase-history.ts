import { normalizeHistorySearch } from "@/lib/account-history";
import type { Purchase, PurchaseStatus } from "@/lib/contracts";

type PurchaseItem = Purchase["items"][number];

export const emptyPurchaseHistoryFilters = {
  from: "",
  to: "",
  supplierId: "",
  status: "" as PurchaseStatus | "",
  query: "",
};

export type PurchaseHistoryFilters = typeof emptyPurchaseHistoryFilters;

export const purchaseProductOrder = new Intl.Collator("es-AR", {
  sensitivity: "base",
  numeric: true,
});

const technicalWords: Record<string, string> = {
  USB: "USB",
  MICROUSB: "MicroUSB",
  HDMI: "HDMI",
  IPHONE: "iPhone",
  IPAD: "iPad",
  LED: "LED",
  LCD: "LCD",
  OLED: "OLED",
  UV: "UV",
};

export function formatPurchaseProductName(name: string): string {
  if (name !== name.toLocaleUpperCase("es-AR")) return name;
  return name.replace(/[\p{L}\p{N}]+/gu, (word) => {
    if (/\d/.test(word)) return word;
    return (
      technicalWords[word] ?? word[0] + word.slice(1).toLocaleLowerCase("es-AR")
    );
  });
}

export function summarizePurchaseItems(items: PurchaseItem[]) {
  const products = new Map(
    items.map(({ productId, name }) => [productId, name]),
  );
  return {
    productCount: products.size,
    unitCount: items.reduce((total, item) => total + item.qty, 0),
    names: [...products.values()].slice(0, 2).map(formatPurchaseProductName),
  };
}

export function purchaseSearchTerms(query: string): string[] {
  return normalizeHistorySearch(query).split(/\s+/).filter(Boolean);
}

export function purchaseSearchMatches(value: string, terms: string[]): boolean {
  const normalized = normalizeHistorySearch(value);
  return terms.every((term) => normalized.includes(term));
}

export function filterPurchaseHistory(
  purchases: Purchase[],
  filters: PurchaseHistoryFilters,
): Purchase[] {
  const { from, to, supplierId, status, query } = filters;
  const terms = purchaseSearchTerms(query);
  return purchases.filter(
    (purchase) =>
      (!from || purchase.date >= from) &&
      (!to || purchase.date <= to) &&
      (!supplierId || purchase.supplierId === supplierId) &&
      (!status || (purchase.status ?? "Registrada") === status) &&
      (!terms.length ||
        purchaseSearchMatches(purchase.documentNumber ?? "", terms) ||
        purchase.items.some(({ name }) => purchaseSearchMatches(name, terms))),
  );
}
