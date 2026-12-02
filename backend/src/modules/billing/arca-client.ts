import { Injectable } from "@nestjs/common";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import { request as httpsRequest } from "node:https";
import forge from "node-forge";
import type { AccessTicket, BillingProfile } from "./billing-credentials";
import {
  CREDIT_NOTE_C,
  INVOICE_C,
  isCalendarDate,
  type FiscalEnvironment,
  type FiscalSnapshot,
} from "./fiscal-document";

type XmlNode = Record<string, unknown>;
type ArcaMessage = { code: string; text: string };
export type FiscalResult =
  | { kind: "authorized"; cae: string; expiresAt: string; message?: string }
  | { kind: "rejected"; message: string };

const urls = {
  homologation: {
    login: "https://wsaahomo.afip.gov.ar/ws/services/LoginCms",
    billing: "https://wswhomo.afip.gov.ar/wsfev1/service.asmx",
    registry:
      "https://awshomo.afip.gov.ar/sr-padron/webservices/personaServiceA5",
  },
  production: {
    login: "https://wsaa.afip.gov.ar/ws/services/LoginCms",
    billing: "https://servicios1.afip.gov.ar/wsfev1/service.asmx",
    registry: "https://aws.arca.gob.ar/sr-padron/webservices/personaServiceA5",
  },
};

export const ARCA_REGISTRY_SERVICE = "ws_sr_constancia_inscripcion";
type ArcaService = "wsfe" | typeof ARCA_REGISTRY_SERVICE;
export class ArcaSoapFault extends Error {
  constructor(readonly code: string) {
    super(
      code
        ? `ARCA devolvió un error de servicio (${code}).`
        : "ARCA devolvió un error de servicio.",
    );
  }
}

