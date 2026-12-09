import { Module } from "@nestjs/common";

import { DomainModule } from "../../domain/domain.module";
import { PrismaModule } from "../../prisma/prisma.module";
import { BackupsModule } from "../backups/backups.module";
import { ProductsController } from "./products.controller";
import { ProductsService } from "./products.service";
import { ProductImportService } from "./product-import.service";

@Module({
  imports: [PrismaModule, DomainModule, BackupsModule],
  controllers: [ProductsController],
  providers: [ProductsService, ProductImportService],
  exports: [ProductsService],
})
export class ProductsModule {}
