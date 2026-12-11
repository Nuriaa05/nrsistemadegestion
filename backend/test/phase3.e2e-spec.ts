import { INestApplication, ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { strToU8, zipSync } from "fflate";
import { createHash } from "node:crypto";
import { readSheet } from "read-excel-file/universal";
import writeExcelFile from "write-excel-file/node";

import { AppModule } from "../src/app.module";
import {
  createSeededTestDatabase,
  type SeededTestDatabase,
} from "./prisma-test-database";

describe("Phase 3 endpoints", () => {
  let app: INestApplication;
  let db: SeededTestDatabase;

  beforeAll(async () => {
    db = await createSeededTestDatabase();
    process.env.DATABASE_URL = db.url;

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
      }),
    );
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await db.cleanup();
  });

  it("serves the local session status and rejects an external host", async () => {
    await request(app.getHttpServer()).get("/api/auth/session").expect(200, {
      required: false,
      authenticated: true,
    });
    await request(app.getHttpServer())
      .get("/api/products")
      .set("Host", "nr.example.test")
      .expect(403);
    await request(app.getHttpServer())
      .get("/api/products/import/template")
      .set("Host", "nr.example.test")
      .expect(403);
  });

  it("serves product lookup by barcode", async () => {
    const response = await request(app.getHttpServer())
      .get("/api/products/barcode/7790001000017")
      .expect(200);

    expect(response.body).toMatchObject({
      barcode: "7790001000017",
      name: "Hamburguesas de carne x4",
      costAmountCents: 185000,
      priceAmountCents: 268000,
    });
  });

  it("filters complete sales by product classification before pagination", async () => {
    const subcategory = await db.prisma.subcategory.create({
      data: { categoryId: "c0", name: "Subrubro de prueba" },
    });
    await db.prisma.product.update({
      where: { id: "p1" },
      data: { subcategoryId: subcategory.id },
    });
    const line = {
      productName: "Producto de prueba",
      barcode: "FILTER-QA",
      qty: 1,
      unitPriceAmountCents: 1000,
      lineTotalAmountCents: 1000,
    };
    const receipt = { status: "Confirmada", deliveryStatus: "Entregado" };
    const matching = await db.prisma.sale.create({
      data: {
        ...receipt,
        number: "FILTER-QA-001",
        date: new Date("2026-01-01T12:00:00Z"),
        subtotalAmountCents: 2000,
        totalAmountCents: 2000,
        items: {
          create: [
            { ...line, productId: "p2" },
            {
              ...line,
              itemType: "Combo",
              components: {
                create: {
                  productId: "p1",
                  productName: "Componente de prueba",
                  barcode: "FILTER-QA-COMPONENT",
                  qtyPerCombo: 1,
                  totalQty: 1,
                },
              },
            },
          ],
        },
      },
    });
    const newer = await db.prisma.sale.create({
      data: {
        ...receipt,
        number: "FILTER-QA-002",
        date: new Date("2026-01-02T12:00:00Z"),
        subtotalAmountCents: 1000,
        totalAmountCents: 1000,
        items: { create: { ...line, productId: "p2" } },
      },
    });
    const http = request(app.getHttpServer());

    await http
      .get("/api/sales")
      .query({ categoryId: "c0", subcategoryId: subcategory.id, take: 1 })
      .expect(200)
      .expect(({ body }) => {
        expect(body).toMatchObject([
          { id: matching.id, totalAmountCents: 2000 },
        ]);
        expect(body[0].items).toHaveLength(2);
      });
    await http
      .get("/api/sales")
      .query({ categoryId: "c1", take: 1 })
      .expect(200)
      .expect(({ body }) => expect(body).toMatchObject([{ id: newer.id }]));
    await http
      .get("/api/sales")
      .query({ subcategoryId: subcategory.id })
      .expect(200)
      .expect(({ body }) => expect(body).toMatchObject([{ id: matching.id }]));
    await http
      .get("/api/sales")
      .query({ categoryId: "c1", subcategoryId: subcategory.id })
      .expect(200, []);
  });

  it("previews Excel row errors and imports products and initial stock atomically", async () => {
    const http = request(app.getHttpServer());
    const original = await db.prisma.product.findUniqueOrThrow({
      where: { id: "p1" },
      include: { category: true, supplier: true },
    });
    const valid = [
      "Funda QA",
      "00001234",
      original.category.name,
      "",
      original.supplier!.name,
      1200.5,
      2400,
      3,
      1,
      "Sí",
      "",
      12,
      "No",
    ];
    const withIdealStock = (rows: Array<Array<string | number>>) =>
      makeProductWorkbook(rows, undefined, [
        "Descripción",
        "Stock ideal",
        "Habilitado para vender",
      ]);
    const badFile = withIdealStock([
      valid,
      [],
      [
        "Vidrio QA",
        "7790001000017",
        "Rubro desconocido",
        "",
        original.supplier!.name,
        80,
        100,
        1.5,
        0,
        "",
        "",
        -2,
        "Tal vez",
      ],
      ["Producto nuevo sin código", "", ...valid.slice(2)],
    ]);
    const before = await db.prisma.product.count();
    const { body: bad } = await http
      .post("/api/products/import/preview")
      .type(excelMime)
      .send(badFile)
      .expect(200);
    expect(bad.rows.map(({ row }: { row: number }) => row)).toEqual([2, 4, 5]);
    expect(
      bad.rows[1].errors.map(({ field }: { field: string }) => field),
    ).toEqual(
      expect.arrayContaining([
        "Código",
        "Rubro",
        "Stock inicial",
        "Stock ideal",
        "Habilitado para vender",
      ]),
    );
    expect(bad.rows[2].errors).toContainEqual({
      field: "Código",
      message: "Ingresá un código para el producto.",
    });
    expect(await db.prisma.product.count()).toBe(before);

    const file = withIdealStock([valid]);
    const { body: preview } = await http
      .post("/api/products/import/preview")
      .type(excelMime)
      .send(file)
      .expect(200);
    expect(preview.rows[0]).toMatchObject({ name: "Funda QA", errors: [] });
    await http
      .post("/api/products/import/confirm")
      .query({ fingerprint: preview.fingerprint })
      .type(excelMime)
      .send(withIdealStock([[...valid.slice(0, 7), 4, ...valid.slice(8)]]))
      .expect(409);
    await http
      .post("/api/products/import/confirm")
      .query({ fingerprint: preview.fingerprint })
      .type(excelMime)
      .send(file)
      .expect(201, { imported: 1 });
    const product = await db.prisma.product.findUniqueOrThrow({
      where: { barcode: "00001234" },
    });
    expect(product).toMatchObject({
      name: "Funda QA",
      physicalStock: 3,
      idealStock: 12,
      costAmountCents: 120050,
      requiresCutModel: true,
      saleEnabled: false,
    });
    expect(
      await db.prisma.inventoryLot.findFirst({
        where: { productId: product.id },
      }),
    ).toMatchObject({ initialQty: 3, unitCostAmountCents: 120050 });
    await http
      .post("/api/products/import/confirm")
      .query({ fingerprint: preview.fingerprint })
      .type(excelMime)
      .send(file)
      .expect(409);
    expect(await db.prisma.product.count()).toBe(before + 1);
  });

  it("updates a product from the current workbook and preserves its stock and manual cut setting", async () => {
    const http = request(app.getHttpServer());
    const existing = await db.prisma.product.create({
      data: {
        id: "xlsx-existing",
        name: "Ficha sin código",
        categoryId: "c0",
        costAmountCents: 8000,
        priceAmountCents: 10000,
        marginPct: 25,
        physicalStock: 7,
        minStock: 1,
        requiresCutModel: true,
      },
      include: { category: true },
    });
    const reference = createHash("sha256").update(existing.id).digest("hex");
    const { body: workbook } = await http
      .get("/api/products/import/template")
      .responseType("blob")
      .expect("Content-Type", excelMime)
      .expect("Cache-Control", "no-store")
      .expect(200);
    const [headers, ...downloadedRows] = await readSheet(workbook, "Productos");
    expect(headers).not.toContain("Requiere modelo de celular");
    expect(headers.slice(11)).toEqual([
      "Habilitado para vender",
      "Referencia de edición",
    ]);
    expect(downloadedRows.find((row) => row[12] === reference)).toEqual(
      expect.arrayContaining([existing.name, "Sí", reference]),
    );
    expect(downloadedRows.length).toBe(
      await db.prisma.product.count({ where: { archived: false } }),
    );
    expect(
      await db.prisma.dataExportAudit.findFirst({
        where: { section: "products" },
        orderBy: { id: "desc" },
      }),
    ).toMatchObject({ rowCount: downloadedRows.length });
    await http
      .patch(`/api/products/${existing.id}`)
      .send({ barcode: null, minStock: 2 })
      .expect(200)
      .expect(({ body }) => {
        expect(body).toMatchObject({ barcode: null, minStock: 2 });
      });
    const row = [
      "Ficha actualizada",
      "",
      existing.category.name,
      "",
      "",
      80,
      140,
      "",
      2,
      "",
      10,
      "No",
      reference,
    ];
    const file = await writeExcelFile([headers, row], {
      sheet: "Productos",
    }).toBuffer();
    const before = await db.prisma.product.count();
    const { body: preview } = await http
      .post("/api/products/import/preview")
      .type(excelMime)
      .send(file)
      .expect(200);
    expect(preview.rows[0]).toMatchObject({ action: "update", errors: [] });
    await http
      .post("/api/products/import/confirm")
      .query({ fingerprint: preview.fingerprint })
      .type(excelMime)
      .send(file)
      .expect(201, { imported: 1 });
    expect(await db.prisma.product.count()).toBe(before);
    expect(
      await db.prisma.product.findUnique({ where: { id: existing.id } }),
    ).toMatchObject({
      name: "Ficha actualizada",
      barcode: null,
      priceAmountCents: 14000,
      physicalStock: 7,
      minStock: 2,
      idealStock: 10,
      saleEnabled: false,
      requiresCutModel: true,
    });
    const { body: repeated } = await http
      .post("/api/products/import/preview")
      .type(excelMime)
      .send(file)
      .expect(200);
    expect(repeated.rows[0]).toMatchObject({ action: "unchanged", errors: [] });
  });

  it("accepts product workbooks with legacy column names", async () => {
    const http = request(app.getHttpServer());
    const original = await db.prisma.product.findUniqueOrThrow({
      where: { id: "p1" },
      include: { category: true },
    });
    const file = makeProductWorkbook(
      [
        [
          "Funda QA anterior",
          "00009234",
          original.category.name,
          "",
          "",
          80,
          100,
          0,
          1,
          "No",
        ],
      ],
      ["Código de barras", "Categoría", "Subcategoría"],
    );
    const { body: preview } = await http
      .post("/api/products/import/preview")
      .type(excelMime)
      .send(file)
      .expect(200);

    expect(preview.rows[0].errors).toEqual([]);
    await http
      .post("/api/products/import/confirm")
      .query({ fingerprint: preview.fingerprint })
      .type(excelMime)
      .send(file)
      .expect(201, { imported: 1 });
    const product = await db.prisma.product.findUniqueOrThrow({
      where: { barcode: "00009234" },
    });
    expect(product.idealStock).toBeNull();
  });

  it("rejects product payloads with unknown fields", async () => {
    await request(app.getHttpServer())
      .post("/api/products")
      .send({
        barcode: "7790001999999",
        name: "Producto prueba",
        categoryId: "c0",
        supplierId: "s1",
        costAmountCents: 100000,
        priceAmountCents: 150000,
        marginPct: 50,
        physicalStock: 4,
        minStock: 1,
        unexpected: true,
      })
      .expect(400);
  });

  it("requires a nonblank code when creating a product", async () => {
    const http = request(app.getHttpServer());
    const payload = {
      name: "Producto con código obligatorio",
      categoryId: "c0",
      costAmountCents: 100,
      priceAmountCents: 200,
      marginPct: 100,
      physicalStock: 0,
      minStock: 0,
    };
    for (const barcode of [undefined, null, "", "   "]) {
      await http
        .post("/api/products")
        .send({ ...payload, barcode })
        .expect(400);
    }
    expect(
      await db.prisma.product.count({ where: { name: payload.name } }),
    ).toBe(0);
    await http
      .post("/api/products")
      .send({ ...payload, barcode: "  00000042  " })
      .expect(201)
      .expect(({ body }) => {
        expect(body.barcode).toBe("00000042");
      });
  });

  it("does not allow product update to mutate physical stock directly", async () => {
    await request(app.getHttpServer())
      .patch("/api/products/p1")
      .send({ physicalStock: 999 })
      .expect(400);
  });

  it("loads settings for the frontend", async () => {
    const response = await request(app.getHttpServer())
      .get("/api/settings")
      .expect(200);

    expect(response.body).toMatchObject({
      business: {
        name: "Lozano Congelados",
      },
      defaultMarginPct: 45,
      defaultMargin: 45,
    });
    expect(response.body.categories).toHaveLength(9);
    expect(response.body.paymentMethods).toHaveLength(7);
    expect(response.body.paymentMethods[0]).toEqual(
      expect.objectContaining({
        surchargeBasisPoints: expect.any(Number),
        cashHandling: expect.any(Boolean),
      }),
    );
  });

  it("partially updates business settings", async () => {
    await request(app.getHttpServer())
      .patch("/api/settings/business")
      .send({ phone: "+54 11 4000-0000" })
      .expect(200);

    const response = await request(app.getHttpServer())
      .get("/api/settings")
      .expect(200);

    expect(response.body.business.phone).toBe("+54 11 4000-0000");
  });

  it("deletes unused categories and payment methods through settings endpoints", async () => {
    const category = await request(app.getHttpServer())
      .post("/api/settings/categories")
      .send({ name: "Rubro temporal" })
      .expect(201);
    const paymentMethod = await request(app.getHttpServer())
      .post("/api/settings/payment-methods")
      .send({ name: "Pago temporal", enabled: true })
      .expect(201);

    await request(app.getHttpServer())
      .delete(`/api/settings/categories/${category.body.id}`)
      .expect(200)
      .expect((response) => {
        expect(response.body).toEqual({
          id: category.body.id,
          deleted: true,
        });
      });
    await request(app.getHttpServer())
      .delete(`/api/settings/payment-methods/${paymentMethod.body.id}`)
      .expect(200)
      .expect((response) => {
        expect(response.body).toEqual({
          id: paymentMethod.body.id,
          deleted: true,
        });
      });
  });

  it("keeps optional product subcategories scoped to the selected category", async () => {
    const api = () => request(app.getHttpServer());
    const path = "/api/settings/categories";
    const { body: parent } = await api()
      .post(path)
      .send({ name: "Accesorios de prueba" })
      .expect(201);
    const subcategories = `${path}/${parent.id}/subcategories`;
    const { body: subcategory } = await api()
      .post(subcategories)
      .send({ name: " Fundas " })
      .expect(201);
    await api().post(subcategories).send({ name: "Fundas" }).expect(409);
    await api().delete(`${path}/${parent.id}`).expect(409);
    await api()
      .get("/api/settings")
      .expect(200)
      .expect(({ body }) => {
        expect(body.categories).toContainEqual(
          expect.objectContaining({
            id: parent.id,
            subcategories: [{ id: subcategory.id, name: "Fundas" }],
          }),
        );
      });

    const payload = {
      name: "Funda de prueba",
      barcode: "QA-FUNDA-1",
      categoryId: parent.id,
      subcategoryId: subcategory.id,
      costAmountCents: 1000,
      priceAmountCents: 1500,
      marginPct: 50,
      physicalStock: 0,
      minStock: 0,
    };
    await api()
      .post("/api/products")
      .send({ ...payload, categoryId: "c0" })
      .expect(400);
    const { body: product } = await api()
      .post("/api/products")
      .send(payload)
      .expect(201);
    const productPath = `/api/products/${product.id}`;
    const subcategoryPath = `${subcategories}/${subcategory.id}`;
    expect(product.subcategory).toEqual({ id: subcategory.id, name: "Fundas" });
    await api().delete(subcategoryPath).expect(409);
    await api().patch(subcategoryPath).send({ name: "Estuches" }).expect(200);
    await api()
      .patch(productPath)
      .send({ minStock: 2 })
      .expect(200)
      .expect(({ body }) => expect(body.subcategory.name).toBe("Estuches"));
    await api()
      .patch(productPath)
      .send({ categoryId: "c0", subcategoryId: subcategory.id })
      .expect(400);
    await api()
      .patch(productPath)
      .send({ categoryId: "c0" })
      .expect(200)
      .expect(({ body }) => expect(body.subcategory).toBeNull());
    await api().delete(subcategoryPath).expect(200);
    await api().delete(`${path}/${parent.id}`).expect(200);
  });

  it("persists optional fiscal and address details on a supplier", async () => {
    const http = request(app.getHttpServer());
    const details = {
      tradeName: "Nombre comercial QA",
      taxCategory: "RESPONSABLE INSCRIPTO",
      documentType: "CUIT",
      documentNumber: "01-2345678",
      taxId: "20123456786",
      province: "Chaco",
      locality: "Resistencia",
      address: "Calle QA 123",
    };
    const { body: supplier } = await http
      .post("/api/suppliers")
      .send({ name: "Proveedor QA fiscal", phone: "-", ...details })
      .expect(201);
    expect(supplier).toMatchObject(details);
    await http
      .patch(`/api/suppliers/${supplier.id}`)
      .send({ address: " ", locality: " Barranqueras " })
      .expect(200);
    const { body } = await http
      .get(`/api/suppliers/${supplier.id}`)
      .expect(200);
    expect(body).toMatchObject({
      ...details,
      address: null,
      locality: "Barranqueras",
    });
  });

  it("updates supplier status", async () => {
    await request(app.getHttpServer())
      .patch("/api/suppliers/s2/status")
      .send({ active: false })
      .expect(200);

    const response = await request(app.getHttpServer())
      .get("/api/suppliers?activeOnly=true")
      .expect(200);

    expect(
      response.body.map((supplier: { id: string }) => supplier.id),
    ).not.toContain("s2");
  });
});

