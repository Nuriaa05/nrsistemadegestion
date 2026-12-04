import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import type { IncomingMessage, ServerResponse } from "node:http";
import { BillingOriginGuard } from "../billing/billing-origin.guard";
import { BillingService } from "../billing/billing.service";
import {
  CancelSalesOrderDto,
  CreateSalesOrderDto,
  ListSalesOrdersDto,
  OrderPaymentDto,
  QuoteSalesOrderDto,
  UpdateSalesOrderPickupDateDto,
} from "./sales-orders.dto";
import { printSalesOrder } from "./sales-order-print";
import { SalesOrdersService } from "./sales-orders.service";

@Controller("api/sales-orders")
export class SalesOrdersController {
  constructor(
    private readonly orders: SalesOrdersService,
    private readonly billing: BillingService,
    private readonly fiscalOrigin: BillingOriginGuard,
  ) {}

  @Get()
  list(@Query() query: ListSalesOrdersDto) {
    return this.orders.list(query);
  }

  @Post("quote")
  @HttpCode(200)
  quote(@Body() dto: QuoteSalesOrderDto) {
    return this.orders.quote(dto);
  }

  @Post()
  create(@Body() dto: CreateSalesOrderDto) {
    return this.orders.create(dto);
  }

  @Patch(":id/pickup-date")
  updatePickupDate(
    @Param("id") id: string,
    @Body() dto: UpdateSalesOrderPickupDateDto,
  ) {
    return this.orders.updatePickupDate(id, dto.pickupDate);
  }

  @Post(":id/complete")
  @HttpCode(200)
  async complete(
    @Param("id") id: string,
    @Body() dto: OrderPaymentDto,
    @Req() request: IncomingMessage,
  ) {
    const { order, sale } = await this.orders.complete(id, dto);
    if (!sale) return order;
    try {
      this.fiscalOrigin.assertAllowed(request);
    } catch {
      return { ...order, sale };
    }
    const billing = await this.billing.issueAutomatic(sale);
    return { ...order, sale, automaticBilling: billing?.status };
  }

  @Post(":id/cancel")
  @HttpCode(200)
  cancel(@Param("id") id: string, @Body() dto: CancelSalesOrderDto) {
    return this.orders.cancel(id, dto);
  }

  @Post(":id/refund")
  @HttpCode(200)
  refund(@Param("id") id: string, @Body() dto: OrderPaymentDto) {
    return this.orders.refund(id, dto);
  }

  @Get(":id/receipt")
  @Header("Content-Type", "text/html; charset=utf-8")
  @Header("Cache-Control", "no-store")
  @Header("X-Content-Type-Options", "nosniff")
  async receipt(
    @Param("id") id: string,
    @Res({ passthrough: true }) response: ServerResponse,
  ) {
    const { order, business } = await this.orders.receipt(id);
    const { html, nonce } = printSalesOrder(order, business);
    response.setHeader(
      "Content-Security-Policy",
      `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; frame-ancestors 'none'; base-uri 'none'`,
    );
    return html;
  }
}
