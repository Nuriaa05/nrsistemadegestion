export const supplierDetailFields = [
  { key: "tradeName", label: "Nombre de fantasía", maxLength: 200 },
  { key: "taxId", label: "CUIT/CUIL", maxLength: 24 },
  { key: "taxCategory", label: "Categoría fiscal", maxLength: 80 },
  { key: "documentType", label: "Tipo de documento", maxLength: 32 },
  { key: "documentNumber", label: "Número de documento", maxLength: 32 },
  { key: "province", label: "Provincia", maxLength: 100 },
  { key: "locality", label: "Localidad", maxLength: 100 },
  { key: "address", label: "Domicilio", maxLength: 240 },
] as const;

export type SupplierDetails = Partial<
  Record<(typeof supplierDetailFields)[number]["key"], string | null>
>;
