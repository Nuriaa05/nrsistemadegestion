export const shippingDetailFields = [
  {
    key: "address",
    label: "Domicilio",
    maxLength: 230,
    autoComplete: "shipping street-address",
  },
  {
    key: "postalCode",
    label: "Código postal",
    maxLength: 16,
    autoComplete: "shipping postal-code",
  },
  {
    key: "province",
    label: "Provincia",
    maxLength: 100,
    autoComplete: "shipping address-level1",
  },
] as const;

export type ShippingDetails = Partial<
  Record<(typeof shippingDetailFields)[number]["key"], string | null>
>;

export const customerDetailFields = [
  { key: "taxCategory", label: "Categoría fiscal", maxLength: 80 },
  { key: "documentType", label: "Tipo de documento", maxLength: 32 },
  { key: "documentNumber", label: "Número de documento", maxLength: 32 },
  { key: "taxId", label: "CUIT/CUIL", maxLength: 24 },
  { key: "province", label: "Provincia", maxLength: 100 },
  { key: "locality", label: "Localidad", maxLength: 100 },
] as const;

export type CustomerDetails = ShippingDetails &
  Partial<Record<(typeof customerDetailFields)[number]["key"], string | null>>;
