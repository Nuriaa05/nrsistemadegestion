import { describe, expect, it } from "vitest";

import type { FiscalDocument } from "@/lib/billing";
import type { PricingSnapshot } from "@/lib/price-lists";
import type { ApiSale } from "@/lib/repositories/sales-repository";
import type { SalesOrder } from "@/lib/sales-orders";
import type { CommerceCatalog } from "./demo-contracts";
import { createDemoCommerce, demoCommerceRequest } from "./demo-commerce";

function setup() {
  const date = new Date().toISOString();
  const catalog: CommerceCatalog = {
    products: [
      {
        id: "demo-item",
        name: "Vela de prueba",
        barcode: "DEMO-001",
        category: { id: "demo-category", name: "Prueba" },
        supplier: null,
        costAmountCents: 300,
        priceAmountCents: 1000,
        marginPct: 20,
        physicalStock: 20,
        reservedStock: 0,
        minStock: 3,
        archived: false,
      },
    ],
    customers: [
      {
        id: "demo-customer",
        name: "Cliente de prueba",
        phone: null,
        notes: null,
        active: true,
        createdAt: date,
        updatedAt: date,
      },
    ],
    settings: {
      paymentMethods: [
        {
          id: "demo-transfer",
          name: "Transferencia",
          enabled: true,
          cashHandling: false,
          surchargeBasisPoints: 0,
        },
      ],
    },
  };
  const commerce = createDemoCommerce(catalog);
  const request = (
    method: string,
    path: string,
    body: Record<string, unknown> = {},
    query = new URLSearchParams(),
  ) =>
    demoCommerceRequest(commerce, catalog, {
      method,
      path,
      body,
      query,
    });

  return { commerce, request, product: catalog.products[0] };
}

