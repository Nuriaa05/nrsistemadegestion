import { toast } from "sonner";
import { apiClient } from "@/lib/api-client";
import { downloadCSV, type CsvCell } from "@/lib/csv";
import { getMutationErrorMessage } from "@/lib/mutation-errors";

export const exportAuditQueryKey = ["data-export-audit"] as const;

type ExportAuditPage = {
  entries: {
    id: number;
    actor: string;
    section: string;
    rowCount: number;
    createdAt: string;
  }[];
  nextBefore: number | null;
};

export const getExportAudit = (before: number | undefined) =>
  apiClient.get<ExportAuditPage>("/data-exports/audit", { before });

export async function recordDataExport(section: string, rowCount: number) {
  if (import.meta.env.MODE !== "demo") {
    await apiClient.post("/data-exports/audit", { section, rowCount });
  }
}

export async function downloadAuditedCSV(
  section: string,
  filename: string,
  rows: CsvCell[][],
  rowCount = rows.length - 1,
) {
  try {
    await recordDataExport(section, rowCount);
    downloadCSV(filename, rows);
  } catch (error) {
    toast.error(
      getMutationErrorMessage(error, "No se pudo exportar la planilla."),
    );
  }
}
