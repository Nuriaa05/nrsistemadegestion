import { expect, it } from "vitest";
import type { Purchase } from "@/lib/contracts";
import {
  filterPurchaseHistory,
  formatPurchaseProductName,
  summarizePurchaseItems,
} from "./purchase-history";

const purchase: Purchase = {
  id: "purchase-1",
  supplierId: "supplier-1",
  date: "2026-12-09",
  documentNumber: "0001-00003852",
  status: "Registrada",
  total: 2850,
  items: [
    { productId: "1", name: "CABLE DATOS MICROUSB", qty: 2, cost: 150 },
    { productId: "2", name: "CARGADÓR XAEA 45W USB-C", qty: 1, cost: 2500 },
    { productId: "3", name: "FUNDA IPHONE 13", qty: 1, cost: 50 },
  ],
};

it("matches product terms, receipt numbers, and combined filters", () => {
  const history: Purchase[] = [
    purchase,
    { ...purchase, id: "older", date: "2026-12-08" },
    { ...purchase, id: "draft", status: "Pendiente" },
    { ...purchase, id: "other", supplierId: "supplier-2" },
  ];
  const filters = {
    supplierId: "supplier-1",
    status: "Registrada" as const,
    from: "2026-12-09",
    to: "2026-12-09",
    query: "cargador 45w",
  };
  expect(filterPurchaseHistory(history, filters)).toEqual([purchase]);
  expect(
    filterPurchaseHistory(history, { ...filters, query: "0001-00003852" }),
  ).toEqual([purchase]);
  expect(
    filterPurchaseHistory(history, { ...filters, query: "cargador iphone" }),
  ).toEqual([]);
});

it("counts distinct products and all units, previewing the first two names", () => {
  expect(
    summarizePurchaseItems([...purchase.items, purchase.items[0]]),
  ).toEqual({
    productCount: 3,
    unitCount: 6,
    names: ["Cable Datos MicroUSB", "Cargadór Xaea 45W USB-C"],
  });
  expect(formatPurchaseProductName("FUNDA IPHONE 13")).toBe("Funda iPhone 13");
  expect(formatPurchaseProductName("Protector eGlass")).toBe(
    "Protector eGlass",
  );
});
