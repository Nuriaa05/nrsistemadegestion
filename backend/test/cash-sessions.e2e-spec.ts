import { type INestApplication, ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { BillingCredentials } from "../src/modules/billing/billing-credentials";
import {
  createSeededTestDatabase,
  type SeededTestDatabase,
} from "./prisma-test-database";

describe("Caja diaria", () => {
  let app: INestApplication;
  let db: SeededTestDatabase;

  beforeAll(async () => {
    db = await createSeededTestDatabase();
    process.env.DATABASE_URL = db.url;
    const testingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(BillingCredentials)
      .useValue({
        read: async () => ({ environment: "homologation", profiles: {} }),
      })
      .compile();
    app = testingModule.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ transform: true, whitelist: true }),
    );
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await db?.cleanup();
  });

  const list = () => request(app.getHttpServer()).get("/api/cash-sessions");
  const open = (openingAmountCents: number) =>
    request(app.getHttpServer())
      .post("/api/cash-sessions/open")
      .send({ openingAmountCents });
  const close = (id: string, countedAmountCents: number) =>
    request(app.getHttpServer())
      .post(`/api/cash-sessions/${id}/close`)
      .send({ countedAmountCents });
  const administrative = () =>
    request(app.getHttpServer()).get("/api/administrative-cash");
  const expense = (operationId: string, amountCents: number) =>
    request(app.getHttpServer())
      .post("/api/administrative-cash/expenses")
      .send({ operationId, amountCents, description: "Pago de luz" });

  it("registra apertura y cierre en cero y conserva el historial al reabrir", async () => {
    await open(-1).expect(400);
    const before = await list().expect(200);
    expect(before.body).toMatchObject({ active: null, history: [] });
    const results = await Promise.all([open(0), open(0)]);
    expect(results.map(({ status }) => status).sort()).toEqual([201, 409]);
    const opened = results.find(({ status }) => status === 201)!.body;
    expect((await list().expect(200)).body.active.id).toBe(opened.id);
    const closed = await close(opened.id, 0).expect(200);
    expect(closed.body).toMatchObject({
      openingAmountCents: 0,
      totalCollectedAmountCents: 0,
      countedAmountCents: 0,
      differenceAmountCents: 0,
    });
    expect((await close(opened.id, 0).expect(200)).body).toEqual(closed.body);
    await close(opened.id, 1).expect(409);
    const next = await open(10000).expect(201);
    expect(next.body.id).not.toBe(opened.id);
    expect((await list().expect(200)).body.history).toEqual([closed.body]);
    await close(next.body.id, 10000).expect(200);
  });

  it("suma el importe neto de las ventas en efectivo de la caja y fija el resultado al cerrar", async () => {
    const sale = (cash: boolean) =>
      request(app.getHttpServer())
        .post("/api/sales")
        .send({
          deliveryStatus: "Pendiente",
          paymentMethodId: cash ? "pm1" : "pm2",
          ...(cash ? { cashReceivedAmountCents: 1_000_000 } : {}),
          items: [{ productId: "p1", qty: 1 }],
        })
        .expect(201);
    const cancel = (id: string) =>
      request(app.getHttpServer()).post(`/api/sales/${id}/cancel`).send({});
    await sale(true);
    const { body: opened } = await open(50_000).expect(201);
    const { body: cashSale } = await sale(true);
    const { body: cancelledSale } = await sale(true);
    await sale(false);
    await cancel(cancelledSale.id).expect(200);
    expect(cashSale.changeAmountCents).toBeGreaterThan(0);
    const expectedAmountCents = 50_000 + cashSale.totalAmountCents;
    expect((await list().expect(200)).body.active).toMatchObject({
      cashSalesAmountCents: cashSale.totalAmountCents,
      expectedAmountCents,
      countedAmountCents: null,
    });
    const { body: closed } = await close(
      opened.id,
      expectedAmountCents - 1500,
    ).expect(200);
    expect(closed).toMatchObject({
      expectedAmountCents,
      differenceAmountCents: -1500,
    });
    await cancel(cashSale.id).expect(200);
    expect((await list().expect(200)).body.history[0]).toEqual(closed);
  });

  it("conserva el fondo elegido y registra el excedente una sola vez en la administrativa", async () => {
    const { body: before } = await administrative().expect(200);
    const { body: opened } = await open(1_000_000).expect(201);
    const { body: closed } = await close(opened.id, 6_000_000).expect(200);
    expect(closed).toMatchObject({
      transferredAmountCents: 5_000_000,
      retainedAmountCents: 1_000_000,
      changeShortfallCents: 0,
    });
    expect((await close(opened.id, 6_000_000).expect(200)).body).toEqual(
      closed,
    );
    const { body: after } = await administrative().expect(200);
    expect(after.balanceAmountCents).toBe(
      before.balanceAmountCents + 5_000_000,
    );
    expect(
      after.history.filter(
        ({ dailySessionId }: { dailySessionId: string | null }) =>
          dailySessionId === opened.id,
      ),
    ).toMatchObject([{ kind: "Transfer", amountCents: 5_000_000 }]);

    const { body: next } = await open(500_000).expect(201);
    expect((await close(next.id, 450_000).expect(200)).body).toMatchObject({
      transferredAmountCents: 0,
      retainedAmountCents: 450_000,
      changeShortfallCents: 50_000,
    });
    expect((await administrative().expect(200)).body).toEqual(after);
  });

  it("separa débito, crédito y transferencia y suma los cobros de todos los medios", async () => {
    const { body: opened } = await open(5000).expect(201);
    const before = new Date(Date.parse(opened.openedAt) - 1000);
    const recordSale = (
      number: string,
      paymentMethodName: string,
      totalAmountCents: number,
      date = new Date(),
      paymentMethodId?: string,
    ) =>
      db.prisma.sale.create({
        data: {
          number,
          date,
          deliveryStatus: "Entregado",
          status: "Confirmada",
          paymentMethodId,
          paymentMethodName,
          subtotalAmountCents: totalAmountCents,
          totalAmountCents,
        },
      });
    await recordSale("CONTROL-ANTERIOR", "Transferencia", 50_000, before);
    const transfer = await recordSale("CONTROL-TRANSF", "Transferencia", 11_000);
    const credit = await recordSale("CONTROL-CREDITO", "Tarjeta crédito cuotas", 21_000);
    const debit = await recordSale("CONTROL-DEBITO", "Posnet", 8000, new Date(), "pm5");
    await recordSale("CONTROL-DEBITO-LEGADO", "Tarjeta débito", 4000);
    await recordSale("CONTROL-QR", "QR", 7000);
    const mixed = await recordSale("CONTROL-MIXTO", "Combinado", 10_000);
    await db.prisma.collection.createMany({
      data: [
        { paymentMethodId: "pm2", paymentMethodName: "Transferencia", amountCents: 3000 },
        { paymentMethodId: "pm6", paymentMethodName: "Tarjeta crédito", amountCents: 7000 },
      ].map((part) => ({
        ...part,
        id: `control-${part.paymentMethodId}`,
        saleId: mixed.id,
        date: "2026-12-15",
        kind: "Immediate",
      })),
    });
    const mixedCash = await recordSale("CONTROL-MIXTO-EFECTIVO", "Combinado", 12_000);
    await db.prisma.sale.update({
      where: { id: mixedCash.id },
      data: { cashReceivedAmountCents: 2500, changeAmountCents: 500 },
    });
    await db.prisma.collection.createMany({
      data: [
        { paymentMethodId: "pm1", paymentMethodName: "Efectivo", amountCents: 2000 },
        { paymentMethodId: "pm5", paymentMethodName: "Tarjeta débito", amountCents: 10_000 },
      ].map((part) => ({
        ...part,
        id: `control-mixto-${part.paymentMethodId}`,
        saleId: mixedCash.id,
        date: "2026-12-15",
        kind: "Immediate",
      })),
    });
    const orderSale = await recordSale("CONTROL-PEDIDO", "Tarjeta crédito", 5500);
    await db.prisma.salesOrder.create({
      data: {
        number: "CONTROL-1",
        operationId: "control-pedido",
        operationPayload: "{}",
        customerName: "Cliente de prueba",
        customerPhone: "",
        status: "Completed",
        totalAmountCents: 5500,
        pricingSnapshot: "{}",
        saleId: orderSale.id,
        payments: {
          create: [
            {
              kind: "OrderDeposit",
              amountCents: 1500,
              paymentMethodId: "pm2",
              paymentMethodName: "Transferencia",
              createdAt: before,
            },
            {
              kind: "OrderBalance",
              amountCents: 4000,
              paymentMethodId: "pm6",
              paymentMethodName: "Tarjeta crédito",
            },
          ],
        },
      },
    });
    const authorize = (saleId: string, environment: string, number: number) =>
      db.prisma.fiscalDocument.create({
        data: {
          saleId,
          environment,
          type: 11,
          issuerCuit: "30000000007",
          pointOfSale: 5,
          status: "authorized",
          snapshot: "{}",
          number,
          cae: "74000000000001",
          caeExpiresAt: "2026-12-25",
        },
      });
    await authorize(transfer.id, "production", 101);
    await authorize(credit.id, "homologation", 102);
    const expected = {
      transfer: { amountCents: 14_000, unbilledAmountCents: 3000 },
      debit: { amountCents: 22_000, unbilledAmountCents: 22_000 },
      credit: { amountCents: 32_000, unbilledAmountCents: 32_000 },
    };
    expect((await list().expect(200)).body.active).toMatchObject({
      cashSalesAmountCents: 2000,
      expectedAmountCents: 7000,
      totalCollectedAmountCents: 77_000,
      paymentTotals: expected,
    });
    const { body: closed } = await close(opened.id, 7000).expect(200);
    expect(closed).toMatchObject({
      differenceAmountCents: 0,
      transferredAmountCents: 2000,
      totalCollectedAmountCents: 77_000,
      paymentTotals: expected,
    });
    await authorize(credit.id, "production", 103);
    await authorize(debit.id, "production", 104);
    expect((await list().expect(200)).body.history[0]).toMatchObject({
      totalCollectedAmountCents: 77_000,
      paymentTotals: {
        ...expected,
        debit: { amountCents: 22_000, unbilledAmountCents: 14_000 },
        credit: { amountCents: 32_000, unbilledAmountCents: 11_000 },
      },
    });
  });

  it("registra egresos sin duplicarlos y solo permite gastar el saldo disponible", async () => {
    const { body: opened } = await open(0).expect(201);
    await close(opened.id, 100_000).expect(200);
    const { body: before } = await administrative().expect(200);
    const operationId = "b10fca9d-6067-4245-b3a9-b8ec81caf001";
    const { body: payment } = await expense(operationId, 25_000).expect(201);
    expect(payment).toMatchObject({
      kind: "Expense",
      description: "Pago de luz",
      amountCents: 25_000,
    });
    expect((await expense(operationId, 25_000).expect(201)).body).toEqual(
      payment,
    );
    await expense(operationId, 30_000).expect(409);
    const remaining = before.balanceAmountCents - 25_000;
    await expense("b10fca9d-6067-4245-b3a9-b8ec81caf002", remaining + 1).expect(
      409,
    );
    const results = await Promise.all([
      expense("b10fca9d-6067-4245-b3a9-b8ec81caf003", remaining),
      expense("b10fca9d-6067-4245-b3a9-b8ec81caf004", remaining),
    ]);
    expect(results.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect((await administrative().expect(200)).body.balanceAmountCents).toBe(
      0,
    );
  });

  it("consulta ambas cajas, muestra el traspaso una sola vez y filtra por día local", async () => {
    const openedAt = new Date("2026-11-30T03:00:00Z");
    const closedAt = new Date("2026-11-30T21:00:00Z");
    const session = await db.prisma.cashSession.create({
      data: {
        openedAt,
        closedAt,
        openingAmountCents: 100000n,
        cashSalesAmountCents: 75000n,
        countedAmountCents: 175000n,
      },
    });
    const cashSale = (number: string, date: string, cash = true) =>
      db.prisma.sale.create({
        data: {
          number,
          date: new Date(date),
          deliveryStatus: "Entregado",
          status: "Confirmada",
          paymentMethodName: cash ? "Efectivo" : "Transferencia",
          subtotalAmountCents: 75000,
          totalAmountCents: 75000,
          cashReceivedAmountCents: cash ? 100000 : null,
        },
      });
    await cashSale("QA-EN-CAJA", "2026-11-30T03:05:00Z");
    await cashSale("QA-FUERA-DE-CAJA", "2026-11-30T22:00:00Z");
    await cashSale("QA-TRANSFERENCIA", "2026-11-30T04:00:00Z", false);
    await db.prisma.administrativeCashMovement.create({
      data: {
        kind: "Transfer",
        description: "Cierre de caja diaria",
        amountCents: 75000n,
        dailySessionId: session.id,
        createdAt: closedAt,
      },
    });
    await db.prisma.administrativeCashMovement.create({
      data: {
        kind: "Expense",
        description: "Proveedor de prueba",
        amountCents: 10000n,
        createdAt: new Date("2026-12-01T01:00:00Z"),
      },
    });
    const movements = () =>
      request(app.getHttpServer()).get("/api/cash-movements");
    const all = await movements().query({ date: "2026-11-30" }).expect(200);
    expect(all.body.history).toMatchObject([
      { kind: "Expense", amountCents: 10000 },
      { kind: "Transfer", amountCents: 75000 },
      { kind: "Closing", amountCents: 175000 },
      { kind: "CashSale", description: "Venta QA-EN-CAJA", amountCents: 75000 },
      { kind: "Opening", amountCents: 100000 },
    ]);
    const daily = await movements()
      .query({ date: "2026-11-30", box: "Daily" })
      .expect(200);
    expect(daily.body.history).toHaveLength(4);
    const admin = await movements()
      .query({ date: "2026-11-30", box: "Administrative" })
      .expect(200);
    expect(admin.body.history).toHaveLength(2);
    const filtered = await movements()
      .query({ date: "2026-11-30", kind: "Transfer" })
      .expect(200);
    expect(filtered.body.history).toHaveLength(1);
    await db.prisma.sale.update({
      where: { number: "QA-EN-CAJA" },
      data: {
        status: "Anulada",
        cancelledAt: new Date("2026-12-01T02:00:00Z"),
      },
    });
    const voided = await movements()
      .query({ date: "2026-11-30", kind: "CashSale" })
      .expect(200);
    expect(voided.body.history).toMatchObject([
      { saleStatus: "VoidedAfterClose", amountCents: 75000 },
    ]);
    await movements().query({ date: "2026-02-30" }).expect(400);
  });
});
