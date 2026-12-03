import { formatDateAR, formatDateInputAR } from "@/lib/formatters";
import { formatAmountCentsAsARS } from "@/lib/money";
import type { SalesOrder } from "@/lib/sales-orders";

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

function whatsappNumber(value: string): string | null {
  const phone = value.trim();
  if (!/^\+?[0-9 .()-]+$/.test(phone)) return null;
  const digits = phone.replace(/\D/g, "");
  if (phone.startsWith("+") || digits.startsWith("00")) {
    const international = digits.replace(/^00/, "");
    return /^[1-9]\d{7,14}$/.test(international) ? international : null;
  }
  if (/^549\d{10}$/.test(digits) || /^54\d{10}$/.test(digits)) return digits;

  let national = digits.replace(/^0/, "");
  if (national.length === 12)
    national = national.replace(/^(11|[23]\d{2,3})15(\d+)$/, "$1$2");
  return /^(11|[23]\d)\d{8}$/.test(national) ? "549" + national : null;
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
  const phone = whatsappNumber(order.customerPhone);
  if (!phone) return null;

  const lines = [
    `Hola, ${order.customerName}. Te escribimos por tu pedido PED-${order.number}.`,
    order.pickupDate
      ? `Fecha de retiro acordada: ${formatOrderPickupDate(order.pickupDate)}.`
      : null,
    `Saldo pendiente: ${formatAmountCentsAsARS(order.balanceAmountCents)}.`,
    "¿Nos confirmás cuándo podés retirarlo?",
  ];
  return `https://wa.me/${phone}?text=${encodeURIComponent(lines.filter(Boolean).join("\n"))}`;
}