const excelMime =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function makeProductWorkbook(
  rows: Array<Array<string | number>>,
  [code, category, subcategory] = ["Código", "Rubro", "Subrubro"],
  extraHeaders: string[] = [],
) {
  const columns = [
    "Nombre",
    code,
    category,
    subcategory,
    "Proveedor",
    "Precio de costo",
    "Precio de venta",
    "Stock inicial",
    "Stock mínimo",
    "Requiere modelo de celular",
    ...extraHeaders,
  ];
  const namespace = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const relationships =
    "http://schemas.openxmlformats.org/package/2006/relationships";
  const documentRelationships =
    "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const sheetData = [columns, ...rows].map((row, rowIndex) => {
    const number = rowIndex + 1;
    const cells = row.map((value, index) => {
      const ref = String.fromCharCode(65 + index) + number;
      return typeof value === "number"
        ? `<c r="${ref}"><v>${value}</v></c>`
        : `<c r="${ref}" t="inlineStr"><is><t>${value.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</t></is></c>`;
    });
    return `<row r="${number}">${cells.join("")}</row>`;
  });
  return Buffer.from(
    zipSync({
      "[Content_Types].xml": strToU8(
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
      ),
      "_rels/.rels": strToU8(
        `<Relationships xmlns="${relationships}"><Relationship Id="rId1" Type="${documentRelationships}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
      ),
      "xl/workbook.xml": strToU8(
        `<workbook xmlns="${namespace}" xmlns:r="${documentRelationships}"><sheets><sheet name="Productos" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      ),
      "xl/_rels/workbook.xml.rels": strToU8(
        `<Relationships xmlns="${relationships}"><Relationship Id="rId1" Type="${documentRelationships}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
      ),
      "xl/worksheets/sheet1.xml": strToU8(
        `<worksheet xmlns="${namespace}"><sheetData>${sheetData.join("")}</sheetData></worksheet>`,
      ),
    }),
  );
}
