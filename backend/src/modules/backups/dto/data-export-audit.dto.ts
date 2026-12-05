import { IsIn, IsInt, Max, Min } from "class-validator";

// Sections whose files are assembled from data already returned to the browser.
const browserSections = [
  "products",
  "stock",
  "stock-summary",
  "stock-below-minimum",
  "sales",
  "sale-items",
  "combos",
  "combo-items",
  "purchases",
  "purchase-items",
  "suppliers",
  "stock-movements",
  "history",
  "categories",
  "payment-methods",
  "coupons",
  "settings",
  "customers",
  "customer-installments",
  "card-settlements",
  "refund-sources",
  "supplier-payables",
  "supplier-payments",
  "supplier-refunds",
  "price-lists",
  "price-list-tiers",
  "price-list-prices",
  "report-sales-summary",
  "report-sales-by-product",
  "report-film-pack-consumption",
  "report-gross-profit",
  "report-sale-profits",
];

export class DataExportAuditDto {
  @IsIn(browserSections)
  section!: string;

  @IsInt()
  @Min(0)
  @Max(2_147_483_647)
  rowCount!: number;
}
