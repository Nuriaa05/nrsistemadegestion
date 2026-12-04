import { formatDateAR, formatDateInputAR } from "@/lib/formatters";
import { formatAmountCentsAsARS } from "@/lib/money";
import type { SalesOrder } from "@/lib/sales-orders";
import { whatsAppChatUrl } from "@/lib/whatsapp";

export function isOrderOverdue(
  order: Pick<SalesOrder, "status" | "pickupDate">,
  today = formatDateInputAR(),
): boolean {
  return (
    order.status === "Reserved" &&
    !!order.pickupDate &&
    order.pickupDate < today
  );
}

export function formatOrderPickupDate(value: string): string {
  return formatDateAR(`${value}T12:00:00Z`);
}

export function orderWhatsAppUrl(
  order: Pick<
    SalesOrder,
    | "status"
    | "pickupDate"
    | "customerPhone"
    | "customerName"
    | "number"
    | "balanceAmountCents"
  >,
): string | null {
  if (order.status !== "Reserved") return null;
  const lines = [
    `Hola, ${order.customerName}. Te escribimos por tu pedido PED-${order.number}.`,
    order.pickupDate
      ? `Fecha de retiro acordada: ${formatOrderPickupDate(order.pickupDate)}.`
      : null,
    `Saldo pendiente: ${formatAmountCentsAsARS(order.balanceAmountCents)}.`,
    "¿Nos confirmás cuándo podés retirarlo?",
  ];
  return whatsAppChatUrl(order.customerPhone, lines.filter(Boolean).join("\n"));
}
