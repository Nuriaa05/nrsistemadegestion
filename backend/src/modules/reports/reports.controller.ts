import { Controller, Get, Header, Query, Req } from "@nestjs/common";
import type { IncomingMessage } from "node:http";

import { DataExportAuditService } from "../backups/data-export-audit.service";
import { ReportsService } from "./reports.service";

@Controller("api/reports")
export class ReportsController {
  constructor(
    private readonly reportsService: ReportsService,
    private readonly exportAudit: DataExportAuditService,
  ) {}

  @Get("profit")
  getProfitReport(
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("groupBy") groupBy?: string,
  ) {
    return this.reportsService.getProfitReport(from, to, groupBy);
  }

  @Get("profit/sales")
  getProfitSales(
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("page") page?: string,
    @Query("pageSize") pageSize?: string,
  ) {
    return this.reportsService.getProfitSales(from, to, page, pageSize);
  }

  @Get("sales-by-classification")
  getSalesByClassification(
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("groupBy") groupBy?: string,
    @Query("categoryId") categoryId?: string,
    @Query("subcategoryId") subcategoryId?: string,
  ) {
    return this.reportsService.getSalesByClassification(from, to, groupBy, {
      categoryId,
      subcategoryId,
    });
  }

  @Get("dashboard")
  getDashboardSummary() {
    return this.reportsService.getDashboardSummary();
  }

  @Get("commercial")
  getCommercialSummary(@Query("from") from?: string, @Query("to") to?: string) {
    return this.reportsService.getCommercialSummary(from, to);
  }

  @Get("sales-series")
  getSalesSeries(
    @Query("period") period?: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
  ) {
    return this.reportsService.getSalesSeries(period, from, to);
  }

  @Get("units-series")
  getSoldUnitsSeries(@Query("period") period?: string) {
    return this.reportsService.getSoldUnitsSeries(period);
  }

  @Get("product-sales")
  getProductSalesReport(
    @Query("range") range?: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("sort") sort?: string,
    @Query("categoryId") categoryId?: string,
    @Query("subcategoryId") subcategoryId?: string,
  ) {
    return this.reportsService.getProductSalesReport(range, from, to, sort, {
      categoryId,
      subcategoryId,
    });
  }

  @Get("top-products")
  getTopProducts(
    @Query("range") range?: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("sort") sort?: string,
    @Query("customerId") customerId?: string,
  ) {
    return this.reportsService.getTopProducts(
      range,
      from,
      to,
      sort,
      customerId,
    );
  }

  @Get("model-rankings")
  getModelRankings(@Query("from") from?: string, @Query("to") to?: string) {
    return this.reportsService.getModelRankings(from, to);
  }

  @Get("customer-purchases")
  getCustomerPurchases(@Query("from") from?: string, @Query("to") to?: string) {
    return this.reportsService.getCustomerPurchases(from, to);
  }

  @Get("product-consumption")
  getProductConsumption(
    @Query("range") range?: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("filmPacksOnly") filmPacksOnly?: string,
  ) {
    return this.reportsService.getProductConsumption(
      range,
      from,
      to,
      filmPacksOnly === "true",
    );
  }

  @Get("sales")
  @Header("Cache-Control", "no-store")
  async getSalesExport(
    @Req() request: IncomingMessage,
    @Query("range") range?: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
  ) {
    const sales = await this.reportsService.getSalesExport(range, from, to);
    if (request.method === "GET") {
      await this.exportAudit.record("report-sales", sales.length);
    }
    return sales;
  }

  @Get("payment-methods")
  getPaymentMethodsBreakdown(
    @Query("from") from?: string,
    @Query("to") to?: string,
  ) {
    return this.reportsService.getPaymentMethodsBreakdown(from, to);
  }
}
