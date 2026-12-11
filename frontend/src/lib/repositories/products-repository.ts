import { apiClient, ApiError } from "@/lib/api-client";
import { type Category, type Product } from "@/lib/contracts";
import { amountCentsToPesos, pesosToAmountCents } from "@/lib/money";

export type ApiProduct = {
  id: string;
  barcode: string | null;
  name: string;
  description?: string | null;
  duxProductType?: string | null;
  duxStockable?: boolean | null;
  duxAllowsNegativeStock?: boolean | null;
  category: { id: string; name: string };
  subcategory?: { id: string; name: string } | null;
  supplier: { id: string; name: string } | null;
  costAmountCents: number;
  priceAmountCents: number;
  marginPct: number;
  physicalStock: number;
  minStock: number;
  idealStock?: number | null;
  requiresCutModel?: boolean;
  saleEnabled?: boolean;
  configuredSaleEnabled?: boolean;
  compatiblePhoneModel?: Product["compatiblePhoneModel"];
  isFilmPack?: Product["isFilmPack"];
  filmPackId?: Product["filmPackId"];
  filmPack?: Product["filmPack"];
  filmPriceOverrideAmountCents?: Product["filmPriceOverrideAmountCents"];
  archived: boolean;
};

export type ProductSaveInput = Omit<Product, "id" | "itemType"> & {
  id?: string;
  sourceFilmProductId?: string;
};

export type StockLevelsUpdate = Partial<
  Pick<Product, "minStock" | "idealStock">
>;

export type ProductImportRow = {
  row: number;
  name: string;
  barcode: string;
  category: string;
  stock: number | null;
  action: "create" | "update" | "unchanged";
  errors: { field: string; message: string }[];
};

type ProductImportPreview = {
  rows: ProductImportRow[];
  fingerprint: string | null;
};
const spreadsheetMime =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export function toProduct(product: ApiProduct): Product {
  return {
    itemType: "Product",
    id: product.id,
    barcode: product.barcode ?? "",
    name: product.name,
    description: product.description,
    duxProductType: product.duxProductType,
    duxStockable: product.duxStockable,
    duxAllowsNegativeStock: product.duxAllowsNegativeStock,
    categoryId: product.category.id,
    category: product.category.name as Category,
    ...(product.subcategory && {
      subcategoryId: product.subcategory.id,
      subcategory: product.subcategory.name,
    }),
    supplierId: product.supplier?.id ?? "",
    cost: amountCentsToPesos(product.costAmountCents),
    marginPct: product.marginPct,
    price: amountCentsToPesos(product.priceAmountCents),
    stock: product.physicalStock,
    minStock: product.minStock,
    idealStock: product.idealStock,
    requiresCutModel: product.requiresCutModel,
    saleEnabled: product.saleEnabled,
    configuredSaleEnabled: product.configuredSaleEnabled,
    compatiblePhoneModel: product.compatiblePhoneModel,
    isFilmPack: product.isFilmPack,
    filmPackId: product.filmPackId,
    filmPack: product.filmPack,
    filmPriceOverrideAmountCents: product.filmPriceOverrideAmountCents,
    archived: product.archived,
  };
}

function toProductPayload(product: ProductSaveInput) {
  return {
    barcode: product.barcode.trim() || null,
    name: product.name,
    description: product.description,
    categoryId: product.categoryId ?? product.category,
    subcategoryId: product.subcategoryId,
    supplierId: product.supplierId || null,
    costAmountCents: pesosToAmountCents(product.cost),
    priceAmountCents: pesosToAmountCents(product.price),
    marginPct: product.marginPct,
    physicalStock: product.stock,
    minStock: product.minStock,
    requiresCutModel: product.requiresCutModel,
  };
}

function toProductUpdatePayload(product: ProductSaveInput) {
  const { physicalStock, priceAmountCents, ...payload } =
    toProductPayload(product);
  void physicalStock;
  return {
    ...payload,
    saleEnabled: product.saleEnabled,
    ...(product.filmPackId
      ? { filmPriceOverrideAmountCents: product.filmPriceOverrideAmountCents }
      : { priceAmountCents }),
  };
}

export const productsRepository = {
  downloadWorkbook(): Promise<Blob> {
    return apiClient.getBlob("/products/import/template");
  },

  previewWorkbook(file: File): Promise<ProductImportPreview> {
    return apiClient.upload(
      "/products/import/preview",
      file,
      undefined,
      spreadsheetMime,
    );
  },

  confirmWorkbook(
    file: File,
    fingerprint: string,
  ): Promise<{ imported: number }> {
    return apiClient.upload(
      "/products/import/confirm",
      file,
      { fingerprint },
      spreadsheetMime,
    );
  },

  async findAll(includeArchived = true): Promise<Product[]> {
    const products = await apiClient.get<ApiProduct[]>("/products", {
      includeArchived,
    });
    return products.map(toProduct);
  },

  async findActive(): Promise<Product[]> {
    const products = await apiClient.get<ApiProduct[]>("/products");
    return products.map(toProduct);
  },

  async findById(id: string): Promise<Product | undefined> {
    try {
      return toProduct(await apiClient.get<ApiProduct>(`/products/${id}`));
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        return undefined;
      }
      throw error;
    }
  },

  async findByBarcode(barcode: string): Promise<Product | undefined> {
    try {
      return toProduct(
        await apiClient.get<ApiProduct>(
          `/products/barcode/${encodeURIComponent(barcode)}`,
        ),
      );
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        return undefined;
      }
      throw error;
    }
  },

  async findByName(query: string, limit?: number): Promise<Product[]> {
    const products = await apiClient.get<ApiProduct[]>("/products", {
      q: query,
      limit,
    });
    return products.map(toProduct);
  },

  async findLowStock(): Promise<Product[]> {
    return this.findInventoryAlerts();
  },

  async findOutOfStock(): Promise<Product[]> {
    const products = await this.findAll();
    return products.filter((product) => product.stock <= 0);
  },

  async findInventoryAlerts(limit?: number): Promise<Product[]> {
    const products = await apiClient.get<ApiProduct[]>("/products/alerts", {
      limit,
    });
    return products.map(toProduct);
  },

  async save(product: ProductSaveInput): Promise<Product> {
    const payload = product.id
      ? toProductUpdatePayload(product)
      : {
          ...toProductPayload(product),
          idealStock: product.idealStock,
          saleEnabled: product.saleEnabled,
          compatiblePhoneModel: product.compatiblePhoneModel,
          ...(product.sourceFilmProductId && {
            sourceFilmProductId: product.sourceFilmProductId,
            filmPriceOverrideAmountCents: product.filmPriceOverrideAmountCents,
          }),
        };
    const saved = product.id
      ? await apiClient.patch<ApiProduct>(`/products/${product.id}`, payload)
      : await apiClient.post<ApiProduct>("/products", payload);

    return toProduct(saved);
  },

  async archive(id: string): Promise<Product> {
    return this.setArchived(id, true);
  },

  async setArchived(id: string, archived: boolean): Promise<Product> {
    return toProduct(
      await apiClient.patch<ApiProduct>(`/products/${id}/archive`, {
        archived,
      }),
    );
  },

  async updateStockLevels(
    id: string,
    levels: StockLevelsUpdate,
  ): Promise<Product> {
    return toProduct(
      await apiClient.patch<ApiProduct>(`/products/${id}`, levels),
    );
  },
};
