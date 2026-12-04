import { Module } from "@nestjs/common";

import { DomainModule } from "../../domain/domain.module";
import { PrismaModule } from "../../prisma/prisma.module";
import { ProductsController } from "./products.controller";
import { ProductsService } from "./products.service";
import { ProductImportService } from "./product-import.service";

@Module({
  imports: [PrismaModule, DomainModule],
  controllers: [ProductsController],
  providers: [ProductsService, ProductImportService],
  exports: [ProductsService],
})
export class ProductsModule {}