describe("demo commerce", () => {
  it("applies the product filters before paginating demo sales", () => {
    const { commerce, request, product } = setup();
    product.subcategory = { id: "demo-subcategory", name: "Velas" };
    const matching = commerce.sales[0];
    commerce.sales.unshift({
      ...matching,
      id: "sale-other-category",
      items: [{ ...matching.items[0], productId: "other-product" }],
    });

    const query = new URLSearchParams({
      categoryId: product.category.id,
      subcategoryId: product.subcategory.id,
      take: "1",
    });
    expect(request("GET", "/sales", {}, query)).toEqual([matching]);
    query.set("categoryId", "other-category");
    expect(request("GET", "/sales", {}, query)).toEqual([]);
  });

  it("uses the same product prices in preview, quote, and sale creation", () => {
    const { request, product } = setup();
    const initialStock = product.physicalStock;
    const items = [{ itemType: "Product", itemId: product.id, qty: 2 }];
    const input = {
      items,
      paymentMethodId: "demo-transfer",
      deliveryStatus: "Entregado",
    };
    const preview = request("POST", "/price-lists/preview", {
      items,
      catalogItems: items,
    }) as PricingSnapshot;
    const quote = request("POST", "/sales/quote", input) as {
      pricing: PricingSnapshot;
      totalAmountCents: number;
    };

    expect(preview.lines[0].appliedPriceAmountCents).toBe(
      product.priceAmountCents,
    );
    expect(quote.pricing.fingerprint).toBe(preview.fingerprint);
    const payload = {
      ...input,
      operationId: "demo-sale-test",
      expectedPricingFingerprint: quote.pricing.fingerprint,
    };
    const sale = request("POST", "/sales", payload) as ApiSale;
    expect(sale.totalAmountCents).toBe(2 * product.priceAmountCents);
    expect(request("POST", "/sales", payload)).toEqual(sale);
    expect(request("GET", `/sales/${sale.id}/receipt`)).toMatchObject({
      sale: { id: sale.id },
    });
    expect(product.physicalStock).toBe(initialStock - 2);
  });

  it("reserves an order, applies its deposit, and decrements physical stock only on completion", () => {
    const { request, product } = setup();
    const initialStock = product.physicalStock;
    const initialReservations = product.reservedStock;
    const cart = {
      customerId: "demo-customer",
      items: [{ productId: product.id, qty: 2 }],
    };
    const quote = request("POST", "/sales-orders/quote", cart) as {
      fingerprint: string;
    };
    const order = request("POST", "/sales-orders", {
      ...cart,
      operationId: "demo-order-test",
      pickupDate: "2000-01-01",
      expectedPricingFingerprint: quote.fingerprint,
      depositAmountCents: 500,
      paymentMethodId: "demo-transfer",
    }) as SalesOrder;
    expect(order.status).toBe("Reserved");
    expect(order.totalAmountCents).toBe(2400);
    expect(order.balanceAmountCents).toBe(1900);
    expect(
      request(
        "GET",
        "/sales-orders",
        {},
        new URLSearchParams({ status: "Overdue" }),
      ),
    ).toMatchObject({
      items: [{ id: order.id, pickupDate: "2000-01-01" }],
    });
    expect(
      request("PATCH", `/sales-orders/${order.id}/pickup-date`, {
        pickupDate: null,
      }),
    ).toMatchObject({ id: order.id, pickupDate: null, status: "Reserved" });
    expect(
      request(
        "GET",
        "/sales-orders",
        {},
        new URLSearchParams({ status: "Overdue" }),
      ),
    ).toMatchObject({
      items: [],
    });
    expect(product.reservedStock).toBe(initialReservations + 2);
    expect(product.physicalStock).toBe(initialStock);

    const completed = request("POST", `/sales-orders/${order.id}/complete`, {
      paymentMethodId: "demo-transfer",
    }) as SalesOrder;
    expect(completed).toMatchObject({
      status: "Completed",
      balanceAmountCents: 0,
      sale: { status: "Confirmada" },
    });
    expect(request("POST", `/sales-orders/${order.id}/complete`)).toMatchObject(
      { sale: completed.sale },
    );
    expect(product.reservedStock).toBe(initialReservations);
    expect(product.physicalStock).toBe(initialStock - 2);
  });

  it("requires a new quote when the reviewed pricing context changes", () => {
    const { request, product } = setup();
    const initialStock = product.physicalStock;
    const input = {
      items: [{ productId: product.id, qty: 1 }],
      paymentMethodId: "demo-transfer",
      deliveryStatus: "Entregado",
    };
    const quote = request("POST", "/sales/quote", input) as {
      pricing: PricingSnapshot;
    };
    expect(() =>
      request("POST", "/sales", {
        ...input,
        customerId: "demo-customer",
        expectedPricingFingerprint: quote.pricing.fingerprint,
      }),
    ).toThrow(expect.objectContaining({ status: 409, code: "PRICE_CHANGED" }));
    expect(product.physicalStock).toBe(initialStock);
  });

  it("leaves customer sales for manual invoice review when automatic billing is enabled", () => {
    const { request, product } = setup();
    request("PATCH", "/billing/automatic", {
      environment: "homologation",
      automatic: true,
    });
    const sale = request("POST", "/sales", {
      items: [{ productId: product.id, qty: 1 }],
      paymentMethodId: "demo-transfer",
      deliveryStatus: "Entregado",
      customerId: "demo-customer",
    }) as ApiSale;
    expect(sale.automaticBilling?.status).toBe("skipped");
    expect(sale.fiscalDocuments).toEqual([]);
  });

  it("releases an order when cancelled and records its deposit refund once", () => {
    const { request, product } = setup();
    const initialReservations = product.reservedStock;
    const order = request("POST", "/sales-orders", {
      customerId: "demo-customer",
      items: [{ productId: product.id, qty: 2 }],
      operationId: "demo-order-refund-test",
      depositAmountCents: 450,
      paymentMethodId: "demo-transfer",
    }) as SalesOrder;
    request("POST", `/sales-orders/${order.id}/cancel`, {
      reason: "Prueba de anulación",
    });
    expect(product.reservedStock).toBe(initialReservations);
    const refundPath = `/sales-orders/${order.id}/refund`;
    expect(
      request("POST", refundPath, { paymentMethodId: "demo-transfer" }),
    ).toMatchObject({
      status: "Cancelled",
      refundAmountCents: 450,
    });
    expect(request("POST", refundPath)).toMatchObject({
      refundAmountCents: 450,
    });
  });

  it("simulates a fiscal invoice and credit note without retaining real issuer credentials", () => {
    const { commerce, request } = setup();
    const sale = commerce.sales[0];
    const settings = commerce.billingSettings;
    expect(() =>
      request("PATCH", "/billing/settings", { certificate: "unused" }),
    ).toThrow(expect.objectContaining({ status: 403 }));
    const review = {
      environment: settings.environment,
      issueDate: settings.issueDate,
    };
    const document = request("POST", `/billing/sales/${sale.id}/invoice`, {
      ...review,
      operationId: "demo-invoice",
      recipient: { vatCondition: 5, documentType: 99, documentNumber: "0" },
    }) as FiscalDocument;
    expect(document).toMatchObject({
      environment: "homologation",
      status: "authorized",
      type: 11,
    });
    expect(document.cae).toContain("DEMO");
    expect(
      request("POST", `/billing/documents/${document.id}/reconcile`),
    ).toEqual(document);
    expect(
      request("POST", `/billing/sales/${sale.id}/credit-note`, {
        ...review,
        operationId: "demo-credit",
        reason: "Prueba fiscal",
      }),
    ).toMatchObject({ status: "authorized", type: 13 });
    expect(request("GET", `/sales/${sale.id}`)).toMatchObject({
      status: "Anulada",
    });
  });

  it("simulates a consumer invoice with DNI and no address using fictitious data", () => {
    const { commerce, request } = setup();
    const sale = commerce.sales[0];
    const { environment, issueDate } = commerce.billingSettings;
    const document = request("POST", `/billing/sales/${sale.id}/invoice`, {
      environment,
      issueDate,
      operationId: "demo-consumer-invoice",
      recipient: {
        vatCondition: 5,
        documentType: 96,
        documentNumber: "23456789",
        name: "Comprador de prueba",
      },
    });

    expect(document).toMatchObject({
      status: "authorized",
      snapshot: {
        recipient: {
          vatCondition: 5,
          documentType: 96,
          documentNumber: "12345678",
          name: "Receptor de Ejemplo",
          address: undefined,
        },
      },
    });
  });
});
