import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Download, FileUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError } from "@/lib/api-client";
import { downloadBlob } from "@/lib/csv";
import { exportAuditQueryKey } from "@/lib/export-audit";
import { getMutationErrorMessage } from "@/lib/mutation-errors";
import {
  productsRepository,
  type ProductImportRow,
} from "@/lib/repositories/products-repository";

const REVIEW_PAGE_SIZE = 40;
const actionLabels = {
  create: "Crear producto",
  update: "Actualizar producto",
  unchanged: "Sin cambios",
};

export function ProductImportDialog({
  onImported,
}: {
  onImported: (count: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState("");
  const [page, setPage] = useState(0);
  const queryClient = useQueryClient();
  const download = useMutation({
    mutationFn: () => productsRepository.downloadWorkbook(),
    onSuccess: (workbook) => {
      downloadBlob("plantilla-productos.xlsx", workbook);
      void queryClient.invalidateQueries({ queryKey: exportAuditQueryKey });
    },
  });
  const preview = useMutation({
    mutationFn: (selected: File) =>
      productsRepository.previewWorkbook(selected),
    onSuccess: () => setPage(0),
  });
  const confirm = useMutation({
    mutationFn: ({ file, fingerprint }: { file: File; fingerprint: string }) =>
      productsRepository.confirmWorkbook(file, fingerprint),
    onSuccess: ({ imported }) => {
      setOpen(false);
      setFile(null);
      preview.reset();
      onImported(imported);
    },
  });
  const pending = preview.isPending || confirm.isPending;
  const issue = confirm.error ?? preview.error;
  const details = issue instanceof ApiError ? issue.details : null;
  const changedRows =
    details &&
    typeof details === "object" &&
    "rows" in details &&
    Array.isArray(details.rows)
      ? (details.rows as ProductImportRow[])
      : null;
  const rows = changedRows ?? preview.data?.rows;
  const withErrors =
    rows?.filter(({ errors }) => errors.length > 0).length ?? 0;
  const creates =
    rows?.filter(({ action, errors }) => action === "create" && !errors.length)
      .length ?? 0;
  const updates =
    rows?.filter(({ action, errors }) => action === "update" && !errors.length)
      .length ?? 0;
  const reviewRows =
    rows?.filter(
      ({ action, errors }) => errors.length || action !== "unchanged",
    ) ?? [];
  const pageCount = Math.ceil(reviewRows.length / REVIEW_PAGE_SIZE);
  const currentPage = Math.min(page, Math.max(0, pageCount - 1));
  const visibleRows = reviewRows.slice(
    currentPage * REVIEW_PAGE_SIZE,
    (currentPage + 1) * REVIEW_PAGE_SIZE,
  );

  function selectFile(next: File | null) {
    preview.reset();
    confirm.reset();
    setFileError("");
    setFile(null);
    if (!next) return;
    if (!next.name.toLowerCase().endsWith(".xlsx")) {
      setFileError("Seleccioná un archivo con extensión .xlsx.");
    } else if (next.size > 2 * 1024 * 1024) {
      setFileError("La planilla no puede superar los 2 MB.");
    } else {
      setFile(next);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        if (!next) {
          selectFile(null);
          download.reset();
        }
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">
          <FileUp /> Importar desde Excel
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>Importar productos desde Excel</DialogTitle>
          <DialogDescription>
            Editá los productos de la planilla y elegí Sí o No en Habilitado
            para vender. Conservá la referencia de edición de cada ficha. Usá
            Código y Stock inicial al cargar productos nuevos.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-end gap-3">
          <Button
            type="button"
            variant="outline"
            className="shrink-0"
            disabled={pending || download.isPending}
            onClick={() => download.mutate()}
          >
            <Download />{" "}
            {download.isPending
              ? "Preparando planilla…"
              : "Descargar planilla con productos"}
          </Button>
          <div className="min-w-0 flex-1 space-y-1.5">
            <Label htmlFor="product-workbook">
              Planilla de productos (.xlsx)
            </Label>
            <Input
              id="product-workbook"
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              disabled={pending}
              onChange={(event) => selectFile(event.target.files?.[0] ?? null)}
            />
          </div>
          <Button
            variant="outline"
            disabled={pending || !file}
            onClick={() => {
              if (file) {
                confirm.reset();
                preview.mutate(file);
              }
            }}
          >
            {preview.isPending ? "Revisando…" : "Revisar planilla"}
          </Button>
        </div>
        {(fileError || issue) && (
          <p role="alert" className="text-sm text-destructive">
            {fileError || issue?.message}
          </p>
        )}
        {download.isError && (
          <p role="alert" className="text-sm text-destructive">
            {getMutationErrorMessage(
              download.error,
              "No se pudo descargar la planilla.",
            )}
          </p>
        )}
        {rows && (
          <div className="space-y-2">
            <p role="status" className="text-sm text-muted-foreground">
              Altas: {creates} · Actualizaciones: {updates} · Sin cambios:{" "}
              {rows.length - withErrors - creates - updates}
              {withErrors > 0 &&
                ` · ${withErrors} con errores. Corregí la planilla y volvé a subirla.`}
            </p>
            {visibleRows.length > 0 && (
              <div className="max-h-80 overflow-auto rounded-md border">
                <table
                  className="w-full text-sm"
                  aria-label="Vista previa de productos"
                >
                  <thead className="sticky top-0 bg-muted text-muted-foreground">
                    <tr>
                      <th scope="col" className="p-2 text-right">
                        Fila
                      </th>
                      <th scope="col" className="p-2 text-left">
                        Producto
                      </th>
                      <th scope="col" className="p-2 text-left">
                        Rubro
                      </th>
                      <th scope="col" className="p-2 text-right">
                        Stock inicial
                      </th>
                      <th scope="col" className="p-2 text-left">
                        Validación
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {visibleRows.map(
                      ({
                        row,
                        name,
                        barcode,
                        category,
                        stock,
                        action,
                        errors,
                      }) => (
                        <tr key={row} className="align-top">
                          <td className="p-2 text-right tabular-nums">{row}</td>
                          <td className="p-2 break-words">
                            {name || "—"}
                            {barcode && (
                              <span className="block text-xs text-muted-foreground">
                                {barcode}
                              </span>
                            )}
                          </td>
                          <td className="p-2 break-words">{category || "—"}</td>
                          <td className="p-2 text-right tabular-nums">
                            {stock ?? "—"}
                          </td>
                          <td className="p-2">
                            {errors.length ? (
                              <ul className="space-y-1 text-destructive">
                                {errors.map(({ field, message }) => (
                                  <li key={`${field}:${message}`}>
                                    <strong>{field}</strong> · {message}
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              actionLabels[action]
                            )}
                          </td>
                        </tr>
                      ),
                    )}
                  </tbody>
                </table>
              </div>
            )}
            {pageCount > 1 && (
              <div className="flex items-center justify-end gap-2 text-sm">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={currentPage === 0}
                  onClick={() => setPage(currentPage - 1)}
                >
                  Anterior
                </Button>
                <span>
                  Página {currentPage + 1} de {pageCount}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={currentPage + 1 === pageCount}
                  onClick={() => setPage(currentPage + 1)}
                >
                  Siguiente
                </Button>
              </div>
            )}
          </div>
        )}
        <DialogFooter>
          <Button
            variant="outline"
            disabled={pending}
            onClick={() => {
              selectFile(null);
              setOpen(false);
            }}
          >
            Cancelar
          </Button>
          <Button
            disabled={
              pending ||
              !preview.data?.fingerprint ||
              !file ||
              confirm.isError ||
              creates + updates === 0
            }
            onClick={() => {
              if (file && preview.data?.fingerprint)
                confirm.mutate({ file, fingerprint: preview.data.fingerprint });
            }}
          >
            {confirm.isPending ? "Importando…" : "Confirmar importación"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
