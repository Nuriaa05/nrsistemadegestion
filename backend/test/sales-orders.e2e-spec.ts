import { type INestApplication, ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { businessToday } from "../src/modules/collections/finance-rules";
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

  function order(
    operationId: string,
    qty: number,
    paymentMethodId = "pm1",
    pickupDate?: string,
  ) {
    return http()
      .post("/api/sales-orders")
      .send({
        operationId,
        customerId,
        items: [{ productId: "p1", qty }],
        depositAmountCents: 10000,
        paymentMethodId,
        pickupDate,
      });
  }

  async function stock() {
    const response = await http().get("/api/stock").expect(200);
    return response.body.find(
      (row: { productId: string }) => row.productId === "p1",
    );
  }

  it("rechaza cotizar o guardar un producto deshabilitado aunque quede stock", async () => {
    const cart = { customerId, items: [{ productId: "p1", qty: 1 }] };
    const quote = () => http().post("/api/sales-orders/quote").send(cart);
    const { body: reviewed } = await quote().expect(200);
    await db.prisma.product.update({
      where: { id: "p1" },
      data: { saleEnabled: false },
    });
    try {
      expect(await stock()).toMatchObject({ availableStock: 24, saleEnabled: false });
      await quote().expect(400);
      await http().post("/api/sales-orders").send({
        ...cart,
        operationId: "pedido-producto-deshabilitado",
        depositAmountCents: 10000,
        paymentMethodId: "pm2",
        expectedPricingFingerprint: reviewed.fingerprint,
      }).expect(400);
      expect(await stock()).toMatchObject({ reservedStock: 0 });
    } finally {
      await db.prisma.product.update({
        where: { id: "p1" },
        data: { saleEnabled: true },
      });
    }
  });

  it("conserva el precio acordado, reserva existencias y cobra cada importe en su propia caja", async () => {
    await order("pedido-sin-caja", 1).expect(409);
    const { body: first } = await http()
      .post("/api/cash-sessions/open")
      .send({ openingAmountCents: 0 })
      .expect(201);
    await db.prisma.product.update({
      where: { id: "p1" },
      data: { priceAmountCents: 218000 },
    });
    const { body: quote } = await http().post("/api/sales-orders/quote")
      .send({ customerId, items: [{ productId: "p1", qty: 2 }] }).expect(200);
    expect(quote.totalAmountCents).toBe(527600);
    expect(quote.items[0].unitPriceAmountCents).toBe(263780);
    const { body: saved } = await order("pedido-reserva", 2).expect(201);
    expect(saved.totalAmountCents).toBe(quote.totalAmountCents);
    expect(saved.balanceAmountCents).toBe(517600);
    const pendingBalances = () =>
      http()
        .get("/api/sales-orders")
        .query({ status: "PendingBalance" })
        .expect(200);
    expect((await pendingBalances()).body).toMatchObject({
      total: 1,
      items: [expect.objectContaining({ id: saved.id })],
    });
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
    expect(receipt.text).toContain("Redondeo");
    expect(receipt.text).toContain("Saldo pendiente");
    const close = (id: string, countedAmountCents: number) =>
      http()
        .post(`/api/cash-sessions/${id}/close`)
        .send({ countedAmountCents })
        .expect(200);
    expect((await close(first.id, 10000)).body).toMatchObject({
      expectedAmountCents: 10000,
      totalCollectedAmountCents: 10000,
    });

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
    expect((await pendingBalances()).body).toMatchObject({ total: 0, items: [] });
    expect(completed.sale).toMatchObject({
      subtotalAmountCents: 527560,
      totalAmountCents: saved.totalAmountCents,
      deliveryStatus: "Entregado",
    });
    expect((await complete().expect(200)).body.sale.id).toBe(completed.sale.id);
    expect(await stock()).toMatchObject({
      physicalStock: 22,
      reservedStock: 0,
      availableStock: 22,
    });
    expect((await close(second.id, saved.balanceAmountCents)).body).toMatchObject({
      expectedAmountCents: saved.balanceAmountCents,
      totalCollectedAmountCents: saved.balanceAmountCents,
    });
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
    expect(response.body).toMatchObject({
      expectedAmountCents: 5000,
      totalCollectedAmountCents: -10000,
    });
  });

  it("filtra los pedidos demorados sin liberar sus reservas hasta anularlos", async () => {
    const overdueDate = "2000-01-01";
    const { body: late } = await order(
      "pedido-demorado",
      2,
      "pm2",
      overdueDate,
    ).expect(201);
    expect(late.pickupDate).toBe(overdueDate);
    const { body: dueToday } = await order(
      "pedido-retiro-hoy",
      1,
      "pm2",
      businessToday(),
    ).expect(201);
    const { body: undated } = await order("pedido-sin-fecha", 1, "pm2").expect(
      201,
    );
    expect(undated.pickupDate).toBeNull();
    await order("pedido-fecha-invalida", 1, "pm2", "2026-02-30").expect(400);

    const listOverdue = () =>
      http().get("/api/sales-orders").query({ status: "Overdue" }).expect(200);
    expect(
      (await listOverdue()).body.items.map(({ id }: { id: string }) => id),
    ).toEqual([late.id]);
    expect(await stock()).toMatchObject({ reservedStock: 4 });
    const receipt = await http()
      .get(`/api/sales-orders/${late.id}/receipt`)
      .expect(200);
    expect(receipt.text).toContain("Fecha de retiro");
    expect(receipt.text).toContain("01/01/2000");

    const reschedule = (id: string, pickupDate: string | null) =>
      http().patch(`/api/sales-orders/${id}/pickup-date`).send({ pickupDate });
    const { body: rescheduled } = await reschedule(
      late.id,
      "2099-01-01",
    ).expect(200);
    expect(rescheduled).toMatchObject({
      status: "Reserved",
      pickupDate: "2099-01-01",
      balanceAmountCents: late.balanceAmountCents,
    });
    expect((await listOverdue()).body.items).toEqual([]);
    expect(await stock()).toMatchObject({ reservedStock: 4 });
    expect(
      (await reschedule(dueToday.id, null).expect(200)).body.pickupDate,
    ).toBeNull();

    await http()
      .post(`/api/sales-orders/${late.id}/cancel`)
      .send({ reason: "Retiro no concretado" })
      .expect(200);
    expect(await stock()).toMatchObject({ reservedStock: 2 });
    await reschedule(late.id, overdueDate).expect(409);
  });

  it("guarda el envío por pedido y lo devuelve en ambos comprobantes sin modificar al cliente", async () => {
    const { body: withoutShipping } = await http()
      .post("/api/customers")
      .send({ name: "Cliente de retiro", phone: "3624000000" })
      .expect(201);
    expect(withoutShipping).toMatchObject({
      address: null,
      postalCode: null,
      province: null,
    });

    const shipping = {
      address: "Av. de la Prueba 120",
      postalCode: "X5000ABC",
      province: "Córdoba",
    };
    const { body: customer } = await http()
      .post("/api/customers")
      .send({
        name: "Cliente de envío",
        phone: "3514000000",
        ...shipping,
        address: ` ${shipping.address} `,
      })
      .expect(201);
    expect(customer).toMatchObject(shipping);

    const cart = { customerId: customer.id, items: [{ productId: "p1", qty: 1 }] };
    const { body: quote } = await http()
      .post("/api/sales-orders/quote")
      .send(cart)
      .expect(200);
    const placeOrder = (operationId: string, destination?: object) =>
      http()
        .post("/api/sales-orders")
        .send({
          ...cart,
          operationId,
          expectedPricingFingerprint: quote.fingerprint,
          depositAmountCents: 10000,
          paymentMethodId: "pm2",
          shipping: destination,
        });

    const { body: defaultOrder } = await placeOrder("pedido-envio-ficha").expect(201);
    expect(defaultOrder.shipping).toEqual(shipping);

    const destination = {
      address: "Pasaje <Prueba> 114",
      postalCode: "H3500",
      province: "Chaco",
    };
    await placeOrder("pedido-envio-invalido", { postalCode: 3500 }).expect(400);
    const { body: reserved } = await placeOrder("pedido-envio-editado", destination).expect(201);
    expect(reserved.shipping).toEqual(destination);
    expect((await placeOrder("pedido-envio-editado", destination).expect(201)).body.id)
      .toBe(reserved.id);
    await placeOrder("pedido-envio-editado", {}).expect(409);

    const { body: pickup } = await placeOrder("pedido-retiro", { address: "", postalCode: null }).expect(201);
    expect(pickup.shipping).toEqual({ address: "", postalCode: "", province: "" });
    const pickupReceipt = await http().get(`/api/sales-orders/${pickup.id}/receipt`).expect(200);
    expect(pickupReceipt.text).not.toContain("<strong>Domicilio</strong>");

    const savedCustomer = await db.prisma.customer.findUniqueOrThrow({
      where: { id: customer.id },
    });
    expect(savedCustomer).toMatchObject(shipping);
    const { body: history } = await http().get("/api/sales-orders").expect(200);
    expect(history.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: reserved.id, shipping: destination }),
      ]),
    );

    const orderReceipt = await http().get(`/api/sales-orders/${reserved.id}/receipt`).expect(200);
    expect(orderReceipt.text).toContain("<strong>Domicilio</strong> Pasaje &lt;Prueba&gt; 114");
    expect(orderReceipt.text).toContain("<strong>Código postal</strong> H3500");
    expect(orderReceipt.text).toContain("<strong>Provincia</strong> Chaco");
    expect(orderReceipt.text).not.toContain(shipping.address);

    const { body: completed } = await http()
      .post(`/api/sales-orders/${reserved.id}/complete`)
      .send({ paymentMethodId: "pm2" })
      .expect(200);
    const { body: saleReceipt } = await http()
      .get(`/api/sales/${completed.sale.id}/receipt`)
      .expect(200);
    expect(saleReceipt.shipping).toEqual(destination);
  });
});
