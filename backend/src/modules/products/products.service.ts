import { InventoryLotsService } from "../../domain/inventory-lots.service";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Optional,
  NotFoundException,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";

import { BarcodeService } from "../../domain/barcode.service";
import { PrismaService } from "../../prisma/prisma.service";
import {
  ArchiveProductDto,
  CreateProductDto,
  UpdateProductDto,
} from "./dto/product.dto";

const productInclude = {
  category: true,
  subcategory: { select: { id: true, name: true } },
  supplier: true,
} satisfies Prisma.ProductInclude;

export type ProductResponse = Prisma.ProductGetPayload<{
  include: typeof productInclude;
}>;

export type FindProductsOptions = {
  includeArchived?: boolean;
  limit?: number;
  query?: string;
};

@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly barcodeService: BarcodeService,
    @Optional()
    private readonly inventoryLotsService: InventoryLotsService = new InventoryLotsService(),
  ) {}

  async findAll(options: FindProductsOptions = {}): Promise<ProductResponse[]> {
    const where: Prisma.ProductWhereInput = {};
    const query = options.query?.trim();

    if (!options.includeArchived) {
      where.archived = false;
    }

    if (query) {
      where.name = { contains: query };
    }

    return this.prisma.product.findMany({
      where,
      include: productInclude,
      orderBy: { name: "asc" },
      take: options.limit,
    });
  }

  async findById(id: string): Promise<ProductResponse> {
    const product = await this.prisma.product.findUnique({
      where: { id },
      include: productInclude,
    });

    if (!product) {
      throw new NotFoundException("Producto no encontrado.");
    }

    return product;
  }

  async findByBarcode(barcode: string): Promise<ProductResponse> {
    const normalizedBarcode = this.barcodeService.normalize(barcode);

    if (!normalizedBarcode) {
      throw new NotFoundException("Producto no encontrado.");
    }

    const product = await this.prisma.product.findFirst({
      where: { barcode: normalizedBarcode, archived: false },
      include: productInclude,
    });

    if (!product) {
      throw new NotFoundException("Producto no encontrado.");
    }

    return product;
  }

  async findInventoryAlerts(limit?: number): Promise<ProductResponse[]> {
    const products = await this.findAll({});
    const alerts = products.filter(
      (product) => product.physicalStock <= product.minStock,
    );

    return typeof limit === "number" ? alerts.slice(0, limit) : alerts;
  }

  async create(dto: CreateProductDto): Promise<ProductResponse> {
    await this.assertCategoryExists(dto.categoryId);
    await this.assertSupplierExists(dto.supplierId);

    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.assertSubcategoryBelongsToCategory(
          tx,
          dto.categoryId,
          dto.subcategoryId,
        );
        await this.barcodeService.assertAvailable(
          this.barcodeService.normalize(dto.barcode),
          { client: tx },
        );
        return this.insertProduct(tx, dto);
      });
    } catch (error) {
      this.handleKnownPrismaError(error);
      throw error;
    }
  }

  async insertProduct(
    tx: Prisma.TransactionClient,
    dto: CreateProductDto,
  ): Promise<ProductResponse> {
    const productId = randomUUID();
    const barcode = this.barcodeService.normalize(dto.barcode);

    const product = await tx.product.create({
      data: {
        id: productId,
        barcode,
        name: dto.name,
        costAmountCents: dto.costAmountCents,
        priceAmountCents: dto.priceAmountCents,
        marginPct: dto.marginPct,
        physicalStock: dto.physicalStock,
        minStock: dto.minStock,
        requiresCutModel: dto.requiresCutModel ?? false,
        compatiblePhoneModel:
          dto.compatiblePhoneModel?.trim().replace(/\s+/g, " ") || null,
        archived: false,
        category: { connect: { id: dto.categoryId } },
        subcategory: dto.subcategoryId
          ? { connect: { id: dto.subcategoryId } }
          : undefined,
        supplier: dto.supplierId
          ? { connect: { id: dto.supplierId } }
          : undefined,
      },
      include: productInclude,
    });

    if (dto.physicalStock !== 0) {
      const movement = await tx.stockMovement.create({
        data: {
          productId,
          type: "Ajuste",
          sourceType: "ProductInitialStock",
          sourceId: productId,
          physicalDelta: dto.physicalStock,
          note: "Stock inicial del producto",
        },
      });
      if (dto.physicalStock > 0)
        await this.inventoryLotsService.receive(tx, {
          productId,
          qty: dto.physicalStock,
          unitCostAmountCents: dto.costAmountCents,
          originMovementId: movement.id,
        });
    }

    return product;
  }

  async update(id: string, dto: UpdateProductDto): Promise<ProductResponse> {
    await this.assertCategoryExists(dto.categoryId);
    await this.assertSupplierExists(dto.supplierId);

    try {
      return await this.prisma.$transaction(async (tx) => {
        const current = await tx.product.findUnique({
          where: { id },
          select: { categoryId: true },
        });
        if (!current) {
          throw new NotFoundException("Producto no encontrado.");
        }

        const categoryId = dto.categoryId ?? current.categoryId;
        const subcategoryId =
          dto.subcategoryId === undefined && categoryId !== current.categoryId
            ? null
            : dto.subcategoryId;
        await this.assertSubcategoryBelongsToCategory(
          tx,
          categoryId,
          subcategoryId,
        );

        const barcode =
          dto.barcode === undefined
            ? undefined
            : this.barcodeService.normalize(dto.barcode);

        if (barcode !== undefined) {
          await this.barcodeService.assertAvailable(barcode, {
            client: tx,
            excludeProductId: id,
          });
        }

        return tx.product.update({
          where: { id },
          data: {
            barcode,
            name: dto.name,
            costAmountCents: dto.costAmountCents,
            priceAmountCents: dto.priceAmountCents,
            marginPct: dto.marginPct,
            minStock: dto.minStock,
            requiresCutModel: dto.requiresCutModel ?? undefined,
            compatiblePhoneModel:
              dto.compatiblePhoneModel === undefined
                ? undefined
                : dto.compatiblePhoneModel?.trim().replace(/\s+/g, " ") || null,
            category: dto.categoryId
              ? { connect: { id: dto.categoryId } }
              : undefined,
            subcategory:
              subcategoryId === null
                ? { disconnect: true }
                : subcategoryId
                  ? { connect: { id: subcategoryId } }
                  : undefined,
            supplier:
              dto.supplierId === null
                ? { disconnect: true }
                : dto.supplierId
                  ? { connect: { id: dto.supplierId } }
                  : undefined,
          },
          include: productInclude,
        });
      });
    } catch (error) {
      this.handleKnownPrismaError(error);
      throw error;
    }
  }

  async archive(id: string): Promise<ProductResponse> {
    return this.setArchived(id, { archived: true });
  }

  async setArchived(
    id: string,
    dto: ArchiveProductDto,
  ): Promise<ProductResponse> {
    await this.findById(id);

    return this.prisma.product.update({
      where: { id },
      data: { archived: dto.archived },
      include: productInclude,
    });
  }

  private async assertCategoryExists(categoryId?: string): Promise<void> {
    if (!categoryId) {
      return;
    }

    const category = await this.prisma.category.findUnique({
      where: { id: categoryId },
      select: { id: true },
    });

    if (!category) {
      throw new BadRequestException("La categoría indicada no existe.");
    }
  }

  private async assertSubcategoryBelongsToCategory(
    client: Prisma.TransactionClient,
    categoryId: string,
    subcategoryId?: string | null,
  ): Promise<void> {
    if (!subcategoryId) return;

    const subcategory = await client.subcategory.findUnique({
      where: { id: subcategoryId, categoryId },
      select: { id: true },
    });
    if (!subcategory) {
      throw new BadRequestException(
        "La subcategoría indicada no pertenece a la categoría del producto.",
      );
    }
  }

  private async assertSupplierExists(
    supplierId?: string | null,
  ): Promise<void> {
    if (!supplierId) {
      return;
    }

    const supplier = await this.prisma.supplier.findUnique({
      where: { id: supplierId },
      select: { id: true },
    });

    if (!supplier) {
      throw new BadRequestException("El proveedor indicado no existe.");
    }
  }

  private handleKnownPrismaError(error: unknown): void {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") {
        throw new ConflictException("Ya existe un producto con esos datos.");
      }
    }
  }
}
