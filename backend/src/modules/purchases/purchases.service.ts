import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";

import { StockRulesService } from "../../domain/stock-rules.service";
import { InventoryLotsService } from "../../domain/inventory-lots.service";
import { PrismaService } from "../../prisma/prisma.service";
import { SupplierPayablesService } from "../supplier-payables/supplier-payables.service";
import { money, validateBusinessDate } from "../collections/finance-rules";
import {
  CancelPurchaseDto,
  CreatePurchaseDto,
  CreatePurchaseItemDto,
  UpdatePurchaseDto,
} from "./dto/purchase.dto";
import { resolvePurchaseDate } from "./purchase-date";

const purchaseInclude = {
  supplier: true,
  items: {
    orderBy: { productName: "asc" },
    include: {
      product: { select: { barcode: true, archived: true, filmPackId: true } },
    },
  },
  payable: { include: { supplier: true, payments: true, refunds: true } },
} satisfies Prisma.PurchaseInclude;

type PurchaseWithRelations = Prisma.PurchaseGetPayload<{
  include: typeof purchaseInclude;
}>;

type AggregatedPurchaseItem = {
  productId: string;
  qty: number;
  unitCostAmountCents: number;
};

type ProductForPurchase = {
  id: string;
  name: string;
  physicalStock: number;
  archived: boolean;
};

export type PurchaseResponse = {
  id: string;
  supplierId: string;
  supplier: {
    id: string;
    name: string;
  };
  date: string;
  documentNumber: string | null;
  status: string;
  items: Array<{
    id: string;
    productId: string;
    code: string | null;
    productName: string;
    name: string;
    qty: number;
    unitCostAmountCents: number;
    lineTotalAmountCents: number;
  }>;
  totalAmountCents: number;
  cancelReason: string | null;
  cancelledAt: string | null;
  paymentCondition: string;
  dueDate: string | null;
  paymentDate: string | null;
  paymentMethod: string | null;
  paymentReference: string | null;
  payable: ReturnType<SupplierPayablesService["serialize"]> | null;
};

