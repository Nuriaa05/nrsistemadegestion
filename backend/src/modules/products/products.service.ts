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
import {
  catalogBasePrice,
  catalogSaleEnabled,
  filmPackSelect,
  pricedSubcategorySelect,
  serializePricedSubcategory,
} from "./film-pricing";

const productInclude = {
  category: true,
  subcategory: { select: pricedSubcategorySelect },
  filmPack: { select: filmPackSelect },
  supplier: true,
} satisfies Prisma.ProductInclude;

type ProductRecord = Prisma.ProductGetPayload<{
  include: typeof productInclude;
}>;
export type ProductResponse = Omit<ProductRecord, "subcategory"> & {
  configuredSaleEnabled: boolean;
  subcategory: ReturnType<typeof serializePricedSubcategory> | null;
};

function serializeProduct(product: ProductRecord): ProductResponse {
  return {
    ...product,
    subcategory: product.subcategory
      ? serializePricedSubcategory(product.subcategory)
      : null,
    configuredSaleEnabled: product.saleEnabled,
    saleEnabled: catalogSaleEnabled(product),
    priceAmountCents: catalogBasePrice(product),
  };
}

export type FindProductsOptions = {
  includeArchived?: boolean;
  limit?: number;
  query?: string;
};

export function getProductSaleEnableError(
  product: Pick<
    ProductRecord,
    "filmPackId" | "isFilmPack" | "duxProductType" | "saleEnabled"
  >,
  priceAmountCents: number,
): string | undefined {
  if (!product.filmPackId && !product.saleEnabled && priceAmountCents <= 0)
    return "Ingresá un precio para habilitar la venta.";
  if (
    !product.filmPackId &&
    product.duxProductType &&
    product.duxProductType !== "SIMPLE"
  )
    return "La ficha importada requiere definir sus componentes.";
  if (product.isFilmPack)
    return "Los packs de láminas se usan como insumos de stock.";
}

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
      where.OR = [
        { name: { contains: query } },
        { barcode: { contains: query } },
        { compatiblePhoneModel: { contains: query } },
      ];
    }

    const products = await this.prisma.product.findMany({
      where,
      include: productInclude,
      orderBy: { name: "asc" },
      take: options.limit,
    });
    return products.map(serializeProduct);
  }

  async findById(id: string): Promise<ProductResponse> {
    const product = await this.prisma.product.findUnique({
      where: { id },
      include: productInclude,
    });

    if (!product) {
      throw new NotFoundException("Producto no encontrado.");
    }

    return serializeProduct(product);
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

    return serializeProduct(product);
  }

  async findInventoryAlerts(limit?: number): Promise<ProductResponse[]> {
    const products = await this.findAll({});
    const alerts = products.filter(
      (product) => !product.filmPackId && product.physicalStock <= product.minStock,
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
        const source = dto.sourceFilmProductId
          ? await tx.product.findUnique({
              where: { id: dto.sourceFilmProductId },
              select: { filmPack: { select: filmPackSelect } },
            })
          : null;
        const pack = source?.filmPack;
        if (dto.sourceFilmProductId && (!pack?.isFilmPack || pack.archived))
          throw new BadRequestException(
            "Elegí una lámina vinculada a un pack activo.",
          );
        return this.insertProduct(tx, dto, pack?.id);
      });
    } catch (error) {
      this.handleKnownPrismaError(error);
      throw error;
    }
  }

  async insertProduct(
    tx: Prisma.TransactionClient,
    dto: CreateProductDto,
    filmPackId?: string,
  ): Promise<ProductResponse> {
    const barcode = this.barcodeService.normalize(dto.barcode);
    if (!barcode)
      throw new BadRequestException("Ingresá un código para el producto.");
    const compatiblePhoneModel =
      dto.compatiblePhoneModel?.trim().replace(/\s+/g, " ") || null;
    if (filmPackId && !compatiblePhoneModel)
      throw new BadRequestException("Ingresá el modelo de celular.");
    if (filmPackId && dto.physicalStock !== 0)
      throw new BadRequestException("El stock de la lámina se toma del pack.");
    if (!filmPackId && dto.filmPriceOverrideAmountCents != null)
      throw new BadRequestException(
        "El precio por modelo se aplica a láminas con pack.",
      );

    const productId = randomUUID();
    const product = await tx.product.create({
      data: {
        id: productId,
        barcode,
        name: dto.name,
        description: dto.description?.trim() || null,
        costAmountCents: dto.costAmountCents,
        priceAmountCents: dto.priceAmountCents,
        marginPct: dto.marginPct,
        physicalStock: dto.physicalStock,
        minStock: dto.minStock,
        idealStock: dto.idealStock,
        saleEnabled: dto.saleEnabled ?? true,
        requiresCutModel: !!filmPackId || (dto.requiresCutModel ?? false),
        compatiblePhoneModel,
        ...(filmPackId && {
          filmPack: { connect: { id: filmPackId } },
          filmPriceOverrideAmountCents: dto.filmPriceOverrideAmountCents,
        }),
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

    return serializeProduct(product);
  }

  async update(id: string, dto: UpdateProductDto): Promise<ProductResponse> {
    await this.assertCategoryExists(dto.categoryId);
    await this.assertSupplierExists(dto.supplierId);

    try {
      return await this.prisma.$transaction(async (tx) => {
        const current = await tx.product.findUnique({
          where: { id },
          select: {
            categoryId: true,
            priceAmountCents: true,
            saleEnabled: true,
            duxProductType: true,
            filmPackId: true,
            isFilmPack: true,
          },
        });
        if (!current) {
          throw new NotFoundException("Producto no encontrado.");
        }
        if (dto.saleEnabled === true) {
          const issue = getProductSaleEnableError(
            current,
            dto.priceAmountCents ?? current.priceAmountCents,
          );
          if (issue) throw new BadRequestException(issue);
        }
        if (!current.filmPackId && dto.filmPriceOverrideAmountCents != null)
          throw new BadRequestException("El precio por modelo se aplica a láminas con pack.");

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

        const updated = await tx.product.update({
          where: { id },
          data: {
            barcode,
            name: dto.name,
            description:
              dto.description === undefined ? undefined : dto.description?.trim() || null,
            saleEnabled: dto.saleEnabled,
            costAmountCents: dto.costAmountCents,
            priceAmountCents: current.filmPackId ? undefined : dto.priceAmountCents,
            filmPriceOverrideAmountCents: current.filmPackId
              ? dto.filmPriceOverrideAmountCents
              : undefined,
            marginPct: dto.marginPct,
            minStock: dto.minStock,
            idealStock: dto.idealStock,
            requiresCutModel: current.filmPackId ? undefined : dto.requiresCutModel ?? undefined,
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
        return serializeProduct(updated);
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

    const product = await this.prisma.product.update({
      where: { id },
      data: { archived: dto.archived },
      include: productInclude,
    });
    return serializeProduct(product);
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
      throw new BadRequestException("El rubro indicado no existe.");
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
        "El subrubro indicado no pertenece al rubro del producto.",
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
