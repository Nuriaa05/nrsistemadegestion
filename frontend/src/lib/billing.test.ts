import { afterEach, describe, expect, it, vi } from "vitest";
import {
  billing,
  invoiceForEnvironment,
  issueSelectedInvoices,
  type FiscalDocument,
} from "./billing";

const review = {
  environment: "homologation" as const,
  issueDate: "2026-12-01",
};
const sales = [
  { id: "one", customerName: " Ana Prueba " },
  { id: "two", customerName: undefined },
  { id: "three", customerName: "Martín Prueba" },
];
const authorized: FiscalDocument = {
  id: "invoice-1",
  status: "authorized",
  environment: "homologation",
  type: 11,
  number: "00004-00000001",
  cae: "12345678901234",
  caeExpiresAt: "2026-12-11",
  message: null,
  snapshot: {
    recipient: { vatCondition: 5, documentType: 99, documentNumber: "0" },
  },
};

afterEach(() => vi.restoreAllMocks());

describe("facturación de ventas", () => {
  it("toma la factura del ambiente activo sin confundir pruebas con producción", () => {
    const documents = [authorized, { ...authorized, type: 13 }];
    expect(invoiceForEnvironment(documents, "production")).toBeUndefined();
    expect(invoiceForEnvironment(documents, "homologation")).toBe(authorized);
  });

  it("emite en orden y deja intactas las ventas posteriores a una autorización incierta", async () => {
    const issue = vi
      .spyOn(billing, "issue")
      .mockResolvedValueOnce(authorized)
      .mockResolvedValueOnce({
        ...authorized,
        status: "pending",
        number: null,
      });

    await expect(issueSelectedInvoices(sales, review)).resolves.toMatchObject([
      { saleId: "one", status: "authorized" },
      { saleId: "two", status: "pending" },
      { saleId: "three", status: "not-issued" },
    ]);
    expect(issue.mock.calls.map(([id]) => id)).toEqual(["one", "two"]);
    expect(issue.mock.calls.map(([, , , , recipient]) => recipient)).toEqual([
      {
        vatCondition: 5,
        documentType: 99,
        documentNumber: "0",
        name: "Ana Prueba",
      },
      {
        vatCondition: 5,
        documentType: 99,
        documentNumber: "0",
        name: undefined,
      },
    ]);
  });

  it("conserva el resultado de las facturas ya emitidas si se corta la conexión", async () => {
    vi.spyOn(billing, "issue")
      .mockResolvedValueOnce(authorized)
      .mockRejectedValueOnce(new Error("Sin conexión"));

    await expect(issueSelectedInvoices(sales, review)).resolves.toMatchObject([
      { saleId: "one", status: "authorized" },
      { saleId: "two", status: "failed", message: "Sin conexión" },
      { saleId: "three", status: "not-issued" },
    ]);
  });
});
