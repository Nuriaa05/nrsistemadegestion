import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";

import { appConfig } from "./config/app.config";
import { HealthController } from "./health.controller";
import { BackupsModule } from "./modules/backups/backups.module";
import { BillingModule } from "./modules/billing/billing.module";
import { CatalogModule } from "./modules/catalog/catalog.module";
import { CashSessionsModule } from "./modules/cash-sessions/cash-sessions.module";
import { CombosModule } from "./modules/combos/combos.module";
import { CollectionsModule } from "./modules/collections/collections.module";
import { CouponsModule } from "./modules/coupons/coupons.module";
import { HistoryModule } from "./modules/history/history.module";
import { OnlineAccessModule } from "./modules/online-access/online-access.module";
import { ProductsModule } from "./modules/products/products.module";
import { PurchasesModule } from "./modules/purchases/purchases.module";
import { ReportsModule } from "./modules/reports/reports.module";
import { PriceListsModule } from "./modules/price-lists/price-lists.module";
import { SalesOrdersModule } from "./modules/sales-orders/sales-orders.module";
import { SalesModule } from "./modules/sales/sales.module";
import { SalesController } from "./modules/sales/sales.controller";
import { SettingsModule } from "./modules/settings/settings.module";
import { StockModule } from "./modules/stock/stock.module";
import { SuppliersModule } from "./modules/suppliers/suppliers.module";
import { SupplierPayablesModule } from "./modules/supplier-payables/supplier-payables.module";
import { BaseDataService } from "./base-data.service";
import { PrismaModule } from "./prisma/prisma.module";
import { StartupChecksService } from "./startup-checks.service";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [appConfig],
    }),
    BackupsModule,
    BillingModule,
    CatalogModule,
    CashSessionsModule,
    CombosModule,
    CollectionsModule,
    CouponsModule,
    HistoryModule,
    OnlineAccessModule,
    PrismaModule,
    ProductsModule,
    PurchasesModule,
    ReportsModule,
    SalesModule,
    SalesOrdersModule,
    PriceListsModule,
    SuppliersModule,
    SupplierPayablesModule,
    SettingsModule,
    StockModule,
  ],
  controllers: [HealthController, SalesController],
  providers: [StartupChecksService, BaseDataService],
})
export class AppModule {}
