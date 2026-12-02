import { ArcaClient } from "../src/modules/billing/arca-client";
import type { BillingProfile } from "../src/modules/billing/billing-credentials";

const profile: BillingProfile = {
  enabled: false,
  issuer: {
    cuit: "20000000001",
    name: "Emisor de prueba",
    address: "Domicilio de prueba",
    grossIncome: "Exento",
    activityStart: "2026-01-01",
    pointOfSale: 5,
  },
  certificate: "",
  privateKey: "",
  ticket: { token: "test", sign: "test", expiresAt: "2099-01-01T00:00:00Z" },
};

afterEach(() => jest.restoreAllMocks());

it.each([
  { emission: "CAE - Monotributo", blocked: "N", end: "NULL", enabled: true },
  { emission: "CAE - Monotributo", blocked: "S", end: "NULL", enabled: false },
  { emission: "CAE - Monotributo", blocked: "N", end: "20261201", enabled: false },
  { emission: "CAEA", blocked: "N", end: "NULL", enabled: false },
])("recognizes $emission with blocked=$blocked and end=$end", async (point) => {
  const xml = `<Envelope><Body><FEParamGetPtosVentaResponse>
    <FEParamGetPtosVentaResult><ResultGet><PtoVenta>
      <Nro>5</Nro><EmisionTipo>${point.emission}</EmisionTipo>
      <Bloqueado>${point.blocked}</Bloqueado><FchBaja>${point.end}</FchBaja>
    </PtoVenta></ResultGet></FEParamGetPtosVentaResult>
  </FEParamGetPtosVentaResponse></Body></Envelope>`;
  jest.spyOn(globalThis, "fetch").mockResolvedValue(new Response(xml));

  await expect(
    new ArcaClient().pointOfSaleEnabled("homologation", profile),
  ).resolves.toBe(point.enabled);
});
