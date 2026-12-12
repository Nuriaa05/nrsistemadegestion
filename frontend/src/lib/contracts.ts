import type { PricingSnapshot } from "@/lib/price-lists";
import type {
  PurchaseFinance,
  SupplierPayable,
  InventoryValuation,
} from "@/lib/supplier-credit";
import type { PaymentTerms, SaleFinance } from "@/lib/collections";
import type { SupplierDetails } from "@/lib/supplier-details";
export type Category = string;

export type PaymentMethodName = string;
export type CouponDiscountType = "Percentage" | "FixedAmount";

export interface CouponSetting {
  id: string;
  code: string;
  discountType: CouponDiscountType;
  discountBasisPoints: number | null;
  discountAmount: number | null;
  enabled: boolean;
}

export interface SaleQuote {
  pricing?: PricingSnapshot;
  finance?: SaleFinance;
  subtotal: number;
  discount: number;
  net: number;
  surchargeBasisPoints: number;
  surcharge: number;
  paymentCommissionBasisPoints?: number;
  paymentCommissionAmountCents?: number;
  total: number;
  couponId?: string;
  couponCode?: string;
  couponType?: CouponDiscountType;
  couponBasisPoints?: number;
  couponValue?: number;
  cashReceived: number | null;
  change: number | null;
  cashShortfall: number;
}

export interface Product extends Partial<InventoryValuation> {
  itemType: "Product";
  id: string;
  barcode: string;
  name: string;
  description?: string | null;
  duxProductType?: string | null;
  duxStockable?: boolean | null;
  duxAllowsNegativeStock?: boolean | null;
  categoryId?: string;
  category: Category;
  subcategoryId?: string | null;
  subcategory?: string;
  supplierId: string;
  cost: number;
  marginPct: number;
  price: number;
  stock: number;
  reservedStock?: number;
  availableStock?: number;
  hasStockAlert?: boolean;
  minStock: number;
  idealStock?: number | null;
  requiresCutModel?: boolean;
  saleEnabled?: boolean;
  configuredSaleEnabled?: boolean;
  compatiblePhoneModel?: string | null;
  isFilmPack?: boolean;
  filmPackId?: string | null;
  filmPack?: { id: string; name: string; archived: boolean } | null;
  filmPriceOverrideAmountCents?: number | null;
  archived?: boolean;
}

export interface ComboItem {
  productId: string;
  productName: string;
  barcode: string;
  qty: number;
  stock?: number;
  availableStock?: number;
}

export interface Combo {
  itemType: "Combo";
  id: string;
  barcode: string;
  name: string;
  price: number;
  productsTotal: number;
  discount: number;
  archived?: boolean;
  items: ComboItem[];
}

export type SaleCatalogItem = Product | Combo;

export interface Supplier extends SupplierDetails {
  id: string;
  name: string;
  phone: string;
  email: string;
  lastPurchase: string;
  active: boolean;
  notes?: string;
  duxId?: string;
  createdAt?: string;
}

export type DeliveryStatus = "Pendiente" | "Entregado";
export type SaleStatus = "Confirmada" | "Anulada";
export type SaleCutModel = { model: string; qty: number };
export type SaleCutCount = {
  productId: string | null;
  productName: string;
  model: string;
  sold: number;
  discarded: number;
  revenueAmountCents: number;
};

export interface Sale {
  fiscalDocuments?: { type: number; status: string; environment: string }[];
  automaticBilling?: import("./billing").AutomaticBillingResult;
  pricingSnapshot?: PricingSnapshot | null;
  customerId?: string;
  paymentTerms?: PaymentTerms | null;
  finance?: SaleFinance;
  id: string;
  number: string;
  date: string;
  customerName?: string;
  customerPhone?: string;
  items: {
    itemType?: "Product" | "Combo";
    productId: string | null;
    comboId?: string | null;
    name: string;
    qty: number;
    price: number;
    comboDiscount?: number;
    cutModels?: SaleCutModel[];
    components?: ComboItem[];
  }[];
  couponId?: string;
  couponCode?: string;
  couponType?: CouponDiscountType;
  couponBasisPoints?: number;
  couponValue?: number;
  subtotal?: number;
  discount?: number;
  net?: number;
  surchargeBasisPoints?: number;
  surcharge?: number;
  paymentCommissionBasisPoints?: number;
  paymentCommissionAmountCents?: number;
  cashReceived?: number;
  change?: number;
  total: number;
  payment: PaymentMethodName;
  delivery: DeliveryStatus;
  status: SaleStatus;
  cancelReason?: string;
}

export type PurchaseStatus = "Pendiente" | "Registrada" | "Anulada";

export interface Purchase extends Partial<PurchaseFinance> {
  payable?: SupplierPayable | null;
  id: string;
  supplierId: string;
  date: string;
  documentNumber?: string | null;
  items: {
    productId: string;
    code?: string;
    name: string;
    qty: number;
    cost: number;
  }[];
  total: number;
  status?: PurchaseStatus;
  cancelReason?: string;
}

export interface StockMovement {
  canReverse?: boolean;
  id: string;
  date: string;
  productId: string;
  productName: string;
  type: "Venta" | "Compra" | "Ajuste" | "Reverso" | "Clasificacion";
  qty: number;
  sourceType?: string;
  sourceId?: string;
  note?: string;
  reversed?: boolean;
  reversalOf?: string;
}

export interface BusinessSettings {
  name: string;
  address: string;
  cuit: string;
  phone: string;
}

export interface ReceiptSettings {
  header: string;
  footer: string;
}

export interface CategorySetting {
  id: string;
  name: string;
  subcategories?: SubcategorySetting[];
}

export interface SubcategorySetting {
  id: string;
  name: string;
  filmBasePriceAmountCents?: number | null;
}

export interface PaymentMethodSetting {
  supportsInstallments?: boolean;
  collectionEligible?: boolean;
  id: string;
  name: string;
  enabled: boolean;
  surchargeBasisPoints: number;
  commissionBasisPoints?: number;
  cashHandling: boolean;
}

export type PaymentCardPlanSetting = {
  id: string;
  installmentCount: number;
  surchargeBasisPoints: number;
  commissionBasisPoints: number;
  enabled: boolean;
};

export type PaymentCardSetting = {
  id: string;
  name: string;
  enabled: boolean;
  plans: PaymentCardPlanSetting[];
};

export interface LocalSettings {
  wholesaleEnabled?: boolean;
  business: BusinessSettings;
  receipt: ReceiptSettings;
  defaultMargin: number;
  comboTicketMode?: "ComboLine" | "ComboWithComponents";
  categories: CategorySetting[];
  paymentMethods: PaymentMethodSetting[];
  paymentCards?: PaymentCardSetting[];
}
