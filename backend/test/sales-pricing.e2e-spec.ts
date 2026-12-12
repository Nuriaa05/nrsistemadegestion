import { INestApplication, ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";

import { AppModule } from "../src/app.module";
import {
  createSeededTestDatabase,
  type SeededTestDatabase,
} from "./prisma-test-database";

describe("Authoritative sale pricing endpoints", () => {
  let app: INestApplication;
  let db: SeededTestDatabase;

  beforeAll(async () => {
    db = await createSeededTestDatabase();
    process.env.DATABASE_URL = db.url;

    await db.prisma.coupon.createMany({
      data: [
        {
          code: "VERANO10",
          discountType: "Percentage",
          discountBasisPoints: 1_000,
          enabled: true,
        },
        {
          code: "INACTIVO",
          discountType: "FixedAmount",
          discountAmountCents: 10_000,
          enabled: false,
        },
      ],
    });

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

  it("quotes exact server values without persisting sales or stock movements", async () => {
    const response = await request(app.getHttpServer())
      .post("/api/sales/quote")
      .send({
        deliveryStatus: "Entregado",
        paymentMethodId: "pm5",
        couponCode: " verano10 ",
        items: [{ productId: "p1", qty: 1 }],
      })
      .expect(200);

    expect(response.body).toMatchObject({
      couponCode: "VERANO10",
      couponType: "Percentage",
      couponBasisPoints: 1_000,
      couponValueAmountCents: null,
      subtotalAmountCents: 268_000,
      discountAmountCents: 26_800,
      netAmountCents: 241_200,
      surchargeBasisPoints: 250,
      surchargeAmountCents: 6_030,
      totalAmountCents: 247_230,
      cashReceivedAmountCents: null,
      changeAmountCents: null,
      cashShortfallAmountCents: 0,
    });
    await expect(db.prisma.sale.count()).resolves.toBe(0);
    await expect(db.prisma.stockMovement.count()).resolves.toBe(0);
  });

  it("recalculates and persists immutable pricing snapshots on creation", async () => {
    const response = await request(app.getHttpServer())
      .post("/api/sales")
      .send({
        deliveryStatus: "Pendiente",
        paymentMethodId: "pm5",
        couponCode: "VERANO10",
        items: [{ productId: "p1", qty: 1 }],
      })
      .expect(201);

    expect(response.body).toMatchObject({
      payment: "Tarjeta Debito",
      couponCode: "VERANO10",
      couponType: "Percentage",
      couponBasisPoints: 1_000,
      couponValueAmountCents: null,
      subtotalAmountCents: 268_000,
      discountAmountCents: 26_800,
      netAmountCents: 241_200,
      surchargeBasisPoints: 250,
      surchargeAmountCents: 6_030,
      totalAmountCents: 247_230,
      cashReceivedAmountCents: null,
      changeAmountCents: null,
      cashShortfallAmountCents: 0,
    });

    await expect(
      db.prisma.sale.findUniqueOrThrow({ where: { id: response.body.id } }),
    ).resolves.toMatchObject({
      paymentMethodName: "Tarjeta Debito",
      couponCode: "VERANO10",
      couponType: "Percentage",
      couponBasisPoints: 1_000,
      couponValueAmountCents: null,
      subtotalAmountCents: 268_000,
      discountAmountCents: 26_800,
      surchargeBasisPoints: 250,
      surchargeAmountCents: 6_030,
      totalAmountCents: 247_230,
      cashReceivedAmountCents: null,
      changeAmountCents: null,
    });
  });

  it("rejects inactive coupons and invalid cash payloads", async () => {
    const baseInput = {
      deliveryStatus: "Entregado",
      items: [{ productId: "p2", qty: 1 }],
    };

    await request(app.getHttpServer())
      .post("/api/sales/quote")
      .send({
        ...baseInput,
        paymentMethodId: "pm5",
        couponCode: "INACTIVO",
      })
      .expect(400);

    await request(app.getHttpServer())
      .post("/api/sales")
      .send({ ...baseInput, paymentMethodId: "pm1" })
      .expect(400);

    await request(app.getHttpServer())
      .post("/api/sales")
      .send({
        ...baseInput,
        paymentMethodId: "pm1",
        cashReceivedAmountCents: 1,
      })
      .expect(400);

    await request(app.getHttpServer())
      .post("/api/sales")
      .send({
        ...baseInput,
        paymentMethodId: "pm5",
        cashReceivedAmountCents: 1_000_000,
      })
      .expect(400);
  });

  it("rejects client-authored prices and totals", async () => {
    await request(app.getHttpServer())
      .post("/api/sales/quote")
      .send({
        deliveryStatus: "Entregado",
        paymentMethodId: "pm5",
        totalAmountCents: 1,
        items: [
          {
            productId: "p2",
            qty: 1,
            unitPriceAmountCents: 1,
          },
        ],
      })
      .expect(400);
  });

  it("registers cuts against shared stock and keeps the cut sheets out of stock on cancellation", async () => {
    const http = request(app.getHttpServer());
    const original = await db.prisma.product.findUniqueOrThrow({
      where: { id: "p1" },
    });
    const sheetInput = {
      categoryId: original.categoryId,
      costAmountCents: 1_000,
      priceAmountCents: 2_000,
      marginPct: 100,
      physicalStock: 4,
      minStock: 1,
      requiresCutModel: true,
    };
    const { body: sheet } = await http
      .post("/api/products")
      .send({ ...sheetInput, name: "Hidrogel mate", barcode: "QA-HIDROGEL-MATE" })
      .expect(201);
    const { body: uv } = await http
      .post("/api/products")
      .send({
        ...sheetInput,
        name: "Hidrogel UV",
        barcode: "QA-HIDROGEL-UV",
        physicalStock: 3,
        priceAmountCents: 3_000,
      })
      .expect(201);
    const cuts = [
      { model: "iPhone 13", qty: 1 },
      { model: "Moto G54", qty: 1 },
    ];
    const input = {
      reviewInvoice: true,
      deliveryStatus: "Entregado",
      paymentMethodId: "pm5",
      items: [
        { productId: sheet.id, qty: 2 },
        { productId: "p1", qty: 1 },
      ],
    };
    await http.post("/api/sales/quote").send(input).expect(200);
    await http.post("/api/sales").send(input).expect(400);
    await http
      .post("/api/sales")
      .send({
        ...input,
        items: [
          {
            productId: sheet.id,
            qty: 2,
            cutModels: [{ model: "iPhone 13", qty: 1 }],
          },
        ],
      })
      .expect(400);
    await http
      .post("/api/sales")
      .send({
        ...input,
        items: [{ productId: "p1", qty: 2, cutModels: cuts }],
      })
      .expect(400);
    const valid = {
      ...input,
      items: [
        { productId: sheet.id, qty: 1, cutModels: [cuts[0]] },
        { productId: sheet.id, qty: 1, cutModels: [cuts[1]] },
        { productId: uv.id, qty: 1, cutModels: [cuts[0]] },
        input.items[1],
      ],
    };
    await http
      .post("/api/sales")
      .send({ ...valid, deliveryStatus: "Pendiente" })
      .expect(400);
    const { body: sale } = await http
      .post("/api/sales")
      .send(valid)
      .expect(201);
    expect(sale.items).toContainEqual(
      expect.objectContaining({ productId: sheet.id, qty: 2, cutModels: cuts }),
    );
    const { body: report } = await http.get("/api/sales/cuts").expect(200);
    const saleDate = Date.parse(sale.date);
    const from = new Date(saleDate).toISOString();
    const to = new Date(saleDate + 1).toISOString();
    const { body: inRange } = await http
      .get("/api/sales/cuts")
      .query({ from, to })
      .expect(200);
    expect(inRange).toContainEqual(
      expect.objectContaining({ productId: sheet.id, model: "iPhone 13", sold: 1 }),
    );
    const { body: beforeSale } = await http
      .get("/api/sales/cuts")
      .query({ from: new Date(saleDate - 1).toISOString(), to: from })
      .expect(200);
    expect(beforeSale).toEqual([]);
    await http.get("/api/sales/cuts").query({ from }).expect(400);
    expect(
      report.filter((entry: { model: string }) => entry.model === "iPhone 13"),
    ).toEqual(
      expect.arrayContaining([
        {
          productId: sheet.id,
          productName: "Hidrogel mate",
          model: "iPhone 13",
          sold: 1,
          discarded: 0,
          revenueAmountCents: 2_000,
        },
        {
          productId: uv.id,
          productName: "Hidrogel UV",
          model: "iPhone 13",
          sold: 1,
          discarded: 0,
          revenueAmountCents: 3_000,
        },
      ]),
    );
    await http
      .patch(`/api/products/${sheet.id}`)
      .send({ requiresCutModel: false })
      .expect(200);
    await http
      .post(`/api/sales/${sale.id}/cancel`)
      .send({ reason: "Devolución" })
      .expect(200);
    await http
      .post(`/api/sales/${sale.id}/cancel`)
      .send({ reason: "Devolución" })
      .expect(409);
    await expect(
      db.prisma.product.findUniqueOrThrow({ where: { id: sheet.id } }),
    ).resolves.toMatchObject({ physicalStock: 2 });
    await expect(
      db.prisma.product.findUniqueOrThrow({ where: { id: uv.id } }),
    ).resolves.toMatchObject({ physicalStock: 2 });
    await expect(
      db.prisma.product.findUniqueOrThrow({ where: { id: "p1" } }),
    ).resolves.toMatchObject({ physicalStock: original.physicalStock });
    await expect(
      db.prisma.stockMovement.findMany({
        where: { sourceId: sale.id, productId: sheet.id },
      }),
    ).resolves.toEqual([
      expect.objectContaining({
        physicalDelta: -2,
        note: "Descarte de láminas cortadas · Devolución",
      }),
    ]);
    const { body: afterCancel } = await http.get("/api/sales/cuts").expect(200);
    const { body: discardedInRange } = await http
      .get("/api/sales/cuts")
      .query({ from, to })
      .expect(200);
    expect(discardedInRange).toContainEqual(
      expect.objectContaining({ productId: uv.id, sold: 0, discarded: 1 }),
    );
    expect(afterCancel).toContainEqual(
      expect.objectContaining({
        model: "Moto G54",
        sold: 0,
        discarded: 1,
        revenueAmountCents: 0,
      }),
    );
    expect(afterCancel).toContainEqual(
      expect.objectContaining({
        productId: uv.id,
        model: "iPhone 13",
        sold: 0,
        discarded: 1,
        revenueAmountCents: 0,
      }),
    );
  });

  it("keeps a manual base price in the sale and receipt without changing the catalog", async () => {
    const http = request(app.getHttpServer());
    const product = await db.prisma.product.findUniqueOrThrow({
      where: { id: "p1" },
    });
    const input = {
      applyRetailPricing: true,
      paymentMethodId: "pm1",
      deliveryStatus: "Pendiente",
      cashReceivedAmountCents: 1_600_000,
      items: [{ productId: product.id, qty: 1, manualBasePriceAmountCents: 1_239_669 }],
    };
    const { body: quote } = await http.post("/api/sales/quote").send(input).expect(200);
    expect(quote).toMatchObject({
      subtotalAmountCents: 1_499_999,
      totalAmountCents: 1_500_000,
      changeAmountCents: 100_000,
      pricing: {
        lines: [expect.objectContaining({ retailBasePriceAmountCents: 1_239_669 })],
      },
    });
    const payload = { ...input, expectedPricingFingerprint: quote.pricing.fingerprint };
    await http.post("/api/sales").send({
      ...payload,
      items: [{ ...input.items[0], manualBasePriceAmountCents: 1_239_670 }],
    }).expect(409);
    await http.post("/api/sales/quote").send({
      ...input,
      items: [{ ...input.items[0], manualBasePriceAmountCents: -1 }],
    }).expect(400);

    const { body: sale } = await http.post("/api/sales").send(payload).expect(201);
    const { body: receipt } = await http.get(`/api/sales/${sale.id}/receipt`).expect(200);
    expect(receipt.totals.totalAmountCents).toBe(1_500_000);
    expect(sale.items).toEqual([
      expect.objectContaining({ unitPriceAmountCents: 1_499_999 }),
    ]);
    await expect(db.prisma.product.findUniqueOrThrow({
      where: { id: product.id },
    })).resolves.toMatchObject({ priceAmountCents: product.priceAmountCents });
  });

  it("accepts and reloads optional customer details through the sale endpoints", async () => {
    const response = await request(app.getHttpServer())
      .post("/api/sales")
      .send({
        deliveryStatus: "Pendiente",
        paymentMethodId: "pm2",
        items: [{ productId: "p3", qty: 1 }],
        customerName: "  María López  ",
        customerPhone: "  +54 9 362 412-3456  ",
      })
      .expect(201);
    const expected = {
      customerName: "María López",
      customerPhone: "+54 9 362 412-3456",
    };

    expect(response.body).toMatchObject(expected);
    const loaded = await request(app.getHttpServer())
      .get(`/api/sales/${response.body.id}`)
      .expect(200);
    expect(loaded.body).toMatchObject(expected);
    const receipt = await request(app.getHttpServer())
      .get(`/api/sales/${response.body.id}/receipt`)
      .expect(200);
    expect(receipt.body.sale).toMatchObject(expected);
  });

  it("prices film models and consumes their shared pack without restocking cut sheets", async () => {
    const http = request(app.getHttpServer());
    const category = await db.prisma.category.findFirstOrThrow();
    const subcategory = await db.prisma.subcategory.create({
      data: { name: "Film mate de prueba", categoryId: category.id },
    });
    await http.patch(`/api/settings/categories/${category.id}/subcategories/${subcategory.id}`)
      .send({ name: subcategory.name, filmBasePriceAmountCents: 10_000 })
      .expect(200);
    const base = {
      categoryId: category.id,
      subcategoryId: subcategory.id,
      costAmountCents: 2000,
      priceAmountCents: 0,
      marginPct: 0,
      minStock: 0,
    };
    const { body: pack } = await http.post("/api/products")
      .send({ ...base, name: "Pack mate de prueba", barcode: "QA-PACK-MATE", physicalStock: 3 }).expect(201);
    await db.prisma.$executeRaw`UPDATE Product SET isFilmPack=1,saleEnabled=0 WHERE id=${pack.id}`;
    const { body: original } = await http
      .post("/api/products")
      .send({
        ...base,
        name: "Mate Moto G54",
        barcode: "QA-MATE-1",
        compatiblePhoneModel: "Moto G54",
        physicalStock: 0,
      })
      .expect(201);
    await db.prisma.product.update({
      where: { id: original.id },
      data: { filmPackId: pack.id, requiresCutModel: true },
    });
    const copy = {
      ...base,
      name: "Lámina mate",
      barcode: "QA-MATE-2",
      sourceFilmProductId: original.id,
      compatiblePhoneModel: "  iPhone   15  ",
      filmPriceOverrideAmountCents: 20_000,
      physicalStock: 0,
    };
    await http
      .post("/api/products")
      .send({ ...copy, compatiblePhoneModel: " " })
      .expect(400);
    await http
      .post("/api/products")
      .send({ ...copy, physicalStock: 1 })
      .expect(400);
    await http
      .post("/api/products")
      .send({ ...copy, sourceFilmProductId: "p1" })
      .expect(400);
    await http
      .post("/api/products")
      .send({ ...copy, barcode: original.barcode })
      .expect(409);
    const { body: duplicate } = await http
      .post("/api/products")
      .send(copy)
      .expect(201);
    expect(duplicate).toMatchObject({
      filmPackId: pack.id,
      compatiblePhoneModel: "iPhone 15",
      requiresCutModel: true,
      saleEnabled: true,
      priceAmountCents: 20_000,
      physicalStock: 0,
    });
    await http
      .get("/api/products")
      .query({ q: "iPhone 15" })
      .expect(200)
      .expect(({ body }) => {
        expect(body.map(({ id }: { id: string }) => id)).toEqual([duplicate.id]);
      });
    await expect(db.prisma.product.findUnique({ where: { id: original.id } }))
      .resolves.toMatchObject({ barcode: "QA-MATE-1", compatiblePhoneModel: "Moto G54" });
    const ids = [original.id, duplicate.id];
    const items = ids.map((productId) => ({ productId, qty: 1 }));
    const input = { items, deliveryStatus: "Entregado", paymentMethodId: "pm2", applyRetailPricing: true };
    const { body: quote } = await http.post("/api/sales/quote").send(input).expect(200);
    expect(quote.totalAmountCents).toBe(36_300);
    await http.post("/api/sales").send({
      ...input,
      items: items.map((item) => ({ ...item, qty: 2 })),
    }).expect(409);
    const { body: sale } = await http.post("/api/sales").send({
      ...input,
      expectedPricingFingerprint: quote.pricing.fingerprint,
    }).expect(201);
    expect(sale.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ productId: ids[0], unitPriceAmountCents: 12_100, cutModels: [{ model: "Moto G54", qty: 1 }] }),
      expect.objectContaining({ productId: ids[1], unitPriceAmountCents: 24_200, cutModels: [{ model: "iPhone 15", qty: 1 }] }),
    ]));
    const currentPack = () => db.prisma.product.findUniqueOrThrow({ where: { id: pack.id } });
    await expect(currentPack()).resolves.toMatchObject({ physicalStock: 1 });
    const { body: cuts } = await http.get("/api/sales/cuts").expect(200);
    expect(cuts).toEqual(expect.arrayContaining([
      expect.objectContaining({ productId: pack.id, model: "Moto G54", sold: 1 }),
      expect.objectContaining({ productId: pack.id, model: "iPhone 15", sold: 1 }),
    ]));
    const { body: consumption } = await http.get("/api/reports/product-consumption?range=all").expect(200);
    expect(consumption).toContainEqual(
      expect.objectContaining({ productId: pack.id, directQty: 2 }),
    );
    await http.post("/api/sales").send({
      items: [{ productId: "p3", qty: 1 }],
      deliveryStatus: "Entregado",
      paymentMethodId: "pm2",
    }).expect(201);
    const { body: packs } = await http
      .get("/api/reports/product-consumption?range=all&filmPacksOnly=true")
      .expect(200);
    expect(packs).toEqual([
      expect.objectContaining({
        productId: pack.id,
        name: "Pack mate de prueba",
        deliveredQty: 2,
        totalQty: 2,
      }),
    ]);
    await http.post(`/api/sales/${sale.id}/cancel`).send({}).expect(200);
    await expect(currentPack()).resolves.toMatchObject({ physicalStock: 1 });
    expect(await db.prisma.stockMovement.findMany({
      where: { sourceId: sale.id, sourceType: "Sale" },
    })).toEqual([expect.objectContaining({ productId: pack.id, physicalDelta: -2 })]);
  });

  it("deducts from a shared pack for products with and without a chosen model", async () => {
    const http = request(app.getHttpServer());
    const category = await db.prisma.category.findFirstOrThrow();
    const { body: pack } = await http.post("/api/products").send({
      barcode: "QA-PERSONALIZACION-PACK",
      name: "Pack de vinilo de prueba",
      categoryId: category.id,
      costAmountCents: 1000,
      priceAmountCents: 0,
      marginPct: 0,
      physicalStock: 5,
      minStock: 0,
      saleEnabled: false,
    }).expect(201);
    await db.prisma.product.update({
      where: { id: pack.id },
      data: { isFilmPack: true },
    });
    const tabletId = "lamina-tablet-qa";
    const productIds = ["vinilo-colocacion-qa", "vinilo-sin-colocacion-qa", tabletId];
    await db.prisma.product.createMany({
      data: productIds.map((id) => ({
        id,
        barcode: id,
        name: id,
        categoryId: category.id,
        filmPackId: pack.id,
        priceAmountCents: 0,
        filmPriceOverrideAmountCents: 10_000,
        costAmountCents: 1000,
        marginPct: 0,
        requiresCutModel: id !== tabletId,
      })),
    });
    await http.get(`/api/products/${productIds[0]}`).expect(200).expect(({ body }) => {
      expect(body).toMatchObject({
        saleEnabled: true,
        filmPackId: pack.id,
        compatiblePhoneModel: null,
      });
    });
    await http.patch(`/api/products/${tabletId}`)
      .send({ description: "Sin modelo de corte" })
      .expect(200)
      .expect(({ body }) => {
        expect(body).toMatchObject({
          saleEnabled: true,
          filmPackId: pack.id,
          requiresCutModel: false,
          compatiblePhoneModel: null,
        });
      });
    const input = {
      items: productIds.map((productId) => ({ productId, qty: 1 })),
      deliveryStatus: "Entregado",
      paymentMethodId: "pm2",
    };
    await http.post("/api/sales/quote").send(input).expect(200);
    await http.post("/api/sales").send(input).expect(400).expect(({ body }) => {
      expect(body.message).toContain("Indicá el modelo de celular");
    });
    const models = ["Moto G54", "iPhone 15"];
    const { body: sale } = await http.post("/api/sales").send({
      ...input,
      items: input.items.map((item, index) =>
        item.productId === tabletId
          ? item
          : { ...item, cutModels: [{ model: models[index], qty: 1 }] },
      ),
    }).expect(201);
    expect(sale.items).toEqual(expect.arrayContaining(productIds.slice(0, 2).map((productId, i) =>
      expect.objectContaining({ productId, cutModels: [{ model: models[i], qty: 1 }] })
    )));
    const tabletLine = sale.items.find(({ productId }: { productId: string }) => productId === tabletId);
    expect(tabletLine).toMatchObject({ qty: 1 });
    expect(tabletLine.cutModels).toBeUndefined();
    expect(await db.prisma.stockMovement.findMany({
      where: { sourceType: "Sale", sourceId: sale.id },
    })).toEqual([expect.objectContaining({ productId: pack.id, physicalDelta: -3 })]);
    await http.post(`/api/sales/${sale.id}/cancel`).send({}).expect(200);
    expect(await db.prisma.product.findUnique({ where: { id: pack.id } }))
      .toMatchObject({ physicalStock: 2 });
    const { body: tabletSale } = await http.post("/api/sales").send({
      ...input,
      items: [{ productId: tabletId, qty: 1 }],
    }).expect(201);
    await http.post(`/api/sales/${tabletSale.id}/cancel`).send({}).expect(200);
    expect(await db.prisma.product.findUnique({ where: { id: pack.id } }))
      .toMatchObject({ physicalStock: 1 });
  });

  it.each([
    { customerName: 42 },
    { customerPhone: 3624123456 },
    { customerName: "x".repeat(101) },
    { customerPhone: "1".repeat(41) },
  ])(
    "rejects invalid customer details %j without creating a sale",
    async (customer) => {
      const count = await db.prisma.sale.count();
      await request(app.getHttpServer())
        .post("/api/sales")
        .send({
          deliveryStatus: "Pendiente",
          paymentMethodId: "pm2",
          items: [{ productId: "p3", qty: 1 }],
          ...customer,
        })
        .expect(400);
      await expect(db.prisma.sale.count()).resolves.toBe(count);
    },
  );
});
