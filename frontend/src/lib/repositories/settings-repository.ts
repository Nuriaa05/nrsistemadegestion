import { apiClient } from "@/lib/api-client";
import type {
  CategorySetting,
  LocalSettings,
  PaymentCardPlanSetting,
  PaymentCardSetting,
  PaymentMethodSetting,
  SubcategorySetting,
} from "@/lib/contracts";

type ApiSettings = {
  wholesaleEnabled?: boolean;
  business: LocalSettings["business"];
  receipt: LocalSettings["receipt"];
  defaultMarginPct?: number;
  defaultMargin: number;
  comboTicketMode?: LocalSettings["comboTicketMode"];
  categories: Array<CategorySetting & { active?: boolean }>;
  paymentMethods: ApiPaymentMethod[];
  paymentCards?: PaymentCardSetting[];
};

type ApiPaymentMethod = Omit<
  PaymentMethodSetting,
  "surchargeBasisPoints" | "cashHandling"
> & {
  surchargeBasisPoints?: number;
  cashHandling?: boolean;
};

export type CategoryUpdateInput = Partial<Pick<CategorySetting, "name">> & {
  active?: boolean;
};

export type PaymentMethodUpdateInput = Partial<
  Pick<
    PaymentMethodSetting,
    | "name"
    | "enabled"
    | "surchargeBasisPoints"
    | "commissionBasisPoints"
    | "cashHandling"
    | "supportsInstallments"
    | "collectionEligible"
  >
>;

function toPaymentMethod(method: ApiPaymentMethod): PaymentMethodSetting {
  return {
    id: method.id,
    name: method.name,
    enabled: method.enabled,
    surchargeBasisPoints: method.surchargeBasisPoints ?? 0,
    commissionBasisPoints: method.commissionBasisPoints ?? 0,
    cashHandling: method.cashHandling ?? false,
    supportsInstallments: method.supportsInstallments ?? false,
    collectionEligible: method.collectionEligible ?? false,
  };
}

function toSettings(settings: ApiSettings): LocalSettings {
  return {
    wholesaleEnabled: settings.wholesaleEnabled === true,
    business: { ...settings.business },
    receipt: { ...settings.receipt },
    defaultMargin: settings.defaultMarginPct ?? settings.defaultMargin,
    comboTicketMode: settings.comboTicketMode ?? "ComboLine",
    categories: settings.categories.map((category) => ({
      id: category.id,
      name: category.name,
      subcategories: category.subcategories,
    })),
    paymentMethods: settings.paymentMethods.map(toPaymentMethod),
    ...(settings.paymentCards ? { paymentCards: settings.paymentCards } : {}),
  };
}

export const settingsRepository = {
  async getSettings(): Promise<LocalSettings> {
    return toSettings(await apiClient.get<ApiSettings>("/settings"));
  },

  savePaymentCard(
    input: Pick<PaymentCardSetting, "name" | "enabled">,
    id?: string,
  ) {
    return id
      ? apiClient.patch<PaymentCardSetting>(
          `/settings/payment-cards/${id}`,
          input,
        )
      : apiClient.post<PaymentCardSetting>("/settings/payment-cards", input);
  },

  savePaymentCardPlan(
    cardId: string,
    input: Omit<PaymentCardPlanSetting, "id">,
    id?: string,
  ) {
    const path = `/settings/payment-cards/${cardId}/plans`;
    return id
      ? apiClient.patch<PaymentCardPlanSetting>(`${path}/${id}`, input)
      : apiClient.post<PaymentCardPlanSetting>(path, input);
  },

  async findCategories(): Promise<CategorySetting[]> {
    const categories = await apiClient.get<
      Array<CategorySetting & { active?: boolean }>
    >("/settings/categories");
    return categories.map((category) => ({
      id: category.id,
      name: category.name,
      subcategories: category.subcategories,
    }));
  },

  async createCategory(name: string): Promise<CategorySetting> {
    const category = await apiClient.post<CategorySetting>(
      "/settings/categories",
      { name },
    );
    return { id: category.id, name: category.name };
  },

  async updateCategory(
    id: string,
    input: CategoryUpdateInput,
  ): Promise<CategorySetting> {
    const category = await apiClient.patch<CategorySetting>(
      `/settings/categories/${id}`,
      input,
    );
    return { id: category.id, name: category.name };
  },

  async deleteCategory(id: string): Promise<void> {
    await apiClient.delete(`/settings/categories/${id}`);
  },

  async createSubcategory(
    categoryId: string,
    name: string,
    filmBasePriceAmountCents?: number | null,
  ) {
    return apiClient.post<SubcategorySetting>(
      `/settings/categories/${categoryId}/subcategories`,
      { name, filmBasePriceAmountCents },
    );
  },

  async updateSubcategory(
    categoryId: string,
    id: string,
    name: string,
    filmBasePriceAmountCents?: number | null,
  ) {
    return apiClient.patch<SubcategorySetting>(
      `/settings/categories/${categoryId}/subcategories/${id}`,
      { name, filmBasePriceAmountCents },
    );
  },

  async deleteSubcategory(categoryId: string, id: string): Promise<void> {
    await apiClient.delete(
      `/settings/categories/${categoryId}/subcategories/${id}`,
    );
  },

  async findPaymentMethods(): Promise<PaymentMethodSetting[]> {
    const methods = await apiClient.get<ApiPaymentMethod[]>(
      "/settings/payment-methods",
    );
    return methods.map(toPaymentMethod);
  },

  async createPaymentMethod(name: string): Promise<PaymentMethodSetting> {
    return toPaymentMethod(
      await apiClient.post<ApiPaymentMethod>("/settings/payment-methods", {
        name,
        enabled: true,
      }),
    );
  },

  async updatePaymentMethod(
    id: string,
    input: PaymentMethodUpdateInput,
  ): Promise<PaymentMethodSetting> {
    return toPaymentMethod(
      await apiClient.patch<ApiPaymentMethod>(
        `/settings/payment-methods/${id}`,
        input,
      ),
    );
  },

  async deletePaymentMethod(id: string): Promise<void> {
    await apiClient.delete(`/settings/payment-methods/${id}`);
  },

  async updateBusiness(
    business: Partial<LocalSettings["business"]>,
  ): Promise<void> {
    await apiClient.patch("/settings/business", business);
  },

  async updateReceipt(
    receipt: Partial<LocalSettings["receipt"]>,
  ): Promise<void> {
    await apiClient.patch("/settings/receipt", receipt);
  },

  async updateDefaultMargin(defaultMarginPct: number): Promise<void> {
    await apiClient.patch("/settings/default-margin", { defaultMarginPct });
  },

  async updateComboTicketMode(
    comboTicketMode: NonNullable<LocalSettings["comboTicketMode"]>,
  ): Promise<void> {
    await apiClient.patch("/settings/combo-ticket-mode", { comboTicketMode });
  },
};
