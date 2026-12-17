import { BadRequestException } from "@nestjs/common";

export const INVOICE_C = 11;
export const CREDIT_NOTE_C = 13;
export const RECEIVER_IDENTIFICATION_LIMIT_CENTS = 1_000_000_000;
export const UNRESOLVED_STATUSES = ["issuing", "pending"];

export type FiscalEnvironment = "homologation" | "production";

export type FiscalIssuer = {
  cuit: string;
  name: string;
  address: string;
  grossIncome: string;
  activityStart: string;
  pointOfSale: number;
};

export type FiscalRecipient = {
  vatCondition: number;
  vatDescription?: string;
  documentType: number;
  documentNumber: string;
  name?: string;
  address?: string;
};

export type FiscalSnapshot = {
  issuer: FiscalIssuer;
  recipient: FiscalRecipient;
  date: string;
  subtotalAmountCents: number;
  discountAmountCents: number;
  surchargeAmountCents: number;
  totalAmountCents: number;
  payment: string;
  lines: {
    productName: string;
    qty: number;
    unitPriceAmountCents: number;
    lineTotalAmountCents: number;
  }[];
  associated?: { pointOfSale: number; number: number; date: string };
};

const dateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Argentina/Buenos_Aires",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function fiscalDate(now = new Date()): string {
  return dateFormatter.format(now);
}

export function isCalendarDate(value: string): boolean {
  const date = new Date(value + "T00:00:00Z");
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
}

export function isTaxId(value: string): boolean {
  if (!/^[1-9]\d{10}$/.test(value)) return false;
  const sum = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2].reduce(
    (total, weight, index) => total + weight * Number(value[index]),
    0,
  );
  return (11 - (sum % 11)) % 11 === Number(value[10]);
}

export function validateRecipient(
  recipient: FiscalRecipient,
  total: number,
): FiscalRecipient {
  const documentNumber = recipient.documentNumber.trim().replace(/[-.]/g, "");
  const name = recipient.name?.trim();
  const address = recipient.address?.trim();
  if (recipient.documentType === 99) {
    if (
      recipient.vatCondition !== 5 ||
      documentNumber !== "0" ||
      total >= RECEIVER_IDENTIFICATION_LIMIT_CENTS
    ) {
      throw new BadRequestException("Identificá al receptor con su documento.");
    }
    return {
      vatCondition: 5,
      documentType: 99,
      documentNumber: "0",
      name: name || "Consumidor final",
      ...(address ? { address } : {}),
    };
  }
  const taxId = [80, 86, 87].includes(recipient.documentType);
  if (recipient.vatCondition !== 5 && recipient.documentType !== 80) {
    throw new BadRequestException(
      "Ingresá el CUIT para la condición fiscal indicada.",
    );
  }
  if (
    !(taxId
      ? isTaxId(documentNumber)
      : recipient.documentType === 96 && /^[1-9]\d{5,7}$/.test(documentNumber))
  ) {
    throw new BadRequestException(
      "El número de documento del receptor no es válido.",
    );
  }
  if (!name) {
    throw new BadRequestException(
      "Completá el nombre o razón social del receptor.",
    );
  }
  if (recipient.vatCondition !== 5 && !address) {
    throw new BadRequestException(
      "Completá el domicilio del receptor.",
    );
  }
  return { ...recipient, documentNumber, name, address: address || undefined };
}

export function fiscalRoundingAmountCents(data: FiscalSnapshot): number {
  return data.totalAmountCents - (data.subtotalAmountCents - data.discountAmountCents + data.surchargeAmountCents);
}

export function readSnapshot(json: string): FiscalSnapshot {
  return JSON.parse(json) as FiscalSnapshot;
}

export function displayFiscalNumber(pointOfSale: number, number: number) {
  return (
    String(pointOfSale).padStart(5, "0") + "-" + String(number).padStart(8, "0")
  );
}

export function fiscalQr(
  snapshot: FiscalSnapshot,
  type: number,
  number: number,
  cae: string,
) {
  const qr = {
    ver: 1,
    fecha: snapshot.date,
    cuit: Number(snapshot.issuer.cuit),
    ptoVta: snapshot.issuer.pointOfSale,
    tipoCmp: type,
    nroCmp: number,
    importe: snapshot.totalAmountCents / 100,
    moneda: "PES",
    ctz: 1,
    ...(snapshot.recipient.documentType !== 99 && {
      tipoDocRec: snapshot.recipient.documentType,
      nroDocRec: Number(snapshot.recipient.documentNumber),
    }),
    tipoCodAut: "E",
    codAut: Number(cae),
  };
  const payload = Buffer.from(JSON.stringify(qr)).toString("base64");
  return "https://www.arca.gob.ar/fe/qr/?p=" + encodeURIComponent(payload);
}
