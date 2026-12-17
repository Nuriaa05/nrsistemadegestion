import { validateRecipient } from "../src/modules/billing/fiscal-document";

describe("validateRecipient", () => {
  const consumer = {
    vatCondition: 5,
    documentType: 96,
    documentNumber: "12.345.678",
    name: "Cliente de prueba",
  };

  it("conserva el nombre y el domicilio informados sin documento", () => {
    const withoutId = { vatCondition: 5, documentType: 99, documentNumber: "0" };
    const buyer = {
      ...withoutId,
      name: " Cliente de prueba ",
      address: " Calle de prueba 1 ",
    };
    expect(validateRecipient(buyer, 10_000)).toEqual({
      ...withoutId,
      name: "Cliente de prueba",
      address: "Calle de prueba 1",
    });
    expect(validateRecipient(withoutId, 10_000).name).toBe("Consumidor final");
    expect(() => validateRecipient(buyer, 1_000_000_000)).toThrow(
      "Identificá al receptor con su documento.",
    );
  });

  it("accepts an identified consumer without an address", () => {
    expect(validateRecipient(consumer, 1_000_000_000)).toMatchObject({
      documentType: 96,
      documentNumber: "12345678",
      address: undefined,
    });
  });

  it("keeps the address when provided by an identified consumer", () => {
    expect(
      validateRecipient({ ...consumer, address: " Calle de prueba 1 " }, 10_000),
    ).toMatchObject({ address: "Calle de prueba 1" });
  });

  it.each([1, 6])("requires an address for VAT condition %i", (vatCondition) => {
    const buyer = {
      ...consumer,
      vatCondition,
      documentType: 80,
      documentNumber: "30000000007",
    };
    expect(() => validateRecipient(buyer, 10_000)).toThrow(
      "Completá el domicilio del receptor.",
    );
    expect(
      validateRecipient({ ...buyer, address: "Calle de prueba 1" }, 10_000),
    ).toMatchObject({ address: "Calle de prueba 1" });
  });
});
