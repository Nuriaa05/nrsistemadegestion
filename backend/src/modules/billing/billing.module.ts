import { Module } from "@nestjs/common";
import { PrismaModule } from "../../prisma/prisma.module";
import { SalesModule } from "../sales/sales.module";
import { ArcaClient } from "./arca-client";
import { BillingController } from "./billing.controller";
import { BillingCredentials } from "./billing-credentials";
import { BillingService } from "./billing.service";
import { BillingOriginGuard } from "./billing-origin.guard";

@Module({
  imports: [PrismaModule, SalesModule],
  controllers: [BillingController],
  exports: [BillingService, BillingOriginGuard],
  providers: [
    BillingService,
    BillingCredentials,
    ArcaClient,
    BillingOriginGuard,
  ],
})
export class BillingModule {}
