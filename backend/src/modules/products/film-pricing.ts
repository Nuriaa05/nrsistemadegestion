import type { Prisma } from "@prisma/client";

export const filmPackSelect = {
  id: true,
  name: true,
  archived: true,
  isFilmPack: true,
} as const;

export const pricedSubcategorySelect = {
  id: true,
  name: true,
  filmBasePriceAmountCents: true,
} as const;

export function serializePricedSubcategory({
  id,
  name,
  filmBasePriceAmountCents,
}: Prisma.SubcategoryGetPayload<{ select: typeof pricedSubcategorySelect }>) {
  return {
    id,
    name,
    ...(filmBasePriceAmountCents === null ? {} : { filmBasePriceAmountCents }),
  };
}

export const filmPricingSelect = {
  filmPackId: true,
  filmPriceOverrideAmountCents: true,
  isFilmPack: true,
  compatiblePhoneModel: true,
  filmPack: { select: filmPackSelect },
  subcategory: { select: pricedSubcategorySelect },
} satisfies Prisma.ProductSelect;

type ProductPrice = Prisma.ProductGetPayload<{
  select: typeof filmPricingSelect & {
    saleEnabled: true;
    priceAmountCents: true;
  };
}>;

export function catalogBasePrice(product: ProductPrice): number {
  if (!product.filmPackId) return product.priceAmountCents;
  return (
    product.filmPriceOverrideAmountCents ??
    product.subcategory?.filmBasePriceAmountCents ??
    0
  );
}

export function catalogSaleEnabled(product: ProductPrice): boolean {
  return (
    product.saleEnabled &&
    !product.isFilmPack &&
    (!product.filmPackId ||
      Boolean(
        product.filmPack?.isFilmPack &&
        !product.filmPack.archived &&
        product.compatiblePhoneModel &&
        catalogBasePrice(product) > 0,
      ))
  );
}
