import { Download, LoaderCircle } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { DataExportHistory } from "@/components/data-export-history";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { downloadCSV } from "@/lib/csv";
import {
  dataExportOptions,
  loadDataExport,
  type DataExportSection,
} from "@/lib/data-export";
import { exportAuditQueryKey, recordDataExport } from "@/lib/export-audit";
import { TZ } from "@/lib/formatters";
import { getMutationErrorMessage } from "@/lib/mutation-errors";

const wholesaleSections = [
  "price-lists",
  "price-list-tiers",
  "price-list-prices",
];
const excelSections: DataExportSection[] = [
  "customers",
  "products",
  "suppliers",
  "purchases",
  "purchase-items",
];
const serverSections = new Set<DataExportSection>([
  "sale-profits",
  "customer-plans",
  "collections",
  "collection-allocations",
  "card-accreditations",
  "refunds",
  "refund-cancellations",
  "inventory-lots",
  "inventory-allocations",
  "sales-orders",
  "sales-order-items",
  "sales-order-payments",
  "cash-sessions",
  "administrative-cash",
  "cash-movements",
  "fiscal-documents",
]);
const exportLabels = { xlsx: "Excel", csv: "CSV" } as const;
type ExportFormat = keyof typeof exportLabels;

export function DataExportControls({
  wholesaleEnabled,
}: {
  wholesaleEnabled: boolean;
}) {
  const queryClient = useQueryClient();
  const [section, setSection] = useState<DataExportSection>("products");
  const [exportingFormat, setExportingFormat] = useState<ExportFormat | null>(
    null,
  );
  const exporting = exportingFormat !== null;
  const availableOptions = wholesaleEnabled
    ? dataExportOptions
    : dataExportOptions.filter(
        (option) => !wholesaleSections.includes(option.id),
      );
  const selected =
    availableOptions.find((option) => option.id === section) ??
    availableOptions[0];
  const formats: ExportFormat[] = excelSections.includes(selected.id)
    ? ["xlsx", "csv"]
    : ["csv"];

  const exportData = async (format: ExportFormat) => {
    if (exporting) return;
    setExportingFormat(format);
    try {
      const rows = await loadDataExport(selected.id);
      if (!serverSections.has(selected.id)) {
        await recordDataExport(selected.id, rows.length - 1);
      }
      void queryClient.invalidateQueries({ queryKey: exportAuditQueryKey });
      const date = new Intl.DateTimeFormat("sv-SE", { timeZone: TZ }).format(
        new Date(),
      );
      const filename = `${selected.filename}-${date}.${format}`;
      if (format === "xlsx") {
        const { downloadExcel } = await import("@/lib/excel-export");
        await downloadExcel(filename, selected.label, rows);
      } else {
        downloadCSV(filename, rows);
      }
      toast.success(
        `${exportLabels[format]} generado: ${rows.length - 1} registros.`,
      );
    } catch (error) {
      toast.error(
        getMutationErrorMessage(
          error,
          "No se pudieron exportar los datos. Intentá nuevamente.",
        ),
      );
    } finally {
      setExportingFormat(null);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="min-w-0">
        <Label htmlFor="data-export-section">Sección</Label>
        <p
          id="data-export-description"
          className="mt-1 text-xs text-muted-foreground"
          aria-live="polite"
        >
          {selected.description}
        </p>
      </div>
      <div className="flex w-full min-w-0 flex-col gap-2 sm:flex-row">
        <Select
          value={selected.id}
          onValueChange={(value) => setSection(value as DataExportSection)}
          disabled={exporting}
        >
          <SelectTrigger
            id="data-export-section"
            className="sm:w-60"
            aria-describedby="data-export-description"
          >
            <SelectValue placeholder="Seleccionar sección" />
          </SelectTrigger>
          <SelectContent>
            {availableOptions.map((option) => (
              <SelectItem key={option.id} value={option.id}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {formats.map((format, index) => (
          <Button
            key={format}
            type="button"
            variant={index === 0 ? "default" : "outline"}
            className="shrink-0"
            onClick={() => void exportData(format)}
            disabled={exporting}
          >
            {exportingFormat === format ? (
              <LoaderCircle className="animate-spin" aria-hidden="true" />
            ) : (
              <Download aria-hidden="true" />
            )}
            {exportingFormat === format
              ? "Exportando..."
              : `Exportar ${exportLabels[format]}`}
          </Button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        Las exportaciones sirven para consultar datos en una planilla. Para
        restaurar el sistema completo, usá un respaldo SQLite (.db).
      </p>
      {import.meta.env.MODE !== "demo" && <DataExportHistory />}
    </div>
  );
}
