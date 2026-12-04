export const customerDetailFields = [
  { key: "taxCategory", label: "Categoría fiscal", maxLength: 80 },
  { key: "documentType", label: "Tipo de documento", maxLength: 32 },
  { key: "documentNumber", label: "Número de documento", maxLength: 32 },
  { key: "taxId", label: "CUIT/CUIL", maxLength: 24 },
  { key: "province", label: "Provincia", maxLength: 100 },
  { key: "locality", label: "Localidad", maxLength: 100 },
] as const;

export type CustomerDetails = Partial<
  Record<(typeof customerDetailFields)[number]["key"], string | null>
>;
