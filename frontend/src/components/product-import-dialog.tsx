import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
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
import {
  productsRepository,
  type ProductImportRow,
} from "@/lib/repositories/products-repository";

export function ProductImportDialog({
  onImported,
}: {
  onImported: (count: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState("");
  const preview = useMutation({
    mutationFn: (selected: File) =>
      productsRepository.previewWorkbook(selected),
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
        if (!next) selectFile(null);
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
            Completá una fila por producto nuevo. El stock inicial se registra
            cuando confirmás la importación.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-end gap-3">
          <Button asChild variant="outline" className="shrink-0">
            <a
              href={`${import.meta.env.BASE_URL}plantilla-productos.xlsx`}
              download="plantilla-productos.xlsx"
            >
              <Download /> Descargar plantilla
            </a>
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
        {rows && (
          <div className="space-y-2">
            <p role="status" className="text-sm text-muted-foreground">
              {rows.length - withErrors} de {rows.length} filas válidas
              {withErrors > 0 &&
                ` · ${withErrors} con errores. Corregí la planilla y volvé a subirla.`}
            </p>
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
                      Categoría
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
                  {rows.map(
                    ({ row, name, barcode, category, stock, errors }) => (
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
                            "Lista para importar"
                          )}
                        </td>
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
            </div>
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
              pending || !preview.data?.fingerprint || !file || confirm.isError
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
