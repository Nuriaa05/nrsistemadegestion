import { ConflictException, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { PrismaService } from "../../prisma/prisma.service";
import type { CreateProductDto } from "./dto/product.dto";
import {
  catalogKey,
  MAX_PRODUCT_NUMBER,
  productHeaders,
  readProductWorkbook,
  type ProductWorkbookIssue,
  type ProductWorkbookRow,
  workbookNumber,
  workbookText,
} from "./product-workbook";
import { ProductsService } from "./products.service";

type ProductImportRow = {
  row: number;
  name: string;
  barcode: string;
  category: string;
  stock: number | null;
  errors: ProductWorkbookIssue[];
};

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
          for (const draft of drafts)
            await this.products.insertProduct(tx, draft);
          return { imported: drafts.length };
        },
        { timeout: 30_000 },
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

  private fingerprint(bytes: Buffer, drafts: CreateProductDto[]) {
    return createHash("sha256")
      .update(bytes)
      .update(JSON.stringify(drafts))
      .digest("hex");
  }

  private async validate(
    client: Prisma.TransactionClient,
    input: ProductWorkbookRow[],
  ) {
    const barcodes = [
      ...new Set(
        input.map(({ cells }) => workbookText(cells[1])).filter(Boolean),
      ),
    ];
    const [categories, suppliers, products, combos] = await Promise.all([
      client.category.findMany({
        where: { active: true },
        select: {
          id: true,
          name: true,
          subcategories: { select: { id: true, name: true } },
        },
      }),
      client.supplier.findMany({
        where: { active: true },
        select: { id: true, name: true },
      }),
      client.product.findMany({
        select: {
          barcode: true,
          name: true,
          categoryId: true,
          subcategoryId: true,
        },
      }),
      client.combo.findMany({
        where: { barcode: { in: barcodes } },
        select: { barcode: true },
      }),
    ]);
    const categoryNames = indexNames(categories);
    const supplierNames = indexNames(suppliers);
    const existingBarcodes = new Set(
      [...products, ...combos].map(({ barcode }) => barcode),
    );
    const existingNames = new Set(
      products.map(({ name, categoryId, subcategoryId }) =>
        nameKey(name, categoryId, subcategoryId),
      ),
    );
    const barcodeRows = new Map<string, number>();
    const nameRows = new Map<string, number>();
    for (const { row, cells } of input) {
      const barcode = workbookText(cells[1]);
      if (barcode && !barcodeRows.has(barcode)) barcodeRows.set(barcode, row);
    }

    const rows: ProductImportRow[] = [];
    const drafts: CreateProductDto[] = [];
    for (const { row, cells } of input) {
      const errors: ProductWorkbookIssue[] = [];
      const issue = (column: number, message: string) =>
        errors.push({
          field: productHeaders[column],
          message,
        });
      const text = (column: number, required: boolean) => {
        const value = workbookText(cells[column]);
        if (value.length > 200) issue(column, "Ingresá hasta 200 caracteres.");
        else if (
          !value &&
          (required || (cells[column] != null && cells[column] !== ""))
        )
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
      const money = (column: number) => {
        const raw = workbookNumber(cells[column]) * 100;
        const cents = Math.round(raw);
        if (
          !Number.isFinite(raw) ||
          cents < 1 ||
          cents > MAX_PRODUCT_NUMBER ||
          Math.abs(raw - cents) > 0.000001
        )
          issue(
            column,
            "Ingresá un precio en pesos mayor a 0, con hasta dos decimales.",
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

      const name = text(0, true);
      const barcode = text(1, false);
      const category = text(2, true);
      const subcategory = text(3, false);
      const supplier = text(4, false);
      const description = text(10, false);
      if (description.length > 500) issue(10, "Usá hasta 500 caracteres.");
      const categoryEntry = find(
        2,
        category,
        categoryNames.get(catalogKey(category)),
      );
      const subcategoryEntry =
        categoryEntry && subcategory
          ? find(
              3,
              subcategory,
              categoryEntry.subcategories.filter(
                ({ name }) => catalogKey(name) === catalogKey(subcategory),
              ),
            )
          : undefined;
      const supplierEntry = supplier
        ? find(4, supplier, supplierNames.get(catalogKey(supplier)))
        : undefined;
      const costAmountCents = money(5);
      const priceAmountCents = money(6);
      const physicalStock = stock(7, -MAX_PRODUCT_NUMBER - 1);
      const minStock = stock(8, 0);
      const idealStockCell = cells[11];
      const idealStock =
        idealStockCell == null ||
        (typeof idealStockCell === "string" && !idealStockCell.trim())
          ? null
          : stock(11, 0);
      const cutValue = cells[9];
      const cutFlag = catalogKey(workbookText(cutValue));
      const requiresCutModel =
        cutValue === true || cutFlag === "sí" || cutFlag === "si";
      if (
        cutValue != null &&
        cutValue !== "" &&
        typeof cutValue !== "boolean" &&
        !requiresCutModel &&
        cutFlag !== "no"
      )
        issue(9, "Escribí Sí o No.");
      const marginPct = Math.round(
        ((priceAmountCents - costAmountCents) * 100) / costAmountCents,
      );
      if (
        Number.isFinite(marginPct) &&
        (marginPct < 0 || marginPct > MAX_PRODUCT_NUMBER)
      )
        issue(
          6,
          "El precio de venta debe cubrir el costo y producir un margen válido.",
        );
      if (barcode) {
        const firstRow = barcodeRows.get(barcode);
        if (firstRow !== row)
          issue(1, `El código se repite en la fila ${firstRow}.`);
        if (existingBarcodes.has(barcode))
          issue(1, "El código ya está usado por un producto o combo.");
      } else if (name && categoryEntry && (!subcategory || subcategoryEntry)) {
        const key = nameKey(name, categoryEntry.id, subcategoryEntry?.id);
        const firstRow = nameRows.get(key);
        if (firstRow !== undefined)
          issue(
            0,
            `El producto sin código se repite en la fila ${firstRow}.`,
          );
        if (existingNames.has(key))
          issue(
            0,
            "Ya existe un producto con ese nombre en este rubro y subrubro. Usá un código distinto para una variante nueva.",
          );
        nameRows.set(key, firstRow ?? row);
      }
      if (
        cells
          .slice(productHeaders.length)
          .some((value) => value != null && value !== "")
      )
        errors.push({
          field: "Columnas extra",
          message: "Usá las columnas de la plantilla.",
        });
      rows.push({
        row,
        name,
        barcode,
        category,
        stock: Number.isFinite(physicalStock) ? physicalStock : null,
        errors,
      });
      if (!errors.length && categoryEntry)
        drafts.push({
          name,
          description: description || null,
          barcode: barcode || null,
          categoryId: categoryEntry.id,
          subcategoryId: subcategoryEntry?.id,
          supplierId: supplierEntry?.id,
          costAmountCents,
          priceAmountCents,
          marginPct,
          physicalStock,
          minStock,
          idealStock,
          requiresCutModel,
        });
    }
    return { rows, drafts };
  }
}
