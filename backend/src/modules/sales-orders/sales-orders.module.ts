import { Module } from "@nestjs/common";
import { DomainModule } from "../../domain/domain.module";
import { PrismaModule } from "../../prisma/prisma.module";
import { BillingModule } from "../billing/billing.module";
import { PriceListsModule } from "../price-lists/price-lists.module";
import { SalesModule } from "../sales/sales.module";
import { SalesOrdersController } from "./sales-orders.controller";
import { SalesOrdersService } from "./sales-orders.service";

@Module({
  imports: [
    PrismaModule,
    DomainModule,
    SalesModule,
    BillingModule,
    PriceListsModule,
  ],
  controllers: [SalesOrdersController],
  providers: [SalesOrdersService],
})
export class SalesOrdersModule {}
