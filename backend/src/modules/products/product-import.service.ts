import { ConflictException, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { PrismaService } from "../../prisma/prisma.service";
import type { CreateProductDto } from "./dto/product.dto";
import { catalogBasePrice, filmPricingSelect } from "./film-pricing";
import {
  catalogKey,
  MAX_PRODUCT_NUMBER,
  productHeaders,
  productWorkbookReference,
  readProductWorkbook,
  type ProductWorkbookIssue,
  type ProductWorkbookRow,
  workbookNumber,
  workbookText,
} from "./product-workbook";
import { getProductSaleEnableError, ProductsService } from "./products.service";

type ProductImportRow = {
  row: number;
  name: string;
  barcode: string;
  category: string;
  stock: number | null;
  action: "create" | "update" | "unchanged";
  errors: ProductWorkbookIssue[];
};

type ProductImportDraft =
  | { action: "create"; data: CreateProductDto }
  | {
      action: "update";
      id: string;
      version: Date;
      data: Prisma.ProductUncheckedUpdateInput;
    };

const hasCell = (value: unknown) => value != null && value !== "";

function indexNames<T extends { name: string }>(values: T[]) {
  const byName = new Map<string, T[]>();
  for (const value of values) {
    const key = catalogKey(value.name);
    const same = byName.get(key);
    if (same) same.push(value);
    else byName.set(key, [value]);
  }
  return byName;
}

const nameKey = (
  name: string,
  categoryId: string,
  subcategoryId?: string | null,
) => JSON.stringify([categoryId, subcategoryId ?? null, catalogKey(name)]);

@Injectable()
export class ProductImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly products: ProductsService,
  ) {}

  async preview(bytes: Buffer) {
    const input = await readProductWorkbook(bytes);
    const { rows, drafts } = await this.validate(this.prisma, input);
    return {
      rows,
      fingerprint: rows.some(({ errors }) => errors.length)
        ? null
        : this.fingerprint(bytes, drafts),
    };
  }

  async confirm(bytes: Buffer, fingerprint?: string) {
    if (typeof fingerprint !== "string" || !/^[a-f0-9]{64}$/.test(fingerprint))
      throw new ConflictException("Revisá la vista previa antes de confirmar.");
    const input = await readProductWorkbook(bytes);
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const { rows, drafts } = await this.validate(tx, input);
          if (rows.some(({ errors }) => errors.length))
            throw new ConflictException({
              message: "Revisá los errores de la planilla.",
              rows,
            });
          if (fingerprint !== this.fingerprint(bytes, drafts))
            throw new ConflictException(
              "La planilla o el catálogo cambiaron. Volvé a revisar la vista previa.",
            );
          for (const draft of drafts) {
            if (draft.action === "create")
              await this.products.insertProduct(tx, draft.data);
            else
              await tx.product.update({
                where: { id: draft.id },
                data: draft.data,
                select: { id: true },
              });
          }
          return { imported: drafts.length };
        },
        { timeout: 120_000 },
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        ["P1008", "P2002", "P2003", "P2028", "P2034"].includes(error.code)
      ) {
        throw new ConflictException(
          "El catálogo está ocupado o cambió. Volvé a revisar la planilla.",
        );
      }
      throw error;
    }
  }

  private fingerprint(bytes: Buffer, drafts: ProductImportDraft[]) {
    return createHash("sha256")
      .update(bytes)
      .update(JSON.stringify(drafts))
      .digest("hex");
  }

  private async validate(
    client: Prisma.TransactionClient,
    input: ProductWorkbookRow[],
  ) {
    const [categories, suppliers, products, combos] = await Promise.all([
      client.category.findMany({
        select: {
          id: true,
          name: true,
          active: true,
          subcategories: { select: { id: true, name: true } },
        },
      }),
      client.supplier.findMany({
        select: { id: true, name: true, active: true },
      }),
      client.product.findMany({
        select: {
          ...filmPricingSelect,
          id: true,
          barcode: true,
          name: true,
          description: true,
          categoryId: true,
          subcategoryId: true,
          supplierId: true,
          costAmountCents: true,
          priceAmountCents: true,
          minStock: true,
          idealStock: true,
          saleEnabled: true,
          requiresCutModel: true,
          duxProductType: true,
          archived: true,
          updatedAt: true,
        },
      }),
      client.combo.findMany({
        select: { barcode: true },
      }),
    ]);
    const categoryNames = indexNames(categories.filter(({ active }) => active));
    const supplierNames = indexNames(suppliers.filter(({ active }) => active));
    const categoriesById = new Map(categories.map((item) => [item.id, item]));
    const suppliersById = new Map(suppliers.map((item) => [item.id, item]));
    const productsByReference = new Map(
      products.map((product) => [
        productWorkbookReference(product.id),
        product,
      ]),
    );
    const productsByBarcode = new Map(
      products.map(({ barcode, id }) => [barcode, id]),
    );
    const comboBarcodes = new Set(combos.map(({ barcode }) => barcode));
    const existingNames = new Map<string, number>();
    for (const { name, categoryId, subcategoryId } of products) {
      const key = nameKey(name, categoryId, subcategoryId);
      existingNames.set(key, (existingNames.get(key) ?? 0) + 1);
    }
    const barcodeRows = new Map<string, number>();
    const nameRows = new Map<string, number>();
    const referenceRows = new Map<string, number>();
    for (const { row, cells } of input) {
      const barcode = workbookText(cells[1]);
      if (barcode && !barcodeRows.has(barcode)) barcodeRows.set(barcode, row);
    }

    const rows: ProductImportRow[] = [];
    const drafts: ProductImportDraft[] = [];
    for (const { row, cells } of input) {
      const errors: ProductWorkbookIssue[] = [];
      const issue = (column: number, message: string) =>
        errors.push({
          field: productHeaders[column],
          message,
        });
      const text = (column: number, required: boolean, maxLength = 200) => {
        const value = workbookText(cells[column]);
        if (value.length > maxLength)
          issue(column, `Ingresá hasta ${maxLength} caracteres.`);
        else if (!value && (required || hasCell(cells[column])))
          issue(
            column,
            column === 1
              ? "Ingresá el código como texto para conservar los ceros iniciales."
              : "Ingresá un texto válido.",
          );
        return value;
      };
      const find = <T>(
        column: number,
        value: string,
        matches: T[] | undefined,
      ) => {
        if (value && matches?.length !== 1)
          issue(
            column,
            matches?.length
              ? "El nombre coincide con más de un registro."
              : "El nombre indicado no está disponible en el catálogo.",
          );
        return matches?.length === 1 ? matches[0] : undefined;
      };
      const money = (column: number, minimum: number) => {
        const raw = workbookNumber(cells[column]) * 100;
        const cents = Math.round(raw);
        if (
          !Number.isFinite(raw) ||
          cents < minimum ||
          cents > MAX_PRODUCT_NUMBER ||
          Math.abs(raw - cents) > 0.000001
        )
          issue(
            column,
            minimum
              ? "Ingresá un precio en pesos mayor a 0, con hasta dos decimales."
              : "Ingresá un importe en pesos mayor o igual a 0, con hasta dos decimales.",
          );
        return cents;
      };
      const stock = (column: number, min: number) => {
        const qty = workbookNumber(cells[column]);
        if (!Number.isInteger(qty) || qty < min || qty > MAX_PRODUCT_NUMBER)
          issue(
            column,
            column === 7
              ? "Ingresá un número entero de unidades."
              : "Ingresá un número entero mayor o igual a 0.",
          );
        return qty;
      };
      const flag = (column: number, fallback: boolean) => {
        const value = cells[column];
        if (value == null || (typeof value === "string" && !value.trim()))
          return fallback;
        if (typeof value === "boolean") return value;
        const normalized = catalogKey(workbookText(value));
        if (normalized === "sí" || normalized === "si") return true;
        if (normalized === "no") return false;
        issue(column, "Escribí Sí o No.");
        return fallback;
      };

      const reference = text(13, false);
      const current = reference
        ? productsByReference.get(reference)
        : undefined;
      if (reference) {
        const firstRow = referenceRows.get(reference);
        if (firstRow !== undefined)
          issue(13, `La ficha ya aparece en la fila ${firstRow}.`);
        referenceRows.set(reference, firstRow ?? row);
        if (!current || current.archived)
          issue(
            13,
            "La ficha original no está disponible. Descargá una planilla nueva.",
          );
      }
      const name = text(0, true);
      const barcode = text(1, false);
      if (!current && !barcode && !hasCell(cells[1]))
        issue(1, "Ingresá un código para el producto.");
      const category = text(2, true);
      const subcategory = text(3, false);
      const supplier = text(4, false);
      const description = text(10, false, 500) || null;
      const originalCategory =
        current && categoriesById.get(current.categoryId);
      const originalSupplier =
        current?.supplierId && suppliersById.get(current.supplierId);
      const categoryEntry =
        originalCategory &&
        catalogKey(originalCategory.name) === catalogKey(category)
          ? originalCategory
          : find(2, category, categoryNames.get(catalogKey(category)));
      const subcategoryEntry =
        categoryEntry && subcategory
          ? categoryEntry.id === current?.categoryId &&
            current.subcategory &&
            catalogKey(current.subcategory.name) === catalogKey(subcategory)
            ? current.subcategory
            : find(
                3,
                subcategory,
                categoryEntry.subcategories.filter(
                  ({ name }) => catalogKey(name) === catalogKey(subcategory),
                ),
              )
          : undefined;
      const supplierEntry =
        originalSupplier &&
        catalogKey(originalSupplier.name) === catalogKey(supplier)
          ? originalSupplier
          : find(4, supplier, supplierNames.get(catalogKey(supplier)));
      const saleEnabled = flag(12, current?.saleEnabled ?? true);
      const costAmountCents = money(5, current ? 0 : 1);
      const inheritFilmPrice = Boolean(
        current?.filmPackId && !hasCell(cells[6]),
      );
      const priceAmountCents = inheritFilmPrice
        ? (current?.subcategory?.filmBasePriceAmountCents ?? 0)
        : money(6, current || !saleEnabled ? 0 : 1);
      const physicalStock = current ? null : stock(7, -MAX_PRODUCT_NUMBER - 1);
      if (current && hasCell(cells[7]))
        issue(
          7,
          "Dejá el stock inicial vacío para los productos existentes. Ajustá su cantidad desde Stock.",
        );
      const minStock = stock(8, 0);
      const idealStockCell = cells[11];
      const idealStock =
        idealStockCell == null ||
        (typeof idealStockCell === "string" && !idealStockCell.trim())
          ? null
          : stock(11, 0);
      const requiresCutModel = flag(9, current?.requiresCutModel ?? false);
      const originalPrice = current && catalogBasePrice(current);
      const priceChanged = current && priceAmountCents !== originalPrice;
      const marginPct =
        costAmountCents > 0
          ? Math.round(
              ((priceAmountCents - costAmountCents) * 100) / costAmountCents,
            )
          : 0;
      if (
        Number.isFinite(marginPct) &&
        (!current ||
          priceChanged ||
          costAmountCents !== current.costAmountCents) &&
        ((!current && saleEnabled && marginPct < 0) ||
          marginPct > MAX_PRODUCT_NUMBER)
      )
        issue(
          6,
          "El precio de venta debe cubrir el costo y producir un margen válido.",
        );
      if (barcode) {
        const firstRow = barcodeRows.get(barcode);
        if (firstRow !== row)
          issue(1, `El código se repite en la fila ${firstRow}.`);
        const owner = productsByBarcode.get(barcode);
        if ((owner && owner !== current?.id) || comboBarcodes.has(barcode))
          issue(1, "El código ya está usado por un producto o combo.");
      } else if (name && categoryEntry && (!subcategory || subcategoryEntry)) {
        const key = nameKey(name, categoryEntry.id, subcategoryEntry?.id);
        const firstRow = nameRows.get(key);
        if (firstRow !== undefined)
          issue(0, `El producto sin código se repite en la fila ${firstRow}.`);
        const originalKey =
          current &&
          nameKey(current.name, current.categoryId, current.subcategoryId);
        const otherProducts =
          (existingNames.get(key) ?? 0) - Number(originalKey === key);
        if (otherProducts > 0 && (originalKey !== key || current?.barcode))
          issue(
            0,
            "Ya existe un producto con ese nombre en este rubro y subrubro. Usá un código distinto para una variante nueva.",
          );
        nameRows.set(key, firstRow ?? row);
      }
      if (cells.slice(productHeaders.length).some(hasCell))
        errors.push({
          field: "Columnas extra",
          message: "Usá las columnas de la plantilla.",
        });
      let action: ProductImportRow["action"] = "create";
      if (current) {
        if (saleEnabled && !current.saleEnabled) {
          const error = getProductSaleEnableError(current, priceAmountCents);
          if (error) issue(12, error);
        }
        if (
          priceChanged &&
          priceAmountCents === 0 &&
          !inheritFilmPrice &&
          (current.filmPackId || (saleEnabled && !current.isFilmPack))
        )
          issue(6, "Ingresá un precio de venta mayor a 0.");
        if (current.filmPackId && !requiresCutModel && current.requiresCutModel)
          issue(
            9,
            "Las láminas vinculadas a un pack requieren modelo de celular.",
          );

        const update: Prisma.ProductUncheckedUpdateInput = {
          name: name !== current.name.trim() ? name : undefined,
          description:
            description !== (current.description?.trim() || null)
              ? description
              : undefined,
          barcode:
            (barcode || null) !== current.barcode ? barcode || null : undefined,
          categoryId:
            categoryEntry?.id !== current.categoryId
              ? categoryEntry?.id
              : undefined,
          subcategoryId:
            (subcategoryEntry?.id ?? null) !== current.subcategoryId
              ? (subcategoryEntry?.id ?? null)
              : undefined,
          supplierId:
            (supplierEntry?.id ?? null) !== current.supplierId
              ? (supplierEntry?.id ?? null)
              : undefined,
          costAmountCents:
            costAmountCents !== current.costAmountCents
              ? costAmountCents
              : undefined,
          priceAmountCents:
            !current.filmPackId && priceChanged ? priceAmountCents : undefined,
          filmPriceOverrideAmountCents: current.filmPackId
            ? inheritFilmPrice
              ? current.filmPriceOverrideAmountCents === null
                ? undefined
                : null
              : priceChanged
                ? priceAmountCents
                : undefined
            : undefined,
          marginPct:
            !current.filmPackId &&
            (priceChanged || costAmountCents !== current.costAmountCents)
              ? Math.max(0, marginPct)
              : undefined,
          minStock: minStock !== current.minStock ? minStock : undefined,
          idealStock:
            idealStock !== current.idealStock ? idealStock : undefined,
          requiresCutModel:
            !current.filmPackId && requiresCutModel !== current.requiresCutModel
              ? requiresCutModel
              : undefined,
          saleEnabled:
            saleEnabled !== current.saleEnabled ? saleEnabled : undefined,
        };
        action = Object.values(update).some((value) => value !== undefined)
          ? "update"
          : "unchanged";
        if (action === "update" && !errors.length)
          drafts.push({
            action,
            id: current.id,
            version: current.updatedAt,
            data: update,
          });
      } else if (!errors.length && categoryEntry && physicalStock !== null) {
        drafts.push({
          action: "create",
          data: {
            name,
            description,
            barcode,
            categoryId: categoryEntry.id,
            subcategoryId: subcategoryEntry?.id,
            supplierId: supplierEntry?.id,
            costAmountCents,
            priceAmountCents,
            marginPct: Math.max(0, marginPct),
            physicalStock,
            minStock,
            idealStock,
            requiresCutModel,
            saleEnabled,
          },
        });
      }
      rows.push({
        row,
        name,
        barcode,
        category,
        stock:
          physicalStock !== null && Number.isFinite(physicalStock)
            ? physicalStock
            : null,
        action,
        errors,
      });
    }
    return { rows, drafts };
  }
}
