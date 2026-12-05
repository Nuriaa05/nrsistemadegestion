import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import { DataExportAuditService } from "./data-export-audit.service";
import { DataExportsService } from "./data-exports.service";
import { DataExportAuditDto } from "./dto/data-export-audit.dto";

@Controller("api/data-exports")
export class DataExportsController {
  constructor(
    private readonly exports: DataExportsService,
    private readonly auditService: DataExportAuditService,
  ) {}

  @Get("audit")
  @Header("Cache-Control", "no-store")
  audit(@Query("before", new ParseIntPipe({ optional: true })) before?: number) {
    return this.auditService.list(before);
  }

  @Post("audit")
  @HttpCode(204)
  async record(@Body() dto: DataExportAuditDto) {
    await this.auditService.record(dto.section, dto.rowCount);
  }

  @Get(":section")
  @Header("Cache-Control", "no-store")
  async rows(@Param("section") section: string, @Req() request: IncomingMessage) {
    const rows = await this.exports.rows(section);
    if (request.method === "GET") {
      await this.auditService.record(section, rows.length - 1);
    }
    return rows;
  }
}
