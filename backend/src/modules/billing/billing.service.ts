import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import type { FiscalAttempt, FiscalDocument, Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { PrismaService } from "../../prisma/prisma.service";
import { SalesService, type SaleResponse } from "../sales/sales.service";
import {
  ARCA_REGISTRY_SERVICE,
  ArcaClient,
  ArcaSoapFault,
  type FiscalResult,
} from "./arca-client";
import {
  BillingCredentials,
  validateCertificate,
  type BillingProfile,
  type BillingState,
} from "./billing-credentials";
import type {
  IssueCreditNoteDto,
  IssueInvoiceDto,
  LookupFiscalRecipientDto,
  SaveBillingSettingsDto,
  SetAutomaticBillingDto,
} from "./billing.dto";
import {
  CREDIT_NOTE_C,
  INVOICE_C,
  RECEIVER_IDENTIFICATION_LIMIT_CENTS,
  UNRESOLVED_STATUSES,
  displayFiscalNumber,
  fiscalDate,
  isCalendarDate,
  isTaxId,
  readSnapshot,
  validateRecipient,
  type FiscalEnvironment,
  type FiscalSnapshot,
} from "./fiscal-document";

const environments: FiscalEnvironment[] = ["homologation", "production"];
const latestAttempt = {
  orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  take: 1,
} satisfies Prisma.FiscalAttemptFindManyArgs;
const conditionCacheMs = 60 * 60 * 1000;
type DocumentWithAttempt = FiscalDocument & { attempts: FiscalAttempt[] };
type AutomaticInvoiceResult = {
  environment?: FiscalEnvironment;
  status: string;
  number?: string | null;
  message?: string | null;
  document?: SaleResponse["fiscalDocuments"][number];
};

function publicSettings(state: BillingState) {
  const current = state.profiles[state.environment];
  return {
    environment: state.environment,
    enabled: current?.enabled ?? false,
    automatic: current?.enabled === true && current.automatic === true,
    issueDate: fiscalDate(),
    recipientIdentificationLimitCents: RECEIVER_IDENTIFICATION_LIMIT_CENTS,
    profiles: Object.fromEntries(
      environments.map((environment) => {
        const profile = state.profiles[environment];
        return [
          environment,
          profile
            ? {
                enabled: profile.enabled,
                issuer: profile.issuer,
                hasCredentials: true,
              }
            : null,
        ];
      }),
    ),
  };
}

export function publicDocument(
  document: FiscalDocument,
  message?: string | null,
) {
  return {
    id: document.id,
    status: document.status === "issuing" ? "pending" : document.status,
    environment: document.environment,
    type: document.type,
    number:
      document.number == null
        ? null
        : displayFiscalNumber(document.pointOfSale, document.number),
    cae: document.cae,
    caeExpiresAt: document.caeExpiresAt,
    message: message ?? null,
    snapshot: readSnapshot(document.snapshot),
  };
}

@Injectable()
export class BillingService {
  private tail: Promise<unknown> = Promise.resolve();
  private conditions = new Map<
    FiscalEnvironment,
    {
      expires: number;
      values: { id: number; name: string }[];
    }
  >();

  constructor(
    private readonly prisma: PrismaService,
    private readonly sales: SalesService,
    private readonly credentials: BillingCredentials,
    private readonly arca: ArcaClient,
  ) {}

  private serialize<T>(action: () => Promise<T>): Promise<T> {
    const job = this.tail.then(action);
    this.tail = job.catch(() => undefined);
    return job;
  }

  async settings() {
    return publicSettings(await this.credentials.read());
  }

  saveSettings(dto: SaveBillingSettingsDto) {
    return this.serialize(async () => {
      const state = await this.credentials.read();
      const issuer = {
        cuit: dto.issuer.cuit,
        name: dto.issuer.name.trim(),
        address: dto.issuer.address.trim(),
        grossIncome: dto.issuer.grossIncome.trim(),
        activityStart: dto.issuer.activityStart,
        pointOfSale: dto.issuer.pointOfSale,
      };
      if (
        !isTaxId(issuer.cuit) ||
        !issuer.name ||
        !issuer.address ||
        !issuer.grossIncome ||
        !isCalendarDate(issuer.activityStart) ||
        issuer.activityStart > fiscalDate()
      ) {
        throw new BadRequestException(
          "Revisá el CUIT, la razón social, el domicilio, Ingresos Brutos y la fecha de inicio.",
        );
      }
      const previous = state.profiles[dto.environment];
      if (
        dto.environment === "production" &&
        dto.enabled &&
        (!previous?.enabled || state.environment !== dto.environment) &&
        !dto.confirmProduction
      ) {
        throw new BadRequestException(
          "Confirmá que querés habilitar la emisión de comprobantes reales.",
        );
      }
      const existing = await this.prisma.fiscalDocument.findFirst({
        where: {
          environment: dto.environment,
          OR: [
            { issuerCuit: { not: issuer.cuit } },
            { pointOfSale: { not: issuer.pointOfSale } },
          ],
        },
      });
      if (existing) {
        throw new ConflictException(
          "La base ya tiene comprobantes o intentos de otro CUIT o punto de venta en ese ambiente.",
        );
      }
      const certificate = dto.certificate?.trim() || previous?.certificate;
      const privateKey = dto.privateKey?.trim() || previous?.privateKey;
      if (!certificate || !privateKey) {
        throw new BadRequestException(
          "Cargá el certificado y su clave privada para guardar este ambiente.",
        );
      }
      const pair = validateCertificate(certificate, privateKey);
      const retainTicket =
        previous?.certificate === pair.certificate &&
        previous.issuer.cuit === issuer.cuit;
      state.profiles[dto.environment] = {
        ...pair,
        enabled: dto.enabled,
        automatic:
          dto.enabled &&
          state.environment === dto.environment &&
          previous?.issuer.cuit === issuer.cuit &&
          previous.issuer.pointOfSale === issuer.pointOfSale &&
          previous.automatic === true,
        issuer,
        ticket: retainTicket ? previous?.ticket : undefined,
        registryTicket: retainTicket ? previous?.registryTicket : undefined,
      };
      state.environment = dto.environment;
      await this.credentials.write(state);
      this.conditions.delete(dto.environment);
      return publicSettings(state);
    });
  }

  setAutomatic(dto: SetAutomaticBillingDto) {
    return this.serialize(async () => {
      const state = await this.credentials.read();
      this.assertReviewEnvironment(dto.environment, state.environment);
      this.assertEnabled(state, state.environment);
      const profile = state.profiles[state.environment]!;
      if ((profile.automatic ?? false) !== dto.automatic) {
        profile.automatic = dto.automatic;
        await this.credentials.write(state);
      }
      return publicSettings(state);
    });
  }

  testConnection() {
    return this.serialize(async () => {
      const state = await this.credentials.read();
      const environment = state.environment;
      const profile = await this.profile(state, environment, false);
      return this.contactArca(async () => {
        if (environment === "homologation") {
          await this.arca.latest(environment, profile, INVOICE_C);
        } else if (
          !(await this.arca.pointOfSaleEnabled(environment, profile))
        ) {
          throw new BadRequestException(
            "El punto de venta no está habilitado para emitir por CAE.",
          );
        }
        return {
          environment,
          pointOfSale: profile.issuer.pointOfSale,
          ok: true,
        };
      });
    });
  }

  recipientConditions() {
    return this.serialize(async () => {
      const state = await this.credentials.read();
      const profile = await this.profile(state, state.environment);
      return this.getConditions(state.environment, profile);
    });
  }

  lookupRecipient({ cuit: input, environment }: LookupFiscalRecipientDto) {
    return this.serialize(async () => {
      const cuit = input.trim().replaceAll("-", "");
      if (!isTaxId(cuit))
        throw new BadRequestException("Ingresá un CUIT válido.");

      const state = await this.credentials.read();
      this.assertReviewEnvironment(environment, state.environment);
      const profile = state.profiles[environment];
      if (!profile)
        throw new ConflictException(
          "Completá la configuración fiscal de este ambiente.",
        );

      let ticket = profile.registryTicket;
      if (!ticket || !(Date.parse(ticket.expiresAt) > Date.now())) {
        ticket = await this.contactArca(async () => {
          try {
            return await this.arca.login(
              environment,
              profile,
              ARCA_REGISTRY_SERVICE,
            );
          } catch (error) {
            if (
              error instanceof ArcaSoapFault &&
              /(?:^|:)coe\.notAuthorized$/.test(error.code)
            ) {
              throw new ConflictException(
                "El certificado necesita autorización para Consulta a Padrón en este ambiente.",
              );
            }
            throw error;
          }
        });
        profile.registryTicket = ticket;
        await this.credentials.write(state);
      }
      const registryTicket = ticket;
      const recipient = await this.contactArca(() =>
        this.arca.lookupRecipient(
          environment,
          profile.issuer.cuit,
          registryTicket,
          cuit,
        ),
      );
      if (!recipient)
        throw new NotFoundException(
          "ARCA no devolvió una constancia para ese CUIT.",
        );
      return recipient;
    });
  }

  async forSale(id: string) {
    const [state, sale] = await Promise.all([
      this.credentials.read(),
      this.prisma.sale.findUnique({
        where: { id },
        include: {
          items: true,
          fiscalDocuments: { include: { attempts: latestAttempt } },
        },
      }),
    ]);
    if (!sale) throw new NotFoundException("Venta no encontrada.");
    const profile = state.profiles[state.environment];
    return {
      environment: state.environment,
      enabled: profile?.enabled ?? false,
      issuer: profile?.issuer ?? null,
      date: fiscalDate(),
      customerName: sale.customerName,
      saleStatus: sale.status,
      totalAmountCents: sale.totalAmountCents,
      requiresRecipientId:
        sale.totalAmountCents >= RECEIVER_IDENTIFICATION_LIMIT_CENTS,
      subtotalAmountCents: sale.subtotalAmountCents,
      discountAmountCents: sale.discountAmountCents,
      surchargeAmountCents: sale.surchargeAmountCents,
      lines: sale.items.map((item) => ({
        productName: item.productName,
        qty: item.qty,
        lineTotalAmountCents: item.lineTotalAmountCents,
      })),
      documents: sale.fiscalDocuments.map((row) =>
        publicDocument(row, row.attempts[0]?.message),
      ),
    };
  }

  async authorizedDocument(id: string) {
    const document = await this.prisma.fiscalDocument.findUnique({
      where: { id },
    });
    if (
      !document ||
      document.status !== "authorized" ||
      document.number === null ||
      !document.cae
    ) {
      throw new NotFoundException("No se encontró un comprobante autorizado.");
    }
    return { ...document, number: document.number, cae: document.cae };
  }

  issueInvoice(saleId: string, dto: IssueInvoiceDto) {
    return this.serialize(async () =>
      this.issueInvoiceInState(saleId, dto, await this.credentials.read()),
    );
  }

  async issueAutomatic(
    sale: SaleResponse,
  ): Promise<AutomaticInvoiceResult | undefined> {
    let environment: FiscalEnvironment | undefined;
    try {
      const initial = await this.credentials.read();
      environment = initial.environment;
      if (!publicSettings(initial).automatic) return;
      if (
        sale.customerId ||
        sale.customerName ||
        sale.customerPhone ||
        sale.totalAmountCents >= RECEIVER_IDENTIFICATION_LIMIT_CENTS ||
        sale.totalAmountCents <= 0
      ) {
        return {
          status: "skipped",
          environment,
          message: "La venta quedó pendiente de revisión fiscal en Ventas.",
        };
      }
      const expectedEnvironment = initial.environment;
      return await this.serialize(async () => {
        const state = await this.credentials.read();
        if (
          state.environment !== expectedEnvironment ||
          !publicSettings(state).automatic
        )
          return;
        const result = await this.issueInvoiceInState(
          sale.id,
          {
            environment: expectedEnvironment,
            operationId: randomUUID(),
            recipient: {
              vatCondition: 5,
              documentType: 99,
              documentNumber: "0",
            },
          },
          state,
        );
        return {
          environment: expectedEnvironment,
          status: result.status,
          number: result.number,
          message: result.message,
          document: {
            environment: result.environment,
            type: result.type,
            status: result.status,
          },
        };
      });
    } catch (error) {
      return {
        status: "failed",
        environment,
        message:
          error instanceof HttpException
            ? error.message
            : "No se pudo completar la emisión automática. Consultá la venta antes de volver a facturar.",
      };
    }
  }

  private async issueInvoiceInState(
    saleId: string,
    dto: IssueInvoiceDto,
    state: BillingState,
  ) {
    const environment = state.environment;
    this.assertReviewEnvironment(dto.environment, environment);
    const saved = await this.findDocument(saleId, environment, INVOICE_C);
    const previous = await this.returnExisting(dto.operationId, saved);
    if (previous) return previous;
    this.assertEnabled(state, environment);
    const sale = await this.prisma.sale.findUnique({
      where: { id: saleId },
      include: { items: true },
    });
    if (!sale) throw new NotFoundException("Venta no encontrada.");
    if (sale.status !== "Confirmada" || sale.totalAmountCents <= 0) {
      throw new ConflictException(
        "La venta debe estar confirmada y tener un total mayor a cero.",
      );
    }
    const date = fiscalDate();
    if (dto.issueDate && dto.issueDate !== date) {
      throw new ConflictException(
        "Cambió la fecha de emisión. Volvé a revisar el comprobante.",
      );
    }
    const recipient = validateRecipient(dto.recipient, sale.totalAmountCents);
    const profile = await this.profile(state, environment);
    const conditions = await this.getConditions(environment, profile);
    const condition = conditions.find(
      ({ id }) => id === recipient.vatCondition,
    );
    if (!condition) {
      throw new BadRequestException(
        "ARCA no admite esa condición frente al IVA para comprobantes C.",
      );
    }
    const snapshot: FiscalSnapshot = {
      date,
      issuer: profile.issuer,
      recipient: { ...recipient, vatDescription: condition.name },
      totalAmountCents: sale.totalAmountCents,
      subtotalAmountCents: sale.subtotalAmountCents,
      discountAmountCents: sale.discountAmountCents,
      surchargeAmountCents: sale.surchargeAmountCents,
      payment:
        sale.paymentMethodName ||
        (sale.paymentTerms === "DirectInstallments" ? "Cuenta corriente" : ""),
      lines: sale.items.map((row) => ({
        productName: row.productName,
        qty: row.qty,
        unitPriceAmountCents: row.unitPriceAmountCents,
        lineTotalAmountCents: row.lineTotalAmountCents,
      })),
    };
    return this.begin(
      environment,
      profile,
      saleId,
      INVOICE_C,
      dto.operationId,
      snapshot,
    );
  }

  issueCreditNote(saleId: string, dto: IssueCreditNoteDto) {
    return this.serialize(async () => {
      const state = await this.credentials.read();
      const environment = state.environment;
      this.assertReviewEnvironment(dto.environment, environment);
      const [invoice, saved] = await Promise.all([
        this.findDocument(saleId, environment, INVOICE_C),
        this.findDocument(saleId, environment, CREDIT_NOTE_C),
      ]);
      const previous = await this.returnExisting(dto.operationId, saved);
      if (previous) return previous;
      if (invoice?.status !== "authorized" || invoice.number === null) {
        throw new ConflictException(
          "La venta necesita una factura autorizada en este ambiente.",
        );
      }
      if (environment === "homologation") {
        const productionInvoice = await this.findDocument(
          saleId,
          "production",
          INVOICE_C,
        );
        if (productionInvoice && productionInvoice.status !== "rejected") {
          throw new ConflictException(
            "Gestioná la anulación en el ambiente de producción.",
          );
        }
      }
      const reason = dto.reason.trim();
      if (!reason)
        throw new BadRequestException("Ingresá el motivo de anulación.");
      const original = readSnapshot(invoice.snapshot);
      const profile = await this.profile(state, environment);
      const date = fiscalDate();
      if (dto.issueDate && dto.issueDate !== date) {
        throw new ConflictException(
          "Cambió la fecha de emisión. Volvé a revisar el comprobante.",
        );
      }
      const snapshot: FiscalSnapshot = {
        ...original,
        issuer: profile.issuer,
        date,
        associated: {
          pointOfSale: invoice.pointOfSale,
          number: invoice.number,
          date: original.date,
        },
      };
      return this.begin(
        environment,
        profile,
        saleId,
        CREDIT_NOTE_C,
        dto.operationId,
        snapshot,
        { invoiceId: invoice.id, cancelReason: reason },
      );
    });
  }

  reconcile(documentId: string) {
    return this.serialize(async () => {
      const document = await this.prisma.fiscalDocument.findUnique({
        where: { id: documentId },
        include: { attempts: latestAttempt },
      });
      if (!document) throw new NotFoundException("Comprobante no encontrado.");
      const attempt = document.attempts[0];
      if (document.status === "authorized")
        return this.finish(document, attempt?.message);
      if (!attempt || !UNRESOLVED_STATUSES.includes(document.status)) {
        throw new ConflictException(
          "Este comprobante no tiene una solicitud pendiente.",
        );
      }
      const state = await this.credentials.read();
      const environment = document.environment as FiscalEnvironment;
      const profile = await this.profile(state, environment, false);
      if (
        profile.issuer.cuit !== document.issuerCuit ||
        profile.issuer.pointOfSale !== document.pointOfSale
      ) {
        throw new ConflictException(
          "Configurá el CUIT y punto de venta originales para consultar este comprobante.",
        );
      }
      let result: FiscalResult | null;
      try {
        result = await this.arca.consult(
          environment,
          profile,
          document.type,
          attempt.number,
          readSnapshot(attempt.snapshot),
        );
        if (!result) {
          await this.checkSeries(
            environment,
            profile,
            document.type,
            attempt.number - 1,
          );
        }
      } catch (error) {
        return this.persistOutcome(
          document,
          attempt,
          null,
          this.errorMessage(error),
        );
      }
      if (result) return this.persistOutcome(document, attempt, result);
      if (!profile.enabled || state.environment !== environment) {
        return this.persistOutcome(
          document,
          attempt,
          null,
          "ARCA todavía no tiene el comprobante. Activá el ambiente correspondiente para reenviar.",
        );
      }
      return this.send(environment, profile, document, attempt);
    });
  }

  private findDocument(
    saleId: string,
    environment: FiscalEnvironment,
    type: number,
  ) {
    return this.prisma.fiscalDocument.findUnique({
      where: { saleId_environment_type: { saleId, environment, type } },
      include: { attempts: latestAttempt },
    });
  }

  private async returnExisting(
    operationId: string,
    document: DocumentWithAttempt | null,
  ) {
    const attempted = await this.prisma.fiscalAttempt.findUnique({
      where: { id: operationId },
    });
    if (attempted && attempted.documentId !== document?.id) {
      throw new ConflictException(
        "Ese identificador pertenece a otro comprobante.",
      );
    }
    if (!document) return undefined;
    if (document.status !== "rejected" || attempted) {
      return this.finish(document, document.attempts[0]?.message);
    }
    return undefined;
  }

  private async begin(
    environment: FiscalEnvironment,
    profile: BillingProfile,
    saleId: string,
    type: number,
    operationId: string,
    snapshot: FiscalSnapshot,
    credit?: { invoiceId: string; cancelReason: string },
  ) {
    const series = {
      environment,
      issuerCuit: profile.issuer.cuit,
      pointOfSale: profile.issuer.pointOfSale,
      type,
    };
    const otherIdentity = await this.prisma.fiscalDocument.findFirst({
      where: {
        environment,
        OR: [
          { issuerCuit: { not: series.issuerCuit } },
          { pointOfSale: { not: series.pointOfSale } },
        ],
      },
    });
    if (otherIdentity) {
      throw new ConflictException(
        "La configuración fiscal no coincide con el CUIT y punto de venta de esta base.",
      );
    }
    const unresolved = await this.prisma.fiscalDocument.findFirst({
      where: { ...series, status: { in: UNRESOLVED_STATUSES } },
      select: { sale: { select: { number: true } } },
    });
    if (unresolved) {
      throw new ConflictException(
        "Verificá primero el comprobante pendiente de la venta " +
          unresolved.sale.number +
          ".",
      );
    }
    const current = await this.checkSeries(environment, profile, type);
    if (current >= 99_999_999)
      throw new ConflictException(
        "Se agotó la numeración de esta serie fiscal.",
      );
    const snapshotJson = JSON.stringify(snapshot);
    const { document, attempt } = await this.prisma.$transaction(async (tx) => {
      const sale = await tx.sale.findUniqueOrThrow({
        where: { id: saleId },
        select: { status: true, totalAmountCents: true },
      });
      if (
        sale.status !== "Confirmada" ||
        sale.totalAmountCents !== snapshot.totalAmountCents
      ) {
        throw new ConflictException(
          "La venta cambió antes de enviar el comprobante.",
        );
      }
      const active = await tx.fiscalDocument.findFirst({
        where: { ...series, status: { in: UNRESOLVED_STATUSES } },
      });
      const existing = await tx.fiscalDocument.findUnique({
        where: { saleId_environment_type: { saleId, environment, type } },
        include: { attempts: latestAttempt },
      });
      if (active || (existing && existing.status !== "rejected")) {
        throw new ConflictException(
          "Ya existe una emisión para esta serie. Volvé a consultar el estado.",
        );
      }
      const data = {
        ...series,
        status: "issuing",
        snapshot: snapshotJson,
        ...credit,
      };
      const document = existing
        ? await tx.fiscalDocument.update({ where: { id: existing.id }, data })
        : await tx.fiscalDocument.create({ data: { ...data, saleId } });
      const previousTime = existing?.attempts[0]?.createdAt.getTime() ?? 0;
      const attempt = await tx.fiscalAttempt.create({
        data: {
          id: operationId,
          documentId: document.id,
          number: current + 1,
          snapshot: snapshotJson,
          outcome: "issuing",
          createdAt: new Date(Math.max(Date.now(), previousTime + 1)),
        },
      });
      return { document, attempt };
    });
    return this.send(environment, profile, document, attempt);
  }

  private async send(
    environment: FiscalEnvironment,
    profile: BillingProfile,
    document: FiscalDocument,
    attempt: FiscalAttempt,
  ) {
    let result: FiscalResult;
    try {
      result = await this.arca.issue(
        environment,
        profile,
        document.type,
        attempt.number,
        readSnapshot(attempt.snapshot),
      );
    } catch (error) {
      return this.persistOutcome(
        document,
        attempt,
        null,
        this.errorMessage(error),
      );
    }
    return this.persistOutcome(document, attempt, result);
  }

  private async persistOutcome(
    document: FiscalDocument,
    attempt: FiscalAttempt,
    result: FiscalResult | null,
    problem?: string,
  ) {
    const status = result?.kind ?? "pending";
    const message = result?.message ?? problem ?? null;
    const updated = await this.prisma.$transaction(async (tx) => {
      const current = await tx.fiscalDocument.findUniqueOrThrow({
        where: { id: document.id },
      });
      if (current.status === "authorized") return current;
      await tx.fiscalAttempt.update({
        where: { id: attempt.id },
        data: { outcome: status, message },
      });
      return tx.fiscalDocument.update({
        where: { id: document.id },
        data:
          result?.kind === "authorized"
            ? {
                status,
                number: attempt.number,
                cae: result.cae,
                caeExpiresAt: result.expiresAt,
              }
            : { status },
      });
    });
    return this.finish(updated, message);
  }

  private async finish(document: FiscalDocument, message?: string | null) {
    let cancellationPending = false;
    if (document.type === CREDIT_NOTE_C && document.status === "authorized") {
      try {
        await this.sales.cancelWithCreditNote(document.saleId, document.id);
      } catch {
        cancellationPending = true;
      }
    }
    return { ...publicDocument(document, message), cancellationPending };
  }

  private async checkSeries(
    environment: FiscalEnvironment,
    profile: BillingProfile,
    type: number,
    expected?: number,
  ) {
    return this.contactArca(async () => {
      const local = await this.prisma.fiscalDocument.aggregate({
        where: {
          environment,
          issuerCuit: profile.issuer.cuit,
          pointOfSale: profile.issuer.pointOfSale,
          type,
          status: "authorized",
        },
        _max: { number: true },
        _count: { _all: true },
      });
      const remote = await this.arca.latest(environment, profile, type);
      const maximum = local._max.number ?? 0;
      if (
        remote !== maximum ||
        local._count._all !== maximum ||
        (expected !== undefined && expected !== remote)
      ) {
        throw new ConflictException(
          `La serie no coincide con ARCA (local: ${maximum}, ARCA: ${remote}). Conciliá los comprobantes antes de emitir.`,
        );
      }
      return remote;
    });
  }

  private assertEnabled(state: BillingState, environment: FiscalEnvironment) {
    if (!state.profiles[environment]?.enabled)
      throw new ConflictException(
        "La facturación electrónica está desactivada en este ambiente.",
      );
  }

  private assertReviewEnvironment(
    expected: FiscalEnvironment,
    active: FiscalEnvironment,
  ) {
    if (expected !== active) {
      throw new ConflictException(
        "Cambió el ambiente de facturación. Volvé a revisar el comprobante.",
      );
    }
  }

  private async profile(
    state: BillingState,
    environment: FiscalEnvironment,
    requireEnabled = true,
  ) {
    if (requireEnabled) this.assertEnabled(state, environment);
    const profile = state.profiles[environment];
    if (!profile)
      throw new ConflictException(
        "Completá la configuración fiscal de este ambiente.",
      );
    if (
      !profile.ticket ||
      Date.parse(profile.ticket.expiresAt) <= Date.now() + 30_000
    ) {
      profile.ticket = await this.contactArca(() =>
        this.arca.login(environment, profile),
      );
      await this.credentials.write(state);
    }
    return profile;
  }

  private async getConditions(
    environment: FiscalEnvironment,
    profile: BillingProfile,
  ) {
    const cached = this.conditions.get(environment);
    if (cached && cached.expires > Date.now()) return cached.values;
    const values = await this.contactArca(() =>
      this.arca.recipientConditions(environment, profile),
    );
    if (!values.length)
      throw new ServiceUnavailableException(
        "ARCA no devolvió condiciones de IVA para comprobantes C.",
      );
    this.conditions.set(environment, {
      values,
      expires: Date.now() + conditionCacheMs,
    });
    return values;
  }

  private async contactArca<T>(action: () => Promise<T>): Promise<T> {
    try {
      return await action();
    } catch (error) {
      if (
        error instanceof ConflictException ||
        error instanceof BadRequestException
      )
        throw error;
      throw new ServiceUnavailableException(this.errorMessage(error));
    }
  }

  private errorMessage(error: unknown) {
    if (
      error instanceof Error &&
      error.name !== "TimeoutError" &&
      error.name !== "AbortError" &&
      error.message !== "fetch failed"
    ) {
      return error.message.slice(0, 2000);
    }
    return "No se pudo obtener respuesta de ARCA. Verificá la conexión e intentá nuevamente.";
  }
}
