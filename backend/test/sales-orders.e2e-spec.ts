import { type INestApplication, ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { BillingCredentials } from "../src/modules/billing/billing-credentials";
import {
  createSeededTestDatabase,
  type SeededTestDatabase,
} from "./prisma-test-database";

describe("Pedidos con seña", () => {
  let app: INestApplication;
  let db: SeededTestDatabase;
  let customerId: string;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    db = await createSeededTestDatabase();
    process.env.DATABASE_URL = db.url;
    customerId = (
      await db.prisma.customer.create({
        data: { name: "Cliente de prueba", phone: "3624123456" },
      })
    ).id;
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(BillingCredentials)
      .useValue({
        read: async () => ({ environment: "homologation", profiles: {} }),
      })
      .compile();
    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ transform: true, whitelist: true }),
    );
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await db?.cleanup();
  });

  function order(operationId: string, qty: number, paymentMethodId = "pm1") {
    return http()
      .post("/api/sales-orders")
      .send({
        operationId,
        customerId,
        items: [{ productId: "p1", qty }],
        depositAmountCents: 10000,
        paymentMethodId,
      });
  }

  async function stock() {
    const response = await http().get("/api/stock").expect(200);
    return response.body.find(
      (row: { productId: string }) => row.productId === "p1",
    );
  }

  it("conserva el precio acordado, reserva existencias y cobra cada importe en su propia caja", async () => {
    await order("pedido-sin-caja", 1).expect(409);
    const { body: first } = await http()
      .post("/api/cash-sessions/open")
      .send({ openingAmountCents: 0 })
      .expect(201);
    const { body: saved } = await order("pedido-reserva", 2).expect(201);
    expect((await order("pedido-reserva", 2).expect(201)).body.id).toBe(
      saved.id,
    );
    expect(await stock()).toMatchObject({
      physicalStock: 24,
      reservedStock: 2,
      availableStock: 22,
    });
    await order("pedido-sin-stock", 23).expect(409);
    const receipt = await http()
      .get(`/api/sales-orders/${saved.id}/receipt`)
      .expect(200);
    expect(receipt.text).toContain("Orden de pedido");
    expect(receipt.text).toContain("Saldo pendiente");
    const close = (id: string, countedAmountCents: number) =>
      http()
        .post(`/api/cash-sessions/${id}/close`)
        .send({ countedAmountCents })
        .expect(200);
    expect((await close(first.id, 10000)).body.expectedAmountCents).toBe(10000);

    await db.prisma.product.update({
      where: { id: "p1" },
      data: { priceAmountCents: { increment: 8000 } },
    });
    const { body: second } = await http()
      .post("/api/cash-sessions/open")
      .send({ openingAmountCents: 0 })
      .expect(201);
    const complete = () =>
      http()
        .post(`/api/sales-orders/${saved.id}/complete`)
        .send({ paymentMethodId: "pm1" });
    const { body: completed } = await complete().expect(200);
    expect(completed.sale).toMatchObject({
      totalAmountCents: saved.totalAmountCents,
      deliveryStatus: "Entregado",
    });
    expect((await complete().expect(200)).body.sale.id).toBe(completed.sale.id);
    expect(await stock()).toMatchObject({
      physicalStock: 22,
      reservedStock: 0,
      availableStock: 22,
    });
    expect(
      (await close(second.id, saved.balanceAmountCents)).body
        .expectedAmountCents,
    ).toBe(saved.balanceAmountCents);
    const { body: history } = await http()
      .get("/api/cash-movements")
      .expect(200);
    expect(
      history.history.filter(
        (item: { kind: string }) => item.kind === "OrderDeposit",
      ),
    ).toHaveLength(1);
    expect(
      history.history.filter(
        (item: { kind: string }) => item.kind === "OrderBalance",
      ),
    ).toHaveLength(1);
  });

  it("libera la reserva al anular y registra la devolución solo una vez cuando se realiza", async () => {
    const { body: saved } = await order("pedido-anulado", 3, "pm2").expect(201);
    const base = `/api/sales-orders/${saved.id}`;
    await http()
      .post(`${base}/cancel`)
      .send({ reason: "El cliente desistió" })
      .expect(200);
    expect(await stock()).toMatchObject({ reservedStock: 0 });
    await http()
      .post(`${base}/complete`)
      .send({ paymentMethodId: "pm2" })
      .expect(409);
    await http()
      .post(`${base}/refund`)
      .send({ paymentMethodId: "pm1" })
      .expect(409);
    const { body: cash } = await http()
      .post("/api/cash-sessions/open")
      .send({ openingAmountCents: 15000 })
      .expect(201);
    const refund = () =>
      http()
        .post(`${base}/refund`)
        .send({ paymentMethodId: "pm1" })
        .expect(200);
    expect((await refund()).body.refundAmountCents).toBe(10000);
    await refund();
    const { body: history } = await http()
      .get("/api/cash-movements?kind=OrderRefund")
      .expect(200);
    expect(history.history).toHaveLength(1);
    const response = await http()
      .post(`/api/cash-sessions/${cash.id}/close`)
      .send({ countedAmountCents: 5000 })
      .expect(200);
    expect(response.body.expectedAmountCents).toBe(5000);
  });
});
