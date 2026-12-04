import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Patch,
  Post,
  Res,
  StreamableFile,
  UseGuards,
} from "@nestjs/common";
import type { ServerResponse } from "node:http";
import {
  IssueCreditNoteDto,
  IssueInvoiceDto,
  LookupFiscalRecipientDto,
  SaveBillingSettingsDto,
  SetAutomaticBillingDto,
} from "./billing.dto";
import { fiscalDocumentPdf } from "./billing-pdf";
import { printFiscalDocument } from "./billing-print";
import { BillingService } from "./billing.service";
import { BillingOriginGuard } from "./billing-origin.guard";

@Controller("api/billing")
@UseGuards(BillingOriginGuard)
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @Get("settings")
  @Header("Cache-Control", "no-store")
  settings() {
    return this.billing.settings();
  }

  @Patch("settings")
  saveSettings(@Body() dto: SaveBillingSettingsDto) {
    return this.billing.saveSettings(dto);
  }

  @Patch("automatic")
  setAutomatic(@Body() dto: SetAutomaticBillingDto) {
    return this.billing.setAutomatic(dto);
  }

  @Post("test-connection")
  @HttpCode(200)
  testConnection() {
    return this.billing.testConnection();
  }

  @Get("recipient-conditions")
  recipientConditions() {
    return this.billing.recipientConditions();
  }

  @Post("recipient-lookup")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  lookupRecipient(@Body() dto: LookupFiscalRecipientDto) {
    return this.billing.lookupRecipient(dto);
  }

  @Get("sales/:id")
  @Header("Cache-Control", "no-store")
  forSale(@Param("id") id: string) {
    return this.billing.forSale(id);
  }

  @Post("sales/:id/invoice")
  @HttpCode(200)
  issueInvoice(@Param("id") id: string, @Body() dto: IssueInvoiceDto) {
    return this.billing.issueInvoice(id, dto);
  }

  @Post("sales/:id/credit-note")
  @HttpCode(200)
  issueCreditNote(@Param("id") id: string, @Body() dto: IssueCreditNoteDto) {
    return this.billing.issueCreditNote(id, dto);
  }

  @Post("documents/:id/reconcile")
  @HttpCode(200)
  reconcile(@Param("id") id: string) {
    return this.billing.reconcile(id);
  }

  @Get("documents/:id/pdf")
  @Header("Cache-Control", "no-store")
  @Header("X-Content-Type-Options", "nosniff")
  async pdf(@Param("id") id: string) {
    const { filename, content } = await fiscalDocumentPdf(
      await this.billing.authorizedDocument(id),
    );
    return new StreamableFile(content, {
      type: "application/pdf",
      disposition: `attachment; filename="${filename}"`,
    });
  }

  @Get("documents/:id/print")
  @Header("Cache-Control", "no-store")
  @Header("Content-Type", "text/html; charset=utf-8")
  @Header("X-Content-Type-Options", "nosniff")
  async print(
    @Param("id") id: string,
    @Res({ passthrough: true }) response: ServerResponse,
  ) {
    const { html, nonce } = await printFiscalDocument(
      await this.billing.authorizedDocument(id),
    );
    response.setHeader(
      "Content-Security-Policy",
      `default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; frame-ancestors 'none'; base-uri 'none'`,
    );
    return html;
  }
}