const wsfeNamespace = "http://ar.gov.afip.dif.FEV1/";
const wsaaNamespace = "http://wsaa.view.sua.dvadac.desein.afip.gov";
const registryNamespace = "http://a5.soap.ws.server.puc.sr/";
const maxSoapResponseLength = 1_000_000;
const parser = new XMLParser({ removeNSPrefix: true, parseTagValue: false });
const soapXml = (body: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>${body}</soap:Body></soap:Envelope>`;
const escapeXml = (value: string | number) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
const tag = (name: string, value: string | number) =>
  `<${name}>${escapeXml(value)}</${name}>`;
const xmlDate = (date: string) => date.replaceAll("-", "");
const list = (value: unknown) =>
  Array.isArray(value) ? value : value ? [value] : [];

function object(value: unknown): XmlNode {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("ARCA devolvió una respuesta incompleta.");
  }
  return value as XmlNode;
}

function optionalNode(value: unknown): XmlNode {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as XmlNode)
    : {};
}

const xmlText = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";

function registryVatCondition(person: XmlNode, details: XmlNode) {
  if (details.estadoClave !== "ACTIVO" || person.errorConstancia) return null;

  const general = optionalNode(person.datosRegimenGeneral);
  const monotributo = optionalNode(person.datosMonotributo);
  const activeTaxes = new Set(
    [...list(general.impuesto), ...list(monotributo.impuesto)]
      .map(optionalNode)
      .filter((tax) => tax.estadoImpuesto === "AC")
      .map((tax) => tax.idImpuesto),
  );
  const category = xmlText(
    optionalNode(monotributo.categoriaMonotributo).descripcionCategoria,
  );
  const conditions = [
    ...(!person.errorRegimenGeneral && activeTaxes.has("30") ? [1] : []),
    ...(!person.errorRegimenGeneral && activeTaxes.has("32") ? [4] : []),
    ...(!person.errorMonotributo &&
    activeTaxes.has("20") &&
    /^(?:CATEGOR[IÍ]A\s+)?[A-K](?:\s+(?:LOCACIONES|VENTA|PRESTACIONES|SERVICIOS)\b|$)/i.test(
      category,
    )
      ? [6]
      : []),
  ];
  if (activeTaxes.has("20") && !conditions.includes(6)) return null;
  return conditions.length === 1 ? conditions[0] : null;
}

function messages(input: unknown, name: string): ArcaMessage[] {
  if (!input) return [];
  return list(object(input)[name]).map((row) => ({
    code: String(object(row).Code ?? ""),
    text: String(object(row).Msg ?? ""),
  }));
}

const describe = (entries: ArcaMessage[]) =>
  entries
    .map(({ code, text }) => [code, text].filter(Boolean).join(" · "))
    .join(" / ")
    .slice(0, 2000);

function parseXml(xml: string): XmlNode {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml) || XMLValidator.validate(xml) !== true) {
    throw new Error("ARCA devolvió XML inválido.");
  }
  return object(parser.parse(xml));
}

function postProductionBilling(
  headers: Record<string, string>,
  payload: string,
  signal: AbortSignal,
) {
  return new Promise<{ status: number; xml: string }>((resolve, reject) => {
    const request = httpsRequest(
      urls.production.billing,
      {
        method: "POST",
        headers: { ...headers, "Content-Length": Buffer.byteLength(payload) },
        signal,
        minVersion: "TLSv1.2",
        // ARCA puede elegir un grupo DHE demasiado pequeño si se le ofrece.
        ciphers: "ECDHE+AESGCM",
      },
      (response) => {
        let xml = "";
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => {
          xml += chunk;
          if (xml.length > maxSoapResponseLength) {
            response.destroy(
              new Error("ARCA devolvió una respuesta demasiado extensa."),
            );
          }
        });
        response.once("error", reject);
        response.once("end", () => {
          resolve({ status: response.statusCode ?? 0, xml });
        });
      },
    );
    request.once("error", reject);
    request.end(payload);
  });
}

async function soap(
  url: string,
  action: string,
  body: string,
): Promise<XmlNode> {
  const headers = {
    "Content-Type": "text/xml; charset=utf-8",
    SOAPAction: `"${action}"`,
  };
  const payload = soapXml(body);
  const signal = AbortSignal.timeout(18_000);
  let status: number;
  let xml: string;
  if (url === urls.production.billing) {
    ({ status, xml } = await postProductionBilling(headers, payload, signal));
  } else {
    const response = await fetch(url, {
      method: "POST",
      headers,
      body: payload,
      signal,
      redirect: "error",
    });
    status = response.status;
    xml = await response.text();
  }
  if (xml.length > maxSoapResponseLength)
    throw new Error("ARCA devolvió una respuesta demasiado extensa.");
  const result = object(object(parseXml(xml).Envelope).Body);
  if (result.Fault) {
    const fault = object(result.Fault);
    const code = String(fault.faultcode || "");
    throw new ArcaSoapFault(/^[\w.:-]{1,80}$/.test(code) ? code : "");
  }
  if (status < 200 || status >= 300)
    throw new Error("ARCA devolvió HTTP " + status + ".");
  return result;
}

function signedTicketRequest(profile: BillingProfile, service: ArcaService) {
  const now = Date.now();
  const request =
    '<loginTicketRequest version="1.0"><header>' +
    tag("uniqueId", Math.floor(now / 1000)) +
    tag("generationTime", new Date(now - 120_000).toISOString()) +
    tag("expirationTime", new Date(now + 300_000).toISOString()) +
    "</header>" +
    tag("service", service) +
    "</loginTicketRequest>";
  const certificate = forge.pki.certificateFromPem(profile.certificate);
  const cms = forge.pkcs7.createSignedData();
  cms.content = forge.util.createBuffer(request, "utf8");
  cms.addCertificate(certificate);
  cms.addSigner({
    key: forge.pki.privateKeyFromPem(profile.privateKey),
    certificate,
    digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
      { type: forge.pki.oids.signingTime, value: new Date(now).toISOString() },
    ],
  });
  cms.sign();
  return forge.util.encode64(forge.asn1.toDer(cms.toAsn1()).getBytes());
}

function authorization(
  code: unknown,
  date: unknown,
  observations: ArcaMessage[],
): FiscalResult {
  const cae = String(code ?? "");
  const expiresAt = String(date ?? "").replace(
    /^(\d{4})(\d{2})(\d{2})$/,
    "$1-$2-$3",
  );
  if (!/^\d{14}$/.test(cae) || !isCalendarDate(expiresAt)) {
    throw new Error(
      "La autorización recibida está incompleta. Consultá el resultado.",
    );
  }
  return {
    kind: "authorized",
    cae,
    expiresAt,
    message: describe(observations) || undefined,
  };
}

function associatedXml(snapshot: FiscalSnapshot) {
  if (!snapshot.associated) return "";
  const associated = snapshot.associated;
  return (
    "<CbtesAsoc><CbteAsoc>" +
    tag("Tipo", INVOICE_C) +
    tag("PtoVta", associated.pointOfSale) +
    tag("Nro", associated.number) +
    tag("Cuit", snapshot.issuer.cuit) +
    tag("CbteFch", xmlDate(associated.date)) +
    "</CbteAsoc></CbtesAsoc>"
  );
}

@Injectable()
export class ArcaClient {
  async login(
    environment: FiscalEnvironment,
    profile: BillingProfile,
    service: ArcaService = "wsfe",
  ): Promise<AccessTicket> {
    const signed = signedTicketRequest(profile, service);
    const body = `<loginCms xmlns="${wsaaNamespace}">${tag("in0", signed)}</loginCms>`;
    const reply = await soap(urls[environment].login, "", body);
    const result = object(reply.loginCmsResponse).loginCmsReturn;
    const access = object(parseXml(String(result)).loginTicketResponse);
    const credentials = object(access.credentials);
    const expiresAt = String(object(access.header).expirationTime ?? "");
    const token = String(credentials.token ?? "");
    const sign = String(credentials.sign ?? "");
    if (!token || !sign || !(Date.parse(expiresAt) > Date.now())) {
      throw new Error("ARCA no devolvió un ticket de acceso vigente.");
    }
    return { token, sign, expiresAt };
  }

  async lookupRecipient(
    environment: FiscalEnvironment,
    issuerCuit: string,
    ticket: AccessTicket,
    cuit: string,
  ) {
    const method = "getPersona_v2";
    const request =
      tag("token", ticket.token) +
      tag("sign", ticket.sign) +
      tag("cuitRepresentada", issuerCuit) +
      tag("idPersona", cuit);
    const response = await soap(
      urls[environment].registry,
      "",
      `<a5:${method} xmlns:a5="${registryNamespace}">${request}</a5:${method}>`,
    );
    const person = object(object(response[method + "Response"]).personaReturn);
    const details = optionalNode(person.datosGenerales);
    if (person.errorConstancia && !details.idPersona) return null;
    if (details.idPersona !== cuit)
      throw new Error(
        "ARCA devolvió datos que no coinciden con el CUIT consultado.",
      );

    const name =
      xmlText(details.razonSocial) ||
      [details.apellido, details.nombre].map(xmlText).filter(Boolean).join(" ");
    if (!name) return null;

    const domicile = optionalNode(details.domicilioFiscal);
    const street = xmlText(domicile.direccion);
    const postalCode = xmlText(domicile.codPostal);
    const address = street
      ? [
          street,
          xmlText(domicile.localidad),
          xmlText(domicile.descripcionProvincia),
          postalCode ? `CP ${postalCode}` : "",
        ]
          .filter(Boolean)
          .join(", ")
      : null;
    return {
      cuit,
      name,
      address,
      vatCondition: registryVatCondition(person, details),
    };
  }

  async #request(
    environment: FiscalEnvironment,
    profile: BillingProfile,
    method: string,
    xml: string,
  ) {
    if (!profile.ticket)
      throw new Error("No hay credenciales temporales de ARCA.");
    const auth =
      "<Auth>" +
      tag("Token", profile.ticket.token) +
      tag("Sign", profile.ticket.sign) +
      tag("Cuit", profile.issuer.cuit) +
      "</Auth>";
    const body = `<${method} xmlns="${wsfeNamespace}">${auth}${xml}</${method}>`;
    const response = await soap(
      urls[environment].billing,
      wsfeNamespace + method,
      body,
    );
    return object(object(response[method + "Response"])[method + "Result"]);
  }

  async pointOfSaleEnabled(
    environment: FiscalEnvironment,
    profile: BillingProfile,
  ) {
    const result = await this.#request(
      environment,
      profile,
      "FEParamGetPtosVenta",
      "",
    );
    const errors = messages(result.Errors, "Err");
    if (errors.length) throw new Error(describe(errors));
    const points = list(object(result.ResultGet).PtoVenta).map(object);
    return points.some(
      (point) =>
        Number(point.Nro) === profile.issuer.pointOfSale &&
        point.Bloqueado === "N" &&
        (!point.FchBaja || point.FchBaja === "NULL") &&
        (point.EmisionTipo === "CAE" ||
          point.EmisionTipo === "CAE - Monotributo"),
    );
  }

  async recipientConditions(
    environment: FiscalEnvironment,
    profile: BillingProfile,
  ) {
    const result = await this.#request(
      environment,
      profile,
      "FEParamGetCondicionIvaReceptor",
      tag("ClaseCmp", "C"),
    );
    const errors = messages(result.Errors, "Err");
    if (errors.length) throw new Error(describe(errors));
    return list(object(result.ResultGet).CondicionIvaReceptor)
      .map(object)
      .map((row) => ({ id: Number(row.Id), name: String(row.Desc ?? "") }))
      .filter((row) => Number.isInteger(row.id) && row.id > 0 && row.name);
  }

  async latest(
    environment: FiscalEnvironment,
    profile: BillingProfile,
    type: number,
  ) {
    const result = await this.#request(
      environment,
      profile,
      "FECompUltimoAutorizado",
      tag("PtoVta", profile.issuer.pointOfSale) + tag("CbteTipo", type),
    );
    const errors = messages(result.Errors, "Err");
    if (errors.length) throw new Error(describe(errors));
    const number = Number(result.CbteNro);
    if (
      !Number.isInteger(number) ||
      number < 0 ||
      number > 99_999_999 ||
      Number(result.PtoVta) !== profile.issuer.pointOfSale ||
      Number(result.CbteTipo) !== type
    ) {
      throw new Error(
        "ARCA no devolvió el último número de la serie solicitada.",
      );
    }
    return number;
  }

  async issue(
    environment: FiscalEnvironment,
    profile: BillingProfile,
    type: number,
    number: number,
    snapshot: FiscalSnapshot,
  ): Promise<FiscalResult> {
    const total = (snapshot.totalAmountCents / 100).toFixed(2);
    const recipient = snapshot.recipient;
    const header =
      tag("CantReg", 1) +
      tag("PtoVta", profile.issuer.pointOfSale) +
      tag("CbteTipo", type);
    const detail =
      tag("Concepto", 1) +
      tag("DocTipo", recipient.documentType) +
      tag("DocNro", recipient.documentNumber) +
      tag("CbteDesde", number) +
      tag("CbteHasta", number) +
      tag("CbteFch", xmlDate(snapshot.date)) +
      tag("ImpTotal", total) +
      tag("ImpTotConc", 0) +
      tag("ImpNeto", total) +
      tag("ImpOpEx", 0) +
      tag("ImpTrib", 0) +
      tag("ImpIVA", 0) +
      tag("MonId", "PES") +
      tag("MonCotiz", 1) +
      tag("CondicionIVAReceptorId", recipient.vatCondition) +
      associatedXml(snapshot);
    const result = await this.#request(
      environment,
      profile,
      "FECAESolicitar",
      `<FeCAEReq><FeCabReq>${header}</FeCabReq><FeDetReq><FECAEDetRequest>${detail}</FECAEDetRequest></FeDetReq></FeCAEReq>`,
    );
    const errors = messages(result.Errors, "Err");
    const responseHeader = result.FeCabResp
      ? object(result.FeCabResp)
      : undefined;
    const row = result.FeDetResp
      ? object(object(result.FeDetResp).FECAEDetResponse)
      : undefined;
    const observations = messages(row?.Observaciones, "Obs");
    const diagnostics = [...errors, ...observations];
    if (
      responseHeader?.Reproceso === "S" ||
      row?.Reproceso === "S" ||
      diagnostics.some((entry) =>
        ["500", "501", "502", "10016"].includes(entry.code),
      )
    ) {
      throw new Error(
        describe(diagnostics) ||
          "ARCA informó que reprocesó la solicitud. Consultá el resultado.",
      );
    }
    if (row?.Resultado === "R" || responseHeader?.Resultado === "R") {
      return {
        kind: "rejected",
        message: describe(diagnostics) || "ARCA rechazó el comprobante.",
      };
    }
    if (
      row?.Resultado !== "A" ||
      responseHeader?.Resultado !== "A" ||
      Number(responseHeader.PtoVta) !== profile.issuer.pointOfSale ||
      Number(responseHeader.CbteTipo) !== type ||
      Number(row.CbteDesde) !== number ||
      Number(row.CbteHasta) !== number
    ) {
      throw new Error(
        describe(errors) ||
          "ARCA no confirmó esta solicitud. Consultá el resultado.",
      );
    }
    return authorization(row.CAE, row.CAEFchVto, observations);
  }

  async consult(
    environment: FiscalEnvironment,
    profile: BillingProfile,
    type: number,
    number: number,
    snapshot: FiscalSnapshot,
  ) {
    const result = await this.#request(
      environment,
      profile,
      "FECompConsultar",
      "<FeCompConsReq>" +
        tag("CbteTipo", type) +
        tag("CbteNro", number) +
        tag("PtoVta", profile.issuer.pointOfSale) +
        "</FeCompConsReq>",
    );
    const errors = messages(result.Errors, "Err");
    if (errors.length === 1 && errors[0].code === "602" && !result.ResultGet)
      return null;
    if (errors.length) throw new Error(describe(errors));
    const row = object(result.ResultGet);
    const recipient = snapshot.recipient;
    const associated = row.CbtesAsoc
      ? list(object(row.CbtesAsoc).CbteAsoc).map(object)
      : [];
    if (
      row.Resultado !== "A" ||
      row.EmisionTipo !== "CAE" ||
      Number(row.PtoVta) !== profile.issuer.pointOfSale ||
      Number(row.CbteTipo) !== type ||
      Number(row.CbteDesde) !== number ||
      Number(row.CbteHasta) !== number ||
      Number(row.Concepto) !== 1 ||
      row.CbteFch !== xmlDate(snapshot.date) ||
      Number(row.DocTipo) !== recipient.documentType ||
      Number(row.DocNro) !== Number(recipient.documentNumber) ||
      (row.CondicionIVAReceptorId !== undefined &&
        Number(row.CondicionIVAReceptorId) !== recipient.vatCondition) ||
      Math.round(Number(row.ImpTotal) * 100) !== snapshot.totalAmountCents ||
      row.MonId !== "PES" ||
      Number(row.MonCotiz) !== 1 ||
      (type === CREDIT_NOTE_C &&
        (associated.length !== 1 ||
          Number(associated[0].Tipo) !== INVOICE_C ||
          Number(associated[0].PtoVta) !== snapshot.associated?.pointOfSale ||
          Number(associated[0].Nro) !== snapshot.associated?.number))
    ) {
      throw new Error(
        "El comprobante en ARCA difiere de la solicitud guardada. Conciliá el comprobante antes de continuar.",
      );
    }
    return authorization(
      row.CodAutorizacion,
      row.FchVto,
      messages(row.Observaciones, "Obs"),
    );
  }
}
