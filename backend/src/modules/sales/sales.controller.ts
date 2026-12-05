import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import type { IncomingMessage } from "node:http";

import { BillingOriginGuard } from "../billing/billing-origin.guard";
import { BillingService } from "../billing/billing.service";
import {
  CancelSaleDto,
  CreateSaleDto,
  ListSalesQueryDto,
  QuoteSaleDto,
} from "./dto/sale.dto";
import { SalesService } from "./sales.service";

@Controller("api/sales")
export class SalesController {
  constructor(
    private readonly salesService: SalesService,
    private readonly billing: BillingService,
    private readonly fiscalOrigin: BillingOriginGuard,
  ) {}

  @Get()
  findAll(@Query() query: ListSalesQueryDto) {
    return this.salesService.findAll(query);
  }

  @Get("cuts")
  findCuts(@Query("from") from?: string, @Query("to") to?: string) {
    return this.salesService.findCuts(from, to);
  }

  @Get(":id/receipt")
  getReceipt(@Param("id") id: string) {
    return this.salesService.getReceiptData(id);
  }

  @Post("quote")
  @HttpCode(200)
  quote(@Body() dto: QuoteSaleDto) {
    return this.salesService.quote(dto);
  }

  @Get(":id")
  findById(@Param("id") id: string) {
    return this.salesService.findById(id);
  }

  @Post()
  async create(@Body() dto: CreateSaleDto, @Req() request: IncomingMessage) {
    const { sale, created } = await this.salesService.createWithOutcome(dto);
    if (!created || dto.reviewInvoice === true) return sale;
    try {
      this.fiscalOrigin.assertAllowed(request);
    } catch {
      return sale;
    }
    const result = await this.billing.issueAutomatic(sale);
    if (!result) return sale;
    const { document, ...automaticBilling } = result;
    return {
      ...sale,
      automaticBilling,
      fiscalDocuments: document
        ? [...sale.fiscalDocuments, document]
        : sale.fiscalDocuments,
    };
  }

  @Patch(":id/deliver")
  deliver(@Param("id") id: string) {
    return this.salesService.deliver(id);
  }

  @Post(":id/cancel")
  @HttpCode(200)
  cancel(@Param("id") id: string, @Body() dto: CancelSaleDto) {
    return this.salesService.cancel(id, dto);
  }
}
