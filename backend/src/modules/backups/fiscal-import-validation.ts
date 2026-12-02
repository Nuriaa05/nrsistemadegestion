import { BadRequestException } from "@nestjs/common";
import type { DatabaseSync } from "node:sqlite";
import {
  isCalendarDate,
  isTaxId,
  readSnapshot,
} from "../billing/fiscal-document";

function invalid() {
  throw new BadRequestException(
    "El respaldo contiene documentos fiscales inconsistentes.",
  );
}

export function validateFiscalImport(database: DatabaseSync) {
  const invalidDocument = database
    .prepare(
      `
    SELECT 1
    FROM FiscalDocument d
    JOIN Sale s ON s.id = d.saleId
    LEFT JOIN FiscalDocument original ON original.id = d.invoiceId
    WHERE NOT EXISTS (
      SELECT 1 FROM FiscalAttempt a
      WHERE a.documentId = d.id AND a.snapshot = d.snapshot AND a.outcome = d.status
        AND (d.number IS NULL OR d.number = a.number)
    ) OR (d.type = 13 AND (
      original.type <> 11 OR original.status <> 'authorized' OR original.saleId <> d.saleId
      OR original.environment <> d.environment OR original.issuerCuit <> d.issuerCuit
      OR original.pointOfSale <> d.pointOfSale
    )) OR (s.status = 'Anulada' AND d.type = 11 AND d.status = 'authorized'
      AND (d.environment = 'production' OR NOT EXISTS (
        SELECT 1 FROM FiscalDocument p
        WHERE p.saleId = s.id AND p.environment = 'production' AND p.type = 11 AND p.status = 'authorized'
      )) AND NOT EXISTS (
        SELECT 1 FROM FiscalDocument n WHERE n.invoiceId = d.id AND n.status = 'authorized'
      ))
    LIMIT 1
  `,
    )
    .get();
  if (invalidDocument) invalid();

  const inconsistentSeries = database
    .prepare(
      `
    SELECT 1 FROM FiscalDocument
    GROUP BY environment
    HAVING COUNT(DISTINCT issuerCuit || '-' || pointOfSale) > 1
    UNION ALL
    SELECT 1 FROM FiscalDocument WHERE status IN ('issuing', 'pending')
    GROUP BY environment, issuerCuit, pointOfSale, type
    HAVING COUNT(*) > 1
    LIMIT 1
  `,
    )
    .get();
  if (inconsistentSeries) invalid();

  const rows = database
    .prepare(
      `
    SELECT a.snapshot, d.issuerCuit, d.pointOfSale, d.cae, d.caeExpiresAt, s.totalAmountCents
    FROM FiscalAttempt a JOIN FiscalDocument d ON d.id = a.documentId JOIN Sale s ON s.id = d.saleId
  `,
    )
    .iterate();
  for (const row of rows) {
    try {
      const snapshot = readSnapshot(String(row.snapshot));
      if (
        snapshot.issuer.cuit !== row.issuerCuit ||
        !isTaxId(snapshot.issuer.cuit) ||
        snapshot.issuer.pointOfSale !== row.pointOfSale ||
        !isCalendarDate(snapshot.issuer.activityStart) ||
        !isCalendarDate(snapshot.date) ||
        typeof snapshot.issuer.name !== "string" ||
        typeof snapshot.issuer.address !== "string" ||
        typeof snapshot.recipient.documentNumber !== "string" ||
        snapshot.totalAmountCents !== row.totalAmountCents ||
        !Array.isArray(snapshot.lines) ||
        (row.cae !== null &&
          (!/^\d{14}$/.test(String(row.cae)) ||
            !isCalendarDate(String(row.caeExpiresAt))))
      ) {
        invalid();
      }
    } catch {
      invalid();
    }
  }
}

export function preserveFiscalHistory(database: DatabaseSync) {
  const historyChanged = database
    .prepare(
      `
    SELECT 1 FROM (
      SELECT * FROM main.FiscalDocument WHERE status IN ('authorized', 'issuing', 'pending')
      EXCEPT
      SELECT * FROM incoming.FiscalDocument
    ) LIMIT 1
  `,
    )
    .get();
  const attemptLost = database
    .prepare(
      `
    SELECT 1 FROM (
      SELECT a.* FROM main.FiscalAttempt a JOIN main.FiscalDocument d ON d.id = a.documentId
      WHERE d.status IN ('authorized', 'issuing', 'pending')
      EXCEPT
      SELECT * FROM incoming.FiscalAttempt
    ) LIMIT 1
  `,
    )
    .get();
  const identityChanged = database
    .prepare(
      `
    SELECT 1 FROM main.FiscalDocument d JOIN incoming.FiscalDocument i ON d.environment = i.environment
    WHERE d.issuerCuit <> i.issuerCuit OR d.pointOfSale <> i.pointOfSale LIMIT 1
  `,
    )
    .get();
  if (historyChanged || attemptLost || identityChanged) {
    throw new BadRequestException(
      "Este respaldo perdería comprobantes o intentos fiscales o mezclaría puntos de venta. Usá un respaldo que conserve el historial actual.",
    );
  }
}
