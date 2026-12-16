import { apiClient, getApiBaseUrl } from "@/lib/api-client";
import { demoPrintUrl } from "@/lib/demo/demo-api";
import type { ShippingDetails } from "@/lib/customer-details";

export type OrderStatus = "Reserved" | "Completed" | "Cancelled";
export type OrderFilter = OrderStatus | "Overdue" | "PendingBalance";
type OrderItem = { productId: string; qty: number };
type PricedItem = OrderItem & {
  productName: string;
  unitPriceAmountCents: number;
};
type OrderCart = { customerId: string; items: OrderItem[] };

export type SalesOrder = {
  id: string;
  number: string;
  status: OrderStatus;
  createdAt: string;
  pickupDate: string | null;
  customerName: string;
  customerPhone: string;
  shipping?: ShippingDetails | null;
  totalAmountCents: number;
  depositAmountCents: number;
  depositPaymentMethod: string;
  balanceAmountCents: number;
  balancePaymentMethod: string | null;
  refundAmountCents: number;
  refundPaymentMethod: string | null;
  notes: string;
  cancelReason: string | null;
  items: PricedItem[];
  sale: { id: string; number: string; status: string } | null;
};

export const salesOrders = {
  pendingBalanceCount: async () => {
    const result = await apiClient.get<{ total: number }>("/sales-orders", {
      page: 0,
      status: "PendingBalance",
    });
    return result.total;
  },
  list: (query: { page: number; status?: OrderFilter; search?: string }) =>
    apiClient.get<{ items: SalesOrder[]; hasMore: boolean }>(
      "/sales-orders",
      query,
    ),
  quote: (cart: OrderCart) =>
    apiClient.post<{
      items: PricedItem[];
      totalAmountCents: number;
      fingerprint: string;
    }>("/sales-orders/quote", cart),
  create: (
    payload: OrderCart & {
      operationId: string;
      expectedPricingFingerprint: string;
      depositAmountCents: number;
      paymentMethodId: string;
      notes: string;
      pickupDate?: string;
      shipping?: ShippingDetails;
    },
  ) => apiClient.post<SalesOrder>("/sales-orders", payload),
  updatePickupDate: (id: string, pickupDate: string | null) =>
    apiClient.patch<SalesOrder>(
      `/sales-orders/${encodeURIComponent(id)}/pickup-date`,
      { pickupDate },
    ),
  complete: (id: string, paymentMethodId?: string) =>
    apiClient.post<
      SalesOrder & {
        automaticBilling?: "skipped" | "rejected" | "authorized" | "pending";
      }
    >(`/sales-orders/${encodeURIComponent(id)}/complete`, { paymentMethodId }),
  cancel: (id: string, reason: string) =>
    apiClient.post<SalesOrder>(
      `/sales-orders/${encodeURIComponent(id)}/cancel`,
      { reason },
    ),
  refund: (id: string, paymentMethodId: string) =>
    apiClient.post<SalesOrder>(
      `/sales-orders/${encodeURIComponent(id)}/refund`,
      { paymentMethodId },
    ),
  receiptUrl: (id: string) =>
    import.meta.env.MODE === "demo"
      ? demoPrintUrl("order", id)
      : `${getApiBaseUrl()}/sales-orders/${encodeURIComponent(id)}/receipt`,
};
