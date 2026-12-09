import { BadRequestException } from "@nestjs/common";
import { createHash } from "node:crypto";
import { strFromU8, unzipSync } from "fflate";
import { readSheet, type CellValue } from "read-excel-file/universal";
import writeExcelFile, { type SheetData } from "write-excel-file/node";
import type { ProductResponse } from "./products.service";

export const PRODUCT_WORKBOOK_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export const MAX_PRODUCT_WORKBOOK_BYTES = 2 * 1024 * 1024;
const MAX_ROWS = 25_000;
const MAX_XML_BYTES = 32 * 1024 * 1024;
export const MAX_PRODUCT_NUMBER = 2_147_483_647;
const legacyCutModelHeader = "Requiere modelo de celular";
export const productHeaders = [
  "Nombre",
  "Código",
  "Rubro",
  "Subrubro",
  "Proveedor",
  "Precio de costo",
  "Precio de venta",
  "Stock inicial",
  "Stock mínimo",
  legacyCutModelHeader,
  "Descripción",
  "Stock ideal",
  "Habilitado para vender",
  "Referencia de edición",
] as const;
const cutModelColumn = productHeaders.indexOf(legacyCutModelHeader);
const templateHeaders = productHeaders.filter(
  (header) => header !== legacyCutModelHeader,
);

export type ProductWorkbookRow = { row: number; cells: (CellValue | null)[] };
export type ProductWorkbookIssue = { field: string; message: string };

export const productWorkbookReference = (id: string) =>
  createHash("sha256").update(id).digest("hex");

export function writeProductWorkbook(
  products: ProductResponse[],
): Promise<Buffer> {
  const yesNo = (value: boolean) => (value ? "Sí" : "No");
  const rows: SheetData = [
    templateHeaders.map((value) => ({ value, fontWeight: "bold" })),
    ...products.map((product) => [
      product.name,
      product.barcode,
      product.category.name,
      product.subcategory?.name ?? null,
      product.supplier?.name ?? null,
      product.costAmountCents / 100,
      product.priceAmountCents / 100,
      null,
      product.minStock,
      product.description,
      product.idealStock,
      yesNo(product.configuredSaleEnabled),
      productWorkbookReference(product.id),
    ]),
  ];
  return writeExcelFile(rows, {
    sheet: "Productos",
    stickyRowsCount: 1,
    columns: templateHeaders.map((header) => ({
      width:
        header === "Nombre" || header === "Descripción"
          ? 44
          : Math.max(16, header.length + 3),
    })),
  }).toBuffer();
}

export const workbookText = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";

export const catalogKey = (name: string) =>
  name.trim().normalize("NFC").toLocaleLowerCase("es-AR");

export function workbookNumber(value: unknown): number {
  if (typeof value === "number") return value;
  const input = workbookText(value);
  if (/^-?\d+(?:[.,]\d+)?$/.test(input)) return Number(input.replace(",", "."));
  if (/^-?\d{1,3}(?:\.\d{3})+,\d+$/.test(input))
    return Number(input.replace(/\./g, "").replace(",", "."));
  return NaN;
}

export async function readProductWorkbook(
  bytes: Buffer,
): Promise<ProductWorkbookRow[]> {
  let sheet: (CellValue | null)[][];
  try {
    let size = 0;
    let entries = 0;
    const sheets = unzipSync(bytes, {
      filter: ({ name, originalSize }) => {
        size += originalSize;
        if (size > MAX_XML_BYTES || ++entries > 128)
          throw new Error("Workbook too large");
        return /(?:^|\/)worksheets\/[^/]+\.xml$/i.test(name);
      },
    });
    for (const value of Object.values(sheets)) {
      for (const match of strFromU8(value).matchAll(
        /<(?:\w+:)?c\b[^>]*\br\s*=\s*["']([A-Z]+)(\d+)["']/gi,
      )) {
        if (match[1].length > 2 || Number(match[2]) > MAX_ROWS + 1)
          throw new Error("Worksheet coordinates are out of range");
      }
    }
    sheet = await readSheet(bytes, "Productos");
  } catch {
    throw new BadRequestException(
      "No se pudo leer la hoja «Productos». Usá la plantilla de NR en formato .xlsx.",
    );
  }

  const [header = [], ...data] = sheet;
  if (
    catalogKey(workbookText(header[cutModelColumn])) !==
    catalogKey(legacyCutModelHeader)
  ) {
    // Keep the import row positions stable for both template layouts.
    header.splice(cutModelColumn, 0, legacyCutModelHeader);
    for (const cells of data) cells.splice(cutModelColumn, 0, null);
  }
  if (
    productHeaders.some((column, index) => {
      const actual = catalogKey(workbookText(header[index]));
      if (index === 1 && actual === "código de barras") return false;
      if (index === 2 && actual === "categoría") return false;
      if (index === 3 && actual === "subcategoría") return false;
      if (index === 10 && !actual) return false;
      if (index >= 11 && !actual)
        return data.some((row) => row[index] != null && row[index] !== "");
      return actual !== catalogKey(column);
    }) ||
    header
      .slice(productHeaders.length)
      .some((value) => value != null && value !== "")
  ) {
    throw new BadRequestException(
      "Los encabezados de la fila 1 deben coincidir con la plantilla de NR.",
    );
  }
  const rows = data
    .map((cells, index) => ({ cells, row: index + 2 }))
    .filter(({ cells }) =>
      cells.some((value) => value != null && value !== ""),
    );
  if (!rows.length)
    throw new BadRequestException(
      "La planilla no tiene productos para importar.",
    );
  if (rows.length > MAX_ROWS)
    throw new BadRequestException(
      `La planilla admite hasta ${MAX_ROWS} productos por archivo.`,
    );
  return rows;
}
