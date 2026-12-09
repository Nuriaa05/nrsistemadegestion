import { useMemo, useState } from "react";
import type { SaleCatalogItem } from "@/lib/contracts";
import { filterSaleCatalogItems } from "@/lib/sale-cart";

const PAGE_SIZE = 25;

export function useProductCatalog<Item extends SaleCatalogItem>(
  items: Item[],
  open: boolean,
  initialSearch = "",
) {
  const [search, setSearch] = useState(initialSearch);
  const [categoryId, setCategoryId] = useState<string>();
  const [subcategoryId, setSubcategoryId] = useState<string>();
  const [page, setPage] = useState(0);

  const { categories, subcategories } = useMemo(() => {
    const categoryOptions = new Map<string, string>();
    const subcategoryOptions = new Map<string, string>();
    for (const item of items) {
      if (item.itemType !== "Product" || !item.categoryId) continue;
      categoryOptions.set(item.categoryId, item.category);
      if (
        item.subcategoryId &&
        item.subcategory &&
        (!categoryId || item.categoryId === categoryId)
      ) {
        subcategoryOptions.set(
          item.subcategoryId,
          categoryId
            ? item.subcategory
            : `${item.category} / ${item.subcategory}`,
        );
      }
    }
    const compare = ([, a]: [string, string], [, b]: [string, string]) =>
      a.localeCompare(b, "es-AR");
    return {
      categories: [...categoryOptions].sort(compare),
      subcategories: [...subcategoryOptions].sort(compare),
    };
  }, [items, categoryId]);

  const { matches, submitItem } = useMemo(() => {
    if (!open) return { matches: [] };
    const query = search.trim();
    if (!query && !categoryId && !subcategoryId) return { matches: items };
    const filtered = filterSaleCatalogItems(items, search, {
      categoryId,
      subcategoryId,
    });
    const exact = query
      ? filtered.find((item) => item.barcode === query)
      : undefined;
    return {
      matches: exact
        ? [exact, ...filtered.filter((item) => item !== exact)]
        : filtered,
      submitItem:
        exact ?? (query && filtered.length === 1 ? filtered[0] : undefined),
    };
  }, [items, open, search, categoryId, subcategoryId]);

  const lastPage = Math.max(0, Math.ceil(matches.length / PAGE_SIZE) - 1);
  const currentPage = Math.min(page, lastPage);
  const offset = currentPage * PAGE_SIZE;
  const resetPage = () => setPage(0);

  return {
    search,
    setSearch,
    resetPage,
    submitItem,
    dialogProps: {
      search,
      onSearchChange: (value: string) => {
        setSearch(value);
        resetPage();
      },
      categories,
      categoryId,
      onCategoryChange: (id?: string) => {
        setCategoryId(id);
        setSubcategoryId(undefined);
        resetPage();
      },
      subcategories,
      subcategoryId,
      onSubcategoryChange: (id?: string) => {
        setSubcategoryId(id);
        resetPage();
      },
      items: matches.slice(offset, offset + PAGE_SIZE),
      page: currentPage,
      offset,
      total: matches.length,
      hasNextPage: currentPage < lastPage,
      onPageChange: setPage,
    },
  };
}
