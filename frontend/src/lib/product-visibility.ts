import type { Product } from "./contracts";

export function getSaleableProducts<
  T extends Pick<Product, "archived" | "saleEnabled" | "isFilmPack">,
>(products: T[]): T[] {
  return products.filter(
    (product) =>
      !product.archived && !product.isFilmPack && product.saleEnabled !== false,
  );
}

export function filterProductsForList(
  products: Product[],
  {
    query,
    category,
    subcategoryId,
    showArchived,
  }: {
    query: string;
    category: string;
    subcategoryId?: string;
    showArchived: boolean;
  },
): Product[] {
  const normalizedQuery = query.trim().toLowerCase();

  return products.filter((product) => {
    const matchesArchived = showArchived || !product.archived;
    const matchesCategory =
      category === "Todas" || product.category === category;
    const matchesSubcategory =
      !subcategoryId || product.subcategoryId === subcategoryId;
    const matchesQuery =
      normalizedQuery.length === 0 ||
      product.name.toLowerCase().includes(normalizedQuery) ||
      product.description?.toLowerCase().includes(normalizedQuery) ||
      product.compatiblePhoneModel?.toLowerCase().includes(normalizedQuery) ||
      product.barcode.toLowerCase().includes(normalizedQuery);
    return (
      matchesArchived && matchesCategory && matchesSubcategory && matchesQuery
    );
  });
}
