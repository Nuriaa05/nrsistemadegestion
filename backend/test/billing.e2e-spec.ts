import { INestApplication, ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { ArcaClient, ArcaSoapFault } from "../src/modules/billing/arca-client";
import {
  BillingCredentials,
  type BillingState,
} from "../src/modules/billing/billing-credentials";
import {
  createSeededTestDatabase,
  type SeededTestDatabase,
} from "./prisma-test-database";

describe("Facturación C", () => {
  let app: INestApplication;
  let db: SeededTestDatabase;
  let state: BillingState;
  const authorization = {
    kind: "authorized" as const,
    cae: "74000000000001",
    expiresAt: "2029-12-31",
  };
  const arca = {
    login: jest.fn(),
    lookupRecipient: jest.fn(),
    pointOfSaleEnabled: jest.fn(),
    latest: jest.fn(),
    issue: jest.fn(),
    consult: jest.fn(),
    recipientConditions: jest.fn(),
  };

  beforeAll(async () => {
    db = await createSeededTestDatabase();
    process.env.DATABASE_URL = db.url;
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(BillingCredentials)
      .useValue({
        read: async () => state,
        write: async (next: BillingState) => {
          state = next;
        },
      })
      .overrideProvider(ArcaClient)
      .useValue(arca)
      .compile();
    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );
    await app.init();
  });

  beforeEach(async () => {
    jest.resetAllMocks();
    state = { environment: "homologation", profiles: {} };
    arca.recipientConditions.mockResolvedValue([
      { id: 5, name: "Consumidor final" },
    ]);
    arca.latest.mockResolvedValue(0);
    await db.prisma.fiscalAttempt.deleteMany();
    await db.prisma.fiscalDocument.deleteMany({ where: { type: 13 } });
    await db.prisma.fiscalDocument.deleteMany();
  });

  afterAll(async () => {
    await app?.close();
    await db?.cleanup();
  });

  it("deja la facturación desactivada al instalar y conserva la venta comercial", async () => {
    const sale = await request(app.getHttpServer())
      .post("/api/sales")
      .send({
        deliveryStatus: "Pendiente",
        paymentMethodId: "pm5",
        items: [{ productId: "p1", qty: 1 }],
      })
      .expect(201);

    const settings = await request(app.getHttpServer())
      .get("/api/billing/settings")
      .expect(200);
    expect(settings.body).toMatchObject({
      enabled: false,
      environment: "homologation",
    });
    await request(app.getHttpServer())
      .post(`/api/billing/sales/${sale.body.id}/invoice`)
      .send({
        operationId: "invoice-test",
        environment: "homologation",
        recipient: { vatCondition: 5, documentType: 99, documentNumber: "0" },
      })
      .expect(409);
    await expect(
      db.prisma.sale.findUnique({ where: { id: sale.body.id } }),
    ).resolves.toMatchObject({
      status: "Confirmada",
      totalAmountCents: sale.body.totalAmountCents,
    });
  });

  function enableBilling() {
    state.profiles.homologation = {
      enabled: true,
      certificate: "fixture",
      privateKey: "fixture",
      issuer: {
        cuit: "30000000007",
        name: "Comercio de prueba",
        address: "Calle 1",
        grossIncome: "Exento",
        activityStart: "2025-01-01",
        pointOfSale: 8,
      },
      ticket: {
        token: "mock-token",
        sign: "mock-signature",
        expiresAt: "2099-01-01T00:00:00Z",
      },
    };
    return state.profiles.homologation;
  }

  it("consulta el padrón con un ticket separado y sin emitir", async () => {
    const profile = enableBilling();
    const invoiceTicket = profile.ticket;
    const registryTicket = {
      token: "registry-token",
      sign: "registry-signature",
      expiresAt: "2099-01-01T00:00:00Z",
    };
    arca.login.mockResolvedValue(registryTicket);
    arca.lookupRecipient.mockResolvedValue({
      cuit: "30000000007",
      name: "Comercio de prueba",
      address: "Calle 1",
      vatCondition: 1,
    });
    const lookup = () =>
      request(app.getHttpServer())
        .post("/api/billing/recipient-lookup")
        .send({ cuit: "30-00000000-7", environment: "homologation" });

    const response = await lookup()
      .expect("Cache-Control", "no-store")
      .expect(200);
    await lookup().expect(200);
    expect(response.body).toEqual({
      cuit: "30000000007",
      name: "Comercio de prueba",
      address: "Calle 1",
      vatCondition: 1,
    });
    expect(arca.login).toHaveBeenCalledTimes(1);
    expect(arca.login).toHaveBeenCalledWith(
      "homologation",
      profile,
      "ws_sr_constancia_inscripcion",
    );
    expect(arca.lookupRecipient).toHaveBeenCalledWith(
      "homologation",
      profile.issuer.cuit,
      registryTicket,
      "30000000007",
    );
    expect(profile.ticket).toEqual(invoiceTicket);
    expect(arca.issue).not.toHaveBeenCalled();
  });

  it("rechaza CUIT inválido, cambio de ambiente y consultas desde otro sitio", async () => {
    enableBilling();
    const lookup = () =>
      request(app.getHttpServer()).post("/api/billing/recipient-lookup");
    await lookup()
      .send({ cuit: "30000000008", environment: "homologation" })
      .expect(400);
    await lookup()
      .send({ cuit: "30000000007", environment: "production" })
      .expect(409);
    await lookup()
      .set("Origin", "https://otro-sitio.example")
      .send({ cuit: "30000000007", environment: "homologation" })
      .expect(403);
    expect(arca.login).not.toHaveBeenCalled();
    expect(arca.lookupRecipient).not.toHaveBeenCalled();
  });

  it("indica cuándo falta autorizar el servicio de padrón", async () => {
    const profile = enableBilling();
    arca.login.mockRejectedValue(new ArcaSoapFault("ns1:coe.notAuthorized"));

    const result = await request(app.getHttpServer())
      .post("/api/billing/recipient-lookup")
      .send({ cuit: "30000000007", environment: "homologation" })
      .expect(409);
    expect(result.body.message).toContain(
      "autorización para Consulta a Padrón",
    );
    expect(profile.registryTicket).toBeUndefined();
    expect(arca.lookupRecipient).not.toHaveBeenCalled();
    expect(arca.issue).not.toHaveBeenCalled();
  });

  it("prueba la conexión de homologación consultando la serie de Factura C", async () => {
    enableBilling().enabled = false;
    arca.pointOfSaleEnabled.mockRejectedValue(
      new Error("602 · Sin Resultados: - Metodo FEParamGetPtosVenta"),
    );

    const { body } = await request(app.getHttpServer())
      .post("/api/billing/test-connection")
      .send({})
      .expect(200);

    expect(body).toEqual({
      environment: "homologation",
      pointOfSale: 8,
      ok: true,
    });
    expect(arca.latest).toHaveBeenCalledWith(
      "homologation",
      state.profiles.homologation,
      11,
    );
    expect(arca.issue).not.toHaveBeenCalled();
  });

  it("requiere un punto de venta habilitado para CAE al probar producción", async () => {
    state.profiles.production = enableBilling();
    state.environment = "production";
    arca.pointOfSaleEnabled.mockResolvedValue(false);

    await request(app.getHttpServer())
      .post("/api/billing/test-connection")
      .send({})
      .expect(400);

    expect(arca.pointOfSaleEnabled).toHaveBeenCalledWith(
      "production",
      state.profiles.production,
    );
  });

  const createSale = () =>
    request(app.getHttpServer())
      .post("/api/sales")
      .send({
        deliveryStatus: "Pendiente",
        paymentMethodId: "pm5",
        items: [{ productId: "p1", qty: 1 }],
      })
      .expect(201);

  const sendInvoice = (
    saleId: string,
    operationId: string,
    buyer?: { name: string; address: string },
  ) =>
    request(app.getHttpServer())
      .post(`/api/billing/sales/${saleId}/invoice`)
      .send({
        operationId,
        environment: "homologation",
        recipient: { vatCondition: 5, documentType: 99, documentNumber: "0", ...buyer },
      });

  it.each([false, true])(
    "cobra el mismo precio final con o sin revisión de la factura (%s)",
    async (reviewInvoice) => {
      enableBilling();
      arca.issue.mockResolvedValue(authorization);
      const http = request(app.getHttpServer());
      const product = await db.prisma.product.findUniqueOrThrow({
        where: { id: "p1" },
      });
      await db.prisma.product.update({
        where: { id: product.id },
        data: { priceAmountCents: 1_239_669 },
      });
      try {
        const input = {
          applyRetailPricing: true,
          paymentMethodId: "pm1",
          deliveryStatus: "Pendiente",
          items: [{ productId: product.id, qty: 1 }],
          cashReceivedAmountCents: 1_600_000,
        };
        const { body: quote } = await http
          .post("/api/sales/quote")
          .send(input)
          .expect(200);
        expect(quote).toMatchObject({
          pricing: {
            lines: [
              expect.objectContaining({
                retailBasePriceAmountCents: 1_239_669,
              }),
            ],
          },
          subtotalAmountCents: 1_499_999,
          totalAmountCents: 1_500_000,
          changeAmountCents: 100_000,
        });
        const { body: sale } = await http
          .post("/api/sales")
          .send({
            ...input,
            reviewInvoice,
            expectedPricingFingerprint: quote.pricing.fingerprint,
          })
          .expect(201);
        expect(sale.totalAmountCents).toBe(quote.totalAmountCents);
        const { body: receipt } = await http
          .get(`/api/sales/${sale.id}/receipt`)
          .expect(200);
        expect(receipt.totals.totalAmountCents).toBe(1_500_000);
        if (reviewInvoice) {
          const { body: invoice } = await sendInvoice(
            sale.id,
            "retail-rounding-factura",
          ).expect(200);
          expect(invoice.snapshot.totalAmountCents).toBe(sale.totalAmountCents);
        }
      } finally {
        await db.prisma.product.update({
          where: { id: product.id },
          data: { priceAmountCents: product.priceAmountCents },
        });
      }
    },
  );

  it("activa el modo para ventas nuevas y conserva la factura al recuperar una venta", async () => {
    enableBilling();
    const previous = await createSale();
    await request(app.getHttpServer())
      .patch("/api/billing/automatic")
      .send({ environment: "homologation", automatic: true })
      .expect(200)
      .expect(({ body }) => expect(body.automatic).toBe(true));
    arca.issue.mockResolvedValue(authorization);
    const save = () =>
      request(app.getHttpServer())
        .post("/api/sales")
        .send({
          operationId: "automatic-checkout-1",
          deliveryStatus: "Pendiente",
          paymentMethodId: "pm5",
          items: [{ productId: "p1", qty: 1 }],
        })
        .expect(201);

    const sale = await save();
    expect(sale.body.automaticBilling).toMatchObject({
      status: "authorized",
      environment: "homologation",
    });
    expect((await save()).body.fiscalDocuments).toEqual([
      { type: 11, status: "authorized", environment: "homologation" },
    ]);
    expect(arca.issue).toHaveBeenCalledTimes(1);
    expect(
      await db.prisma.fiscalDocument.count({
        where: { saleId: previous.body.id },
      }),
    ).toBe(0);
  });

  it("reserva la emisión para la revisión explícita desde Nueva venta", async () => {
    enableBilling();
    await request(app.getHttpServer())
      .patch("/api/billing/automatic")
      .send({ environment: "homologation", automatic: true })
      .expect(200);
    arca.issue.mockResolvedValue(authorization);
    const save = () =>
      request(app.getHttpServer())
        .post("/api/sales")
        .send({
          operationId: "review-invoice-at-checkout",
          reviewInvoice: true,
          deliveryStatus: "Pendiente",
          paymentMethodId: "pm5",
          items: [{ productId: "p1", qty: 1 }],
        })
        .expect(201);

    const { body: sale } = await save();
    expect(sale).toMatchObject({ status: "Confirmada", fiscalDocuments: [] });
    expect((await save()).body.id).toBe(sale.id);
    expect(arca.issue).not.toHaveBeenCalled();

    const { body: invoice } = await sendInvoice(
      sale.id,
      "checkout-confirm-invoice",
    ).expect(200);
    expect(invoice.status).toBe("authorized");
    const retried = await sendInvoice(
      sale.id,
      "checkout-confirm-invoice",
    ).expect(200);
    expect(retried.body.id).toBe(invoice.id);
    expect(arca.issue).toHaveBeenCalledTimes(1);
  });

  it("conserva la venta si el destinatario requiere revisión o ARCA devuelve un estado incierto", async () => {
    const profile = enableBilling();
    await request(app.getHttpServer())
      .patch("/api/billing/automatic")
      .send({ environment: "homologation", automatic: true })
      .expect(200);
    arca.issue.mockRejectedValueOnce(new Error("Conexión interrumpida"));
    arca.consult.mockResolvedValue(null);
    const named = await request(app.getHttpServer())
      .post("/api/sales")
      .send({
        customerName: "Cliente de prueba",
        deliveryStatus: "Pendiente",
        paymentMethodId: "pm5",
        items: [{ productId: "p1", qty: 1 }],
      })
      .expect(201);
    expect(named.body.automaticBilling.status).toBe("skipped");
    expect(arca.issue).not.toHaveBeenCalled();

    const saved = await createSale();
    expect(saved.body.automaticBilling.status).toBe("pending");
    expect(saved.body.status).toBe("Confirmada");
    expect(arca.issue).toHaveBeenCalledTimes(1);
    expect(arca.latest).toHaveBeenCalledWith("homologation", profile, 11);
  });

  it("recupera una autorización después de un corte sin volver a emitir", async () => {
    enableBilling();
    const { body: sale } = await createSale();
    arca.issue.mockRejectedValueOnce(new Error("La respuesta se perdió"));
    const buyer = { name: "Cliente <Prueba>", address: "Pasaje de prueba 114" };
    const attempt = await sendInvoice(sale.id, "cut-invoice-1", buyer).expect(200);
    expect(attempt.body).toMatchObject({ status: "pending", cae: null });
    const anotherSale = await createSale();
    await sendInvoice(anotherSale.body.id, "cut-invoice-2").expect(409);
    await request(app.getHttpServer())
      .post(`/api/sales/${sale.id}/cancel`)
      .send({})
      .expect(409);
    await request(app.getHttpServer())
      .get(`/api/billing/documents/${attempt.body.id}/print`)
      .expect(404);
    await request(app.getHttpServer())
      .get(`/api/billing/documents/${attempt.body.id}/pdf`)
      .expect(404);

    arca.consult.mockResolvedValueOnce(authorization);
    const confirmed = await request(app.getHttpServer())
      .post(`/api/billing/documents/${attempt.body.id}/reconcile`)
      .send({})
      .expect(200);
    expect(confirmed.body).toMatchObject({
      status: "authorized",
      number: "00008-00000001",
      snapshot: {
        totalAmountCents: sale.totalAmountCents,
        recipient: { documentType: 99, documentNumber: "0", ...buyer },
      },
    });
    expect(arca.issue).toHaveBeenCalledTimes(1);
    const printed = await request(app.getHttpServer())
      .get(`/api/billing/documents/${attempt.body.id}/print`)
      .expect(200);
    expect(printed.text).toContain("HOMOLOGACIÓN");
    expect(printed.text).toContain(authorization.cae);
    expect(printed.text).toContain("data:image/png;base64");
    expect(printed.text).toContain("Cliente &lt;Prueba&gt;");
    expect(printed.text).toContain(buyer.address);

    const pdf = await request(app.getHttpServer())
      .get(`/api/billing/documents/${confirmed.body.id}/pdf`)
      .expect("Content-Type", "application/pdf")
      .expect("Cache-Control", "no-store")
      .expect(
        "Content-Disposition",
        'attachment; filename="Factura-C-00008-00000001.pdf"',
      )
      .buffer(true)
      .parse((response, done) => {
        const parts: Buffer[] = [];
        response.on("data", (part: Buffer) => parts.push(part));
        response.on("end", () => done(null, Buffer.concat(parts)));
      })
      .expect(200);
    expect(pdf.body.subarray(0, 5).toString()).toBe("%PDF-");
    expect(arca.issue).toHaveBeenCalledTimes(1);
  });

  it("coordina emisiones concurrentes y aplica una nota de crédito autorizada una sola vez", async () => {
    enableBilling();
    arca.issue.mockResolvedValue(authorization);
    const { body: sale } = await createSale();
    const [first, duplicate] = await Promise.all([
      sendInvoice(sale.id, "parallel-1").expect(200),
      sendInvoice(sale.id, "parallel-2").expect(200),
    ]);
    expect(first.body.id).toBe(duplicate.body.id);
    expect(arca.issue).toHaveBeenCalledTimes(1);
    await request(app.getHttpServer())
      .post(`/api/sales/${sale.id}/cancel`)
      .send({})
      .expect(409);

    const sendCredit = () =>
      request(app.getHttpServer())
        .post(`/api/billing/sales/${sale.id}/credit-note`)
        .send({
          operationId: "credit-test-1",
          environment: "homologation",
          reason: "Anulación total de prueba",
        })
        .expect(200);
    const { body: credit } = await sendCredit();
    expect(credit).toMatchObject({
      type: 13,
      status: "authorized",
      cancellationPending: false,
    });
    expect(credit.snapshot.associated).toMatchObject({
      pointOfSale: 8,
      number: 1,
    });
    expect((await sendCredit()).body.id).toBe(credit.id);
    expect(arca.issue).toHaveBeenCalledTimes(2);
    await expect(
      db.prisma.sale.findUnique({ where: { id: sale.id } }),
    ).resolves.toMatchObject({
      status: "Anulada",
      cancelReason: "Anulación total de prueba",
    });
  });

  it("conserva el rechazo y acepta una corrección sin saltar un número", async () => {
    enableBilling();
    const { body: sale } = await createSale();
    arca.issue
      .mockResolvedValueOnce({
        kind: "rejected",
        message: "Revisá el receptor",
      })
      .mockResolvedValueOnce(authorization);
    const rejected = await sendInvoice(sale.id, "rejected-1").expect(200);
    expect(rejected.body).toMatchObject({
      status: "rejected",
      message: "Revisá el receptor",
      number: null,
    });
    await sendInvoice(sale.id, "rejected-1").expect(200);
    const corrected = await sendInvoice(sale.id, "corrected-1").expect(200);
    expect(corrected.body).toMatchObject({
      id: rejected.body.id,
      status: "authorized",
      number: "00008-00000001",
    });
    expect(arca.issue).toHaveBeenCalledTimes(2);
    await expect(
      db.prisma.fiscalAttempt.count({
        where: { documentId: rejected.body.id },
      }),
    ).resolves.toBe(2);
  });

  it("bloquea la emisión cuando la numeración de ARCA es posterior a la base", async () => {
    enableBilling();
    const { body: sale } = await createSale();
    arca.latest.mockResolvedValueOnce(7);
    await sendInvoice(sale.id, "stale-database-1").expect(409);
    expect(arca.issue).not.toHaveBeenCalled();
    await expect(db.prisma.fiscalDocument.count()).resolves.toBe(0);
  });

  it("rechaza una confirmación revisada antes de cambiar el ambiente", async () => {
    enableBilling();
    const { body: sale } = await createSale();
    state.environment = "production";
    const response = await sendInvoice(sale.id, "stale-environment-1").expect(
      409,
    );
    expect(response.body.message).toContain("Cambió el ambiente");
    expect(arca.issue).not.toHaveBeenCalled();
  });

  it("impide iniciar una operación fiscal desde un sitio externo", async () => {
    await request(app.getHttpServer())
      .post("/api/billing/documents/sample/reconcile")
      .set("Origin", "https://example.org")
      .send({})
      .expect(403);
  });
});
