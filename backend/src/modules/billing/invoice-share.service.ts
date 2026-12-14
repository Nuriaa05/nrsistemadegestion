import { createHmac, timingSafeEqual } from "node:crypto";
import {
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { OnlineConfig } from "../../config/online.config";
import { PrismaService } from "../../prisma/prisma.service";
import { DataExportAuditService } from "../backups/data-export-audit.service";
import { INVOICE_C } from "./fiscal-document";

export const sharedInvoicePath = "/api/billing/shared-invoice";
const linkLifetimeMs = 7 * 24 * 60 * 60 * 1_000;
const tokenPattern = /^([\w-]{1,128})\.(\d{13})\.([\w-]{43})$/;
const unavailable = "El enlace de la factura no está disponible o ya venció.";

function sign(payload: string, key: Buffer) {
  return createHmac("sha256", key)
    .update("nr:shared-invoice:v1\0")
    .update(payload)
    .digest("base64url");
}

@Injectable()
export class InvoiceShareService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly audit: DataExportAuditService,
  ) {}

  async create(documentId: string) {
    const online = this.config.get<OnlineConfig>("online");
    if (!online) {
      throw new ServiceUnavailableException(
        "Generá el enlace desde la versión online de NR.",
      );
    }
    const document = await this.shareableDocument(documentId);
    const expiresAt = Date.now() + linkLifetimeMs;
    const payload = `${document.id}.${expiresAt}`;
    const url = new URL(sharedInvoicePath, online.origin);
    url.hash = `${payload}.${sign(payload, online.fiscalEncryptionKey)}`;
    await this.audit.record("fiscal-documents", 1);
    return { url: url.toString(), expiresAt: new Date(expiresAt).toISOString() };
  }

  async open(token: unknown) {
    const online = this.config.get<OnlineConfig>("online");
    const match = typeof token === "string" ? tokenPattern.exec(token) : null;
    if (!online || !match) throw new NotFoundException(unavailable);
    const [, documentId, expiresAt, signature] = match;
    const expected = sign(`${documentId}.${expiresAt}`, online.fiscalEncryptionKey);
    if (
      Number(expiresAt) <= Date.now() ||
      !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))
    ) {
      throw new NotFoundException(unavailable);
    }
    return this.shareableDocument(documentId);
  }

  private async shareableDocument(id: string) {
    const document = await this.prisma.fiscalDocument.findFirst({
      where: {
        id,
        type: INVOICE_C,
        environment: "production",
        status: "authorized",
        sale: { status: "Confirmada" },
        OR: [{ creditNote: null }, { creditNote: { status: "rejected" } }],
      },
    });
    if (!document || document.number === null || !document.cae) {
      throw new NotFoundException(unavailable);
    }
    return { ...document, number: document.number, cae: document.cae };
  }
}
