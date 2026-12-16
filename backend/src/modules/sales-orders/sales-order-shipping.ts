import type { Prisma } from "@prisma/client";

export const orderShippingSelect = {
  shippingAddress: true,
  shippingPostalCode: true,
  shippingProvince: true,
  customer: { select: { address: true, postalCode: true, province: true } },
} satisfies Prisma.SalesOrderSelect;

type OrderShipping = Prisma.SalesOrderGetPayload<{
  select: typeof orderShippingSelect;
}>;

export function getOrderShipping(order: OrderShipping | null) {
  if (!order) return null;
  const {
    shippingAddress: address,
    shippingPostalCode: postalCode,
    shippingProvince: province,
  } = order;
  // Los pedidos anteriores a la migración todavía no tienen datos propios.
  if (address === null && postalCode === null && province === null) {
    return order.customer;
  }
  return { address, postalCode, province };
}
