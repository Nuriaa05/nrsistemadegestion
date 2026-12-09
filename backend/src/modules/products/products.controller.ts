import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Patch,
  PayloadTooLargeException,
  Post,
  Query,
  Req,
  StreamableFile,
} from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import { DataExportAuditService } from "../backups/data-export-audit.service";

import {
  ArchiveProductDto,
  CreateProductDto,
  UpdateProductDto,
} from "./dto/product.dto";
import { ProductsService } from "./products.service";
import { ProductImportService } from "./product-import.service";
import {
  MAX_PRODUCT_WORKBOOK_BYTES,
  PRODUCT_WORKBOOK_MIME,
  writeProductWorkbook,
} from "./product-workbook";

const toBoolean = (value: string | undefined): boolean =>
  value === "true" || value === "1";

const toOptionalLimit = (value: string | undefined): number | undefined => {
  if (value === undefined) {
    return undefined;
  }

  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new BadRequestException("El limite debe ser un entero positivo.");
  }

  return parsed;
};

@Controller("api/products")
export class ProductsController {
  constructor(
    private readonly productsService: ProductsService,
    private readonly productImport: ProductImportService,
    private readonly exportAudit: DataExportAuditService,
  ) {}

  @Get("import/template")
  @Header("Cache-Control", "no-store")
  async downloadImportTemplate() {
    const products = await this.productsService.findAll();
    const workbook = await writeProductWorkbook(products);
    await this.exportAudit.record("products", products.length);
    return new StreamableFile(workbook, {
      type: PRODUCT_WORKBOOK_MIME,
      disposition: 'attachment; filename="plantilla-productos.xlsx"',
      length: workbook.length,
    });
  }

  @Post("import/preview")
  @HttpCode(200)
  async previewImport(@Req() request: IncomingMessage) {
    return this.productImport.preview(await readWorkbookUpload(request));
  }

  @Post("import/confirm")
  async confirmImport(
    @Req() request: IncomingMessage,
    @Query("fingerprint") fingerprint?: string,
  ) {
    return this.productImport.confirm(
      await readWorkbookUpload(request),
      fingerprint,
    );
  }

  @Get()
  findAll(
    @Query("includeArchived") includeArchived?: string,
    @Query("q") query?: string,
    @Query("limit") limit?: string,
  ) {
    return this.productsService.findAll({
      includeArchived: toBoolean(includeArchived),
      query,
      limit: toOptionalLimit(limit),
    });
  }

  @Get("alerts")
  findAlerts(@Query("limit") limit?: string) {
    return this.productsService.findInventoryAlerts(toOptionalLimit(limit));
  }

  @Get("barcode/:barcode")
  findByBarcode(@Param("barcode") barcode: string) {
    return this.productsService.findByBarcode(barcode);
  }

  @Get(":id")
  findById(@Param("id") id: string) {
    return this.productsService.findById(id);
  }

  @Post()
  create(@Body() dto: CreateProductDto) {
    return this.productsService.create(dto);
  }

  @Patch(":id")
  update(@Param("id") id: string, @Body() dto: UpdateProductDto) {
    return this.productsService.update(id, dto);
  }

  @Patch(":id/archive")
  archive(@Param("id") id: string, @Body() dto: ArchiveProductDto) {
    return this.productsService.setArchived(id, dto);
  }
}

async function readWorkbookUpload(request: IncomingMessage): Promise<Buffer> {
  if (
    request.headers["content-type"]?.split(";")[0] !== PRODUCT_WORKBOOK_MIME
  ) {
    request.resume();
    throw new BadRequestException("Seleccioná un archivo de Excel (.xlsx).");
  }
  if (Number(request.headers["content-length"]) > MAX_PRODUCT_WORKBOOK_BYTES) {
    request.resume();
    throw new PayloadTooLargeException(
      "La planilla no puede superar los 2 MB.",
    );
  }
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    length += bytes.length;
    if (length > MAX_PRODUCT_WORKBOOK_BYTES) {
      request.resume();
      throw new PayloadTooLargeException(
        "La planilla no puede superar los 2 MB.",
      );
    }
    chunks.push(bytes);
  }
  return Buffer.concat(chunks, length);
}