@Injectable()
export class PurchasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stockRulesService: StockRulesService,
    @Optional()
    private readonly inventoryLotsService: InventoryLotsService = new InventoryLotsService(),
    @Optional()
    private readonly supplierPayablesService: SupplierPayablesService = new SupplierPayablesService(
      prisma,
    ),
  ) {}

  async findAll(): Promise<PurchaseResponse[]> {
    const purchases = await this.prisma.purchase.findMany({
      include: purchaseInclude,
      orderBy: { date: "desc" },
    });

    return purchases.map((purchase) => this.serializePurchase(purchase));
  }

  async findById(id: string): Promise<PurchaseResponse> {
    const purchase = await this.prisma.purchase.findUnique({
      where: { id },
      include: purchaseInclude,
    });

    if (!purchase) {
      throw new NotFoundException("Compra no encontrada.");
    }

    return this.serializePurchase(purchase);
  }

  async create(dto: CreatePurchaseDto): Promise<PurchaseResponse> {
    return this.prisma.$transaction(async (tx) => {
      const tracked = dto.paymentCondition !== undefined;
      if (
        !tracked &&
        [
          dto.dueDate,
          dto.paymentDate,
          dto.paymentMethod,
          dto.paymentReference,
        ].some((field) => field != null)
      ) {
        throw new BadRequestException(
          "Indicá la condición de pago de la compra.",
        );
      }
      if (tracked) {
        const previous = await this.supplierPayablesService.previousOperation(
          tx,
          dto.operationId ?? "",
          "SupplierPurchase",
          dto,
        );
        if (previous)
          return this.serializePurchase(
            await this.loadPurchaseInTransaction(tx, previous.resultId),
          );
      }
      const items = this.aggregateItems(dto.items);
      await this.assertSupplierAvailable(tx, dto.supplierId);
      const products = await this.loadProductsForPurchase(tx, items);
      const totalAmountCents = this.calculateTotalAmountCents(items);

      const purchase = await tx.purchase.create({
        data: {
          supplierId: dto.supplierId,
          date: resolvePurchaseDate(dto.date),
          documentNumber: dto.documentNumber?.trim() || null,
          status: dto.status,
          totalAmountCents,
          ...this.financeData(dto),
          items: {
            create: this.toPurchaseItemCreates(items, products),
          },
        },
        include: purchaseInclude,
      });

      if (dto.status === "Registrada") {
        await this.createPurchasePayable(tx, purchase);
        await this.applyRegisteredStock(tx, purchase);
        await this.refreshSupplierLastPurchase(tx, purchase.supplierId);
      }
      if (tracked)
        await this.supplierPayablesService.saveOperation(
          tx,
          dto.operationId!,
          "SupplierPurchase",
          dto,
          purchase.id,
        );
      return this.serializePurchase(
        await this.loadPurchaseInTransaction(tx, purchase.id),
      );
    });
  }

  async update(id: string, dto: UpdatePurchaseDto): Promise<PurchaseResponse> {
    return this.prisma.$transaction(async (tx) => {
      const purchase = await this.loadPurchaseInTransaction(tx, id);

      if (purchase.status !== "Pendiente") {
        throw new ConflictException(
          "Solo se pueden editar compras pendientes.",
        );
      }
      if (
        purchase.paymentCondition === "SinSeguimiento" &&
        !dto.paymentCondition &&
        [
          dto.dueDate,
          dto.paymentDate,
          dto.paymentMethod,
          dto.paymentReference,
        ].some((field) => field != null)
      ) {
        throw new BadRequestException(
          "Indicá la condición de pago de la compra.",
        );
      }

      if (dto.supplierId) {
        await this.assertSupplierAvailable(
          tx,
          dto.supplierId,
          purchase.supplierId,
        );
      }

      const items = dto.items ? this.aggregateItems(dto.items) : undefined;
      const products = items
        ? await this.loadProductsForPurchase(tx, items)
        : undefined;

      const updated = await tx.purchase.update({
        where: { id },
        data: {
          supplierId: dto.supplierId,
          ...this.financeData(dto),
          date: dto.date ? resolvePurchaseDate(dto.date) : undefined,
          documentNumber:
            dto.documentNumber === undefined
              ? undefined
              : dto.documentNumber?.trim() || null,
          totalAmountCents: items
            ? this.calculateTotalAmountCents(items)
            : undefined,
          items:
            items && products
              ? {
                  deleteMany: {},
                  create: this.toPurchaseItemCreates(items, products),
                }
              : undefined,
        },
        include: purchaseInclude,
      });

      return this.serializePurchase(updated);
    });
  }

  async updateDocumentNumber(
    id: string,
    documentNumber: string | null | undefined,
  ): Promise<PurchaseResponse> {
    return this.prisma.$transaction(async (tx) => {
      const purchase = await this.loadPurchaseInTransaction(tx, id);
      if (purchase.status !== "Registrada") {
        throw new ConflictException("La compra debe estar registrada.");
      }
      if (documentNumber === undefined) return this.serializePurchase(purchase);
      const updated = await tx.purchase.update({
        where: { id },
        data: { documentNumber: documentNumber?.trim() || null },
        include: purchaseInclude,
      });
      return this.serializePurchase(updated);
    });
  }

  async register(id: string): Promise<PurchaseResponse> {
    return this.prisma.$transaction(async (tx) => {
      const purchase = await this.loadPurchaseInTransaction(tx, id);

      if (purchase.status === "Registrada") {
        throw new ConflictException("La compra ya está registrada.");
      }

      if (purchase.status === "Anulada") {
        throw new ConflictException("La compra está anulada.");
      }

      await this.createPurchasePayable(tx, purchase);
      await this.applyRegisteredStock(tx, purchase);

      const updated = await tx.purchase.update({
        where: { id },
        data: { status: "Registrada" },
        include: purchaseInclude,
      });

      await this.refreshSupplierLastPurchase(tx, updated.supplierId);

      return this.serializePurchase(updated);
    });
  }

  async cancel(id: string, dto: CancelPurchaseDto): Promise<PurchaseResponse> {
    return this.prisma.$transaction(async (tx) => {
      const purchase = await this.loadPurchaseInTransaction(tx, id);
      const cancelReason = dto.reason?.trim() || null;
      if (purchase.payable && !cancelReason)
        throw new BadRequestException("Indicá el motivo de la anulación.");

      if (purchase.status === "Anulada") {
        throw new ConflictException("La compra ya está anulada.");
      }

      const items = this.aggregateItems(purchase.items);

      if (purchase.status === "Registrada") {
        await this.assertCanReverseRegisteredPurchase(tx, items);
        await this.inventoryLotsService.assertPurchaseReversible(
          tx,
          purchase.id,
        );
        await this.reverseRegisteredStock(tx, purchase.id, items);
      }

      if (purchase.payable)
        await tx.supplierPayable.update({
          where: { id: purchase.payable.id },
          data: { status: "Anulada", cancelReason, cancelledAt: new Date() },
        });

      const updated = await tx.purchase.update({
        where: { id },
        data: {
          status: "Anulada",
          cancelReason,
          cancelledAt: new Date(),
        },
        include: purchaseInclude,
      });

      await this.refreshSupplierLastPurchase(tx, updated.supplierId);

      return this.serializePurchase(updated);
    });
  }

  async deleteDraft(id: string): Promise<{ id: string; deleted: true }> {
    return this.prisma.$transaction(async (tx) => {
      const purchase = await this.loadPurchaseInTransaction(tx, id);

      if (purchase.status !== "Pendiente") {
        throw new ConflictException(
          "Solo se pueden eliminar compras pendientes.",
        );
      }

      await tx.purchaseItem.deleteMany({ where: { purchaseId: id } });
      await tx.purchase.delete({ where: { id } });
      await tx.financialOperation.updateMany({
        where: { kind: "SupplierPurchase", resultId: id },
        data: { kind: "SupplierPurchaseDeleted" },
      });

      return { id, deleted: true };
    });
  }

  private aggregateItems(
    items: Array<
      Pick<CreatePurchaseItemDto, "productId" | "qty" | "unitCostAmountCents">
    >,
  ): AggregatedPurchaseItem[] {
    const byProduct = new Map<string, AggregatedPurchaseItem>();

    for (const item of items) {
      if (!Number.isInteger(item.qty) || item.qty <= 0) {
        throw new BadRequestException("La cantidad debe ser positiva.");
      }

      if (
        !Number.isInteger(item.unitCostAmountCents) ||
        item.unitCostAmountCents <= 0
      ) {
        throw new BadRequestException("El costo debe ser un entero positivo.");
      }

      const existing = byProduct.get(item.productId);

      if (existing) {
        if (existing.unitCostAmountCents !== item.unitCostAmountCents) {
          throw new BadRequestException(
            "No se puede repetir un producto con costos distintos.",
          );
        }

        existing.qty += item.qty;
      } else {
        byProduct.set(item.productId, { ...item });
      }
    }

    return [...byProduct.values()];
  }

  private async assertSupplierAvailable(
    tx: Prisma.TransactionClient,
    supplierId: string,
    currentSupplierId?: string,
  ): Promise<void> {
    const supplier = await tx.supplier.findUnique({
      where: { id: supplierId },
      select: { id: true, active: true },
    });

    if (!supplier) {
      throw new BadRequestException("El proveedor indicado no existe.");
    }

    if (!supplier.active && supplier.id !== currentSupplierId) {
      throw new ConflictException(
        "El proveedor indicado está inactivo. Activá el proveedor antes de registrar una compra.",
      );
    }
  }

  private async loadProductsForPurchase(
    tx: Prisma.TransactionClient,
    items: AggregatedPurchaseItem[],
  ): Promise<Map<string, ProductForPurchase>> {
    const products = await tx.product.findMany({
      where: { id: { in: items.map((item) => item.productId) } },
      select: {
        id: true,
        name: true,
        physicalStock: true,
        archived: true,
        filmPackId: true,
      },
    });
    const productsById = new Map(
      products.map((product) => [product.id, product]),
    );

    for (const item of items) {
      const product = productsById.get(item.productId);

      if (!product) {
        throw new NotFoundException("Producto no encontrado.");
      }

      if (product.archived) {
        throw new BadRequestException("El producto indicado está archivado.");
      }
      if (product.filmPackId)
        throw new BadRequestException("Registrá la compra con el pack físico de la lámina.");
    }

    return productsById;
  }

  private toPurchaseItemCreates(
    items: AggregatedPurchaseItem[],
    products: Map<string, ProductForPurchase>,
  ): Prisma.PurchaseItemCreateWithoutPurchaseInput[] {
    return items.map((item) => {
      const product = products.get(item.productId);
      if (!product) {
        throw new NotFoundException("Producto no encontrado.");
      }

      return {
        product: { connect: { id: item.productId } },
        productName: product.name,
        qty: item.qty,
        unitCostAmountCents: item.unitCostAmountCents,
        lineTotalAmountCents: item.qty * item.unitCostAmountCents,
      };
    });
  }

  private calculateTotalAmountCents(items: AggregatedPurchaseItem[]): number {
    return money(
      items.reduce((sum, item) => sum + item.qty * item.unitCostAmountCents, 0),
      true,
    );
  }

  private financeData(dto: UpdatePurchaseDto) {
    if (!dto.paymentCondition)
      return {
        dueDate: dto.dueDate,
        paymentDate: dto.paymentDate,
        paymentMethod: dto.paymentMethod,
        paymentReference: dto.paymentReference,
      };
    return {
      paymentCondition: dto.paymentCondition,
      dueDate: dto.paymentCondition === "Credito" ? dto.dueDate : null,
      paymentDate: dto.paymentCondition === "Pagada" ? dto.paymentDate : null,
      paymentMethod:
        dto.paymentCondition === "Pagada" ? dto.paymentMethod : null,
      paymentReference:
        dto.paymentCondition === "Pagada" ? dto.paymentReference : null,
    };
  }

  private async createPurchasePayable(
    tx: Prisma.TransactionClient,
    purchase: PurchaseWithRelations,
  ) {
    if (purchase.paymentCondition === "SinSeguimiento") return;
    if (!["Pagada", "Credito"].includes(purchase.paymentCondition))
      throw new BadRequestException("La condición de pago no es válida.");
    let payment:
      | ReturnType<SupplierPayablesService["paymentFields"]>
      | undefined;
    if (purchase.paymentCondition === "Pagada") {
      payment = purchase.paymentMethod
        ? this.supplierPayablesService.paymentFields({
            date: purchase.paymentDate ?? "",
            method: purchase.paymentMethod,
            reference: purchase.paymentReference ?? undefined,
          })
        : {
            date: validateBusinessDate(purchase.paymentDate ?? "", true),
            method: "Sin especificar",
            reference: purchase.paymentReference?.trim() || null,
          };
    }
    const dueDate =
      purchase.paymentCondition === "Credito"
        ? validateBusinessDate(purchase.dueDate ?? "")
        : payment!.date;
    await tx.supplierPayable.create({
      data: {
        supplierId: purchase.supplierId,
        purchaseId: purchase.id,
        title: `Compra del ${purchase.date.toISOString().slice(0, 10)}`,
        amountCents: money(purchase.totalAmountCents, true),
        dueDate,
        ...(payment
          ? {
              payments: {
                create: { ...payment, amountCents: purchase.totalAmountCents },
              },
            }
          : {}),
      },
    });
  }

  private async applyRegisteredStock(
    tx: Prisma.TransactionClient,
    purchase: PurchaseWithRelations,
  ): Promise<void> {
    const payable = await tx.supplierPayable.findUnique({
      where: { purchaseId: purchase.id },
    });
    for (const item of purchase.items) {
      const updatedProduct = await tx.product.update({
        where: { id: item.productId },
        data: { physicalStock: { increment: item.qty } },
      });
      const movement = await tx.stockMovement.create({
        data: {
          productId: item.productId,
          type: "Compra",
          sourceType: "Purchase",
          sourceId: purchase.id,
          physicalDelta: item.qty,
        },
      });
      const lot = await this.inventoryLotsService.receive(tx, {
        productId: item.productId,
        qty: item.qty,
        unitCostAmountCents: item.unitCostAmountCents,
        purchaseItemId: item.id,
        originMovementId: movement.id,
        payableId: payable?.id,
        classification:
          purchase.paymentCondition === "Credito"
            ? "Credito"
            : purchase.paymentCondition === "Pagada"
              ? "Pagada"
              : "SinClasificar",
      });
      await this.inventoryLotsService.absorbLegacyDeficit(
        tx,
        lot.id,
        movement.id,
        Math.min(
          item.qty,
          Math.max(0, item.qty - updatedProduct.physicalStock),
        ),
      );
    }
  }

  private async assertCanReverseRegisteredPurchase(
    tx: Prisma.TransactionClient,
    items: AggregatedPurchaseItem[],
  ): Promise<void> {
    const productIds = items.map((item) => item.productId);
    const [products, reservedByProduct] = await Promise.all([
      tx.product.findMany({
        where: { id: { in: productIds } },
        select: { id: true, physicalStock: true },
      }),
      this.stockRulesService.getReservedStockByProductIds(productIds, tx),
    ]);
    const productsById = new Map(
      products.map((product) => [product.id, product]),
    );

    for (const item of items) {
      const product = productsById.get(item.productId);
      if (!product) {
        throw new NotFoundException("Producto no encontrado.");
      }

      const newPhysicalStock = product.physicalStock - item.qty;
      const reservedStock = reservedByProduct.get(item.productId) ?? 0;
      const newAvailableStock = newPhysicalStock - reservedStock;

      if (newAvailableStock < 0) {
        throw new ConflictException(
          "No se puede anular esta compra porque hay stock vendido o reservado. Realizá un ajuste manual previo.",
        );
      }
    }
  }

  private async reverseRegisteredStock(
    tx: Prisma.TransactionClient,
    purchaseId: string,
    items: AggregatedPurchaseItem[],
  ): Promise<void> {
    const originalMovements = await tx.stockMovement.findMany({
      where: {
        sourceType: "Purchase",
        sourceId: purchaseId,
        type: "Compra",
      },
      select: { id: true, productId: true },
    });
    const originalByProduct = new Map(
      originalMovements.map((movement) => [movement.productId, movement.id]),
    );

    for (const item of items) {
      await tx.product.update({
        where: { id: item.productId },
        data: { physicalStock: { decrement: item.qty } },
      });
      const movement = await tx.stockMovement.create({
        data: {
          productId: item.productId,
          type: "Reverso",
          sourceType: "Purchase",
          sourceId: purchaseId,
          physicalDelta: -item.qty,
          reversalOfId: originalByProduct.get(item.productId),
        },
      });
      const originalId = originalByProduct.get(item.productId);
      if (originalId)
        await this.inventoryLotsService.reverse(
          tx,
          originalId,
          movement.id,
          item.productId,
          item.qty,
          item.unitCostAmountCents,
        );
      else
        await this.inventoryLotsService.consume(
          tx,
          movement.id,
          item.productId,
          item.qty,
          { unclassifiedOnly: true },
        );
    }
  }

  private async refreshSupplierLastPurchase(
    tx: Prisma.TransactionClient,
    supplierId: string,
  ): Promise<void> {
    const latestPurchase = await tx.purchase.findFirst({
      where: {
        supplierId,
        status: "Registrada",
      },
      orderBy: { date: "desc" },
      select: { date: true },
    });

    await tx.supplier.update({
      where: { id: supplierId },
      data: { lastPurchase: latestPurchase?.date ?? null },
    });
  }

  private async loadPurchaseInTransaction(
    tx: Prisma.TransactionClient,
    id: string,
  ): Promise<PurchaseWithRelations> {
    const purchase = await tx.purchase.findUnique({
      where: { id },
      include: purchaseInclude,
    });

    if (!purchase) {
      throw new NotFoundException("Compra no encontrada.");
    }

    return purchase;
  }

  private serializePurchase(purchase: PurchaseWithRelations): PurchaseResponse {
    return {
      id: purchase.id,
      supplierId: purchase.supplierId,
      supplier: {
        id: purchase.supplier.id,
        name: purchase.supplier.name,
      },
      date: purchase.date.toISOString(),
      documentNumber: purchase.documentNumber,
      status: purchase.status,
      items: purchase.items.map((item) => ({
        id: item.id,
        productId: item.productId,
        code:
          item.product.archived || item.product.filmPackId
            ? null
            : item.product.barcode,
        productName: item.productName,
        name: item.productName,
        qty: item.qty,
        unitCostAmountCents: item.unitCostAmountCents,
        lineTotalAmountCents: item.lineTotalAmountCents,
      })),
      totalAmountCents: purchase.totalAmountCents,
      paymentCondition: purchase.paymentCondition,
      dueDate: purchase.dueDate,
      paymentDate: purchase.paymentDate,
      paymentMethod: purchase.paymentMethod,
      paymentReference: purchase.paymentReference,
      payable: purchase.payable
        ? this.supplierPayablesService.serialize(purchase.payable)
        : null,
      cancelReason: purchase.cancelReason,
      cancelledAt: purchase.cancelledAt?.toISOString() ?? null,
    };
  }
}
