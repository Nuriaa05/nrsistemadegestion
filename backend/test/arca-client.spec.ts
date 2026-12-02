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
  {
    emission: "CAE - Monotributo",
    blocked: "N",
    end: "20261201",
    enabled: false,
  },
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

const registryResponse = (person: string) =>
  new Response(`<Envelope><Body><getPersona_v2Response><personaReturn>
    ${person}
  </personaReturn></getPersona_v2Response></Body></Envelope>`);

it("queries the registry with its own ticket and extracts the fiscal data", async () => {
  const ticket = { ...profile.ticket!, token: "registry-token" };
  const fetch = jest.spyOn(globalThis, "fetch").mockResolvedValue(
    registryResponse(`<datosGenerales>
      <idPersona>30000000007</idPersona><estadoClave>ACTIVO</estadoClave>
      <razonSocial>Empresa de prueba S.A.</razonSocial>
      <domicilioFiscal><direccion>Belgrano 123</direccion><localidad>Resistencia</localidad>
        <descripcionProvincia>CHACO</descripcionProvincia><codPostal>3500</codPostal>
      </domicilioFiscal>
    </datosGenerales>
    <datosRegimenGeneral><impuesto>
      <idImpuesto>30</idImpuesto><estadoImpuesto>AC</estadoImpuesto>
    </impuesto></datosRegimenGeneral>`),
  );

  await expect(
    new ArcaClient().lookupRecipient(
      "production",
      profile.issuer.cuit,
      ticket,
      "30000000007",
    ),
  ).resolves.toEqual({
    cuit: "30000000007",
    name: "Empresa de prueba S.A.",
    address: "Belgrano 123, Resistencia, CHACO, CP 3500",
    vatCondition: 1,
  });
  expect(fetch).toHaveBeenCalledWith(
    "https://aws.arca.gob.ar/sr-padron/webservices/personaServiceA5",
    expect.objectContaining({
      body: expect.stringContaining("<token>registry-token</token>"),
      redirect: "error",
    }),
  );
});

it("does not infer a VAT condition from an inactive or incomplete record", async () => {
  jest.spyOn(globalThis, "fetch").mockResolvedValue(
    registryResponse(`<datosGenerales><idPersona>30000000007</idPersona>
      <estadoClave>INACTIVO</estadoClave><nombre>Ana</nombre><apellido>Pérez</apellido>
    </datosGenerales>`),
  );

  await expect(
    new ArcaClient().lookupRecipient(
      "homologation",
      profile.issuer.cuit,
      profile.ticket!,
      "30000000007",
    ),
  ).resolves.toEqual({
    cuit: "30000000007",
    name: "Pérez Ana",
    address: null,
    vatCondition: null,
  });
});

it.each([
  ["B LOCACIONES DE SERVICIO", 6],
  ["TRABAJADOR INDEPENDIENTE PROMOVIDO", null],
])(
  "suggests ordinary Monotributo only from an unambiguous category: %s",
  async (category, vatCondition) => {
    jest.spyOn(globalThis, "fetch").mockResolvedValue(
      registryResponse(`<datosGenerales><idPersona>30000000007</idPersona>
      <estadoClave>ACTIVO</estadoClave><nombre>Ana</nombre><apellido>Pérez</apellido>
    </datosGenerales>
    <datosMonotributo>
      <categoriaMonotributo><descripcionCategoria>${category}</descripcionCategoria></categoriaMonotributo>
      <impuesto><idImpuesto>20</idImpuesto><estadoImpuesto>AC</estadoImpuesto></impuesto>
    </datosMonotributo>`),
    );

    await expect(
      new ArcaClient().lookupRecipient(
        "homologation",
        profile.issuer.cuit,
        profile.ticket!,
        "30000000007",
      ),
    ).resolves.toMatchObject({ vatCondition });
  },
);

it("reports missing records without surfacing the raw registry error", async () => {
  jest
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(
      registryResponse(
        "<errorConstancia><error>No existe persona con ese Id</error></errorConstancia>",
      ),
    );
  await expect(
    new ArcaClient().lookupRecipient(
      "homologation",
      profile.issuer.cuit,
      profile.ticket!,
      "30000000007",
    ),
  ).resolves.toBeNull();
});
