import { useDeferredValue, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  ArchiveRestore,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
} from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app-shell";
import { Pager } from "@/components/collections-controls";
import { CustomerForm } from "@/components/collections-forms";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardToolbar } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type { Customer } from "@/lib/collections";
import { collectionsRepository as repo } from "@/lib/repositories/collections-repository";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 25;
const cellClass = "px-5 py-3 align-middle";

export function ClientesPage() {
  const client = useQueryClient();
  const [search, setSearch] = useState("");
  const query = useDeferredValue(search.trim());
  const [page, setPage] = useState(0);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [editing, setEditing] = useState<{ customer?: Customer } | null>(null);
  const [archiving, setArchiving] = useState<Customer | null>(null);

  const customers = useQuery({
    queryKey: ["customers", "directory", query, includeArchived, page],
    queryFn: () =>
      repo.customers({
        q: query || undefined,
        includeInactive: includeArchived,
        take: PAGE_SIZE,
        skip: page * PAGE_SIZE,
      }),
  });
  const mutation = useMutation({
    mutationFn: (action: () => Promise<unknown>) => action(),
    onSuccess: () => {
      toast.success(
        archiving
          ? "Cliente archivado"
          : editing
            ? "Cliente guardado"
            : "Cliente activado",
      );
      setEditing(null);
      setArchiving(null);
      void client.invalidateQueries({ queryKey: ["customers"] });
      void client.invalidateQueries({
        queryKey: ["reports", "model-rankings"],
      });
      void client.invalidateQueries({
        queryKey: ["reports", "customer-purchases-list"],
      });
      void client.invalidateQueries({ queryKey: ["price-preview"] });
      void client.invalidateQueries({ queryKey: ["sale-price"] });
      void client.invalidateQueries({ queryKey: ["sale-quote"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  return (
    <AppShell
      title="Clientes"
      actions={
        <Button onClick={() => setEditing({})} disabled={mutation.isPending}>
          <Plus /> Nuevo cliente
        </Button>
      }
    >
      <Card role="region" aria-label="Listado de clientes">
        <CardToolbar className="flex-col items-stretch gap-3 sm:flex-row sm:items-center">
          <div className="relative min-w-0 flex-1">
            <Search
              aria-hidden="true"
              className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              aria-label="Buscar clientes"
              placeholder="Nombre, celular, DNI o CUIT"
              className="pl-9"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(0);
              }}
            />
          </div>
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <Switch
              checked={includeArchived}
              onCheckedChange={(checked) => {
                setIncludeArchived(checked);
                setPage(0);
              }}
            />
            Incluir archivados
          </label>
        </CardToolbar>
        {customers.isPending ? (
          <p className="px-5 py-4 text-sm" role="status">
            Cargando clientes…
          </p>
        ) : customers.isError ? (
          <div
            className="flex flex-wrap items-center gap-3 px-5 py-4 text-sm text-destructive"
            role="alert"
          >
            <p>No se pudieron cargar los clientes.</p>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void customers.refetch()}
            >
              Reintentar
            </Button>
          </div>
        ) : customers.data.items.length === 0 ? (
          <p className="px-5 py-4 text-sm text-muted-foreground">
            {query || page > 0
              ? "No se encontraron clientes."
              : "Todavía no hay clientes en el listado."}
          </p>
        ) : (
          <div className="max-h-[640px] overflow-auto">
            <table className="w-full min-w-[730px] text-left text-sm">
              <thead className="sticky top-0 z-10 border-b border-border bg-card text-foreground">
                <tr>
                  {[
                    "Nombre",
                    "Celular",
                    "Documento",
                    "Localidad",
                    "Notas",
                    "Acciones",
                  ].map((heading) => (
                    <th
                      scope="col"
                      className={cn(
                        "app-table-heading font-medium",
                        heading === "Acciones" && "w-24 text-center",
                      )}
                      key={heading}
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {customers.data.items.map((customer) => (
                  <tr
                    className="border-b border-border/60 last:border-0 hover:bg-muted/30"
                    key={customer.id}
                  >
                    <td className={cn(cellClass, "font-medium")}>
                      {customer.name.trim() || "—"}
                      {!customer.active && (
                        <p className="text-xs text-muted-foreground">
                          Archivado
                        </p>
                      )}
                    </td>
                    <td className={cn(cellClass, "whitespace-nowrap")}>
                      {customer.phone || "—"}
                      {customer.phoneModel && (
                        <p className="max-w-48 whitespace-normal break-words text-xs text-muted-foreground">
                          {customer.phoneModel}
                        </p>
                      )}
                    </td>
                    <td className={cn(cellClass, "whitespace-nowrap")}>
                      {customer.taxId
                        ? `CUIT ${customer.taxId}`
                        : customer.documentNumber
                          ? [customer.documentType, customer.documentNumber]
                              .filter(Boolean)
                              .join(" ")
                          : "—"}
                    </td>
                    <td className={cellClass}>
                      {customer.locality || customer.province || "—"}
                      {customer.locality && customer.province && (
                        <p className="text-xs text-muted-foreground">
                          {customer.province}
                        </p>
                      )}
                    </td>
                    <td
                      className={cn(
                        cellClass,
                        "max-w-xs whitespace-pre-wrap break-words text-muted-foreground",
                      )}
                    >
                      {customer.notes || "—"}
                    </td>
                    <td className={cn(cellClass, "text-center")}>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="size-8"
                            aria-label={`Acciones de ${customer.name}`}
                            disabled={mutation.isPending}
                          >
                            <MoreHorizontal />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            onSelect={() => setEditing({ customer })}
                          >
                            <Pencil /> Editar
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          {customer.active ? (
                            <DropdownMenuItem
                              className="text-destructive focus:text-destructive"
                              onSelect={() => setArchiving(customer)}
                            >
                              <Archive /> Archivar
                            </DropdownMenuItem>
                          ) : (
                            <DropdownMenuItem
                              onSelect={() =>
                                mutation.mutate(() =>
                                  repo.archiveCustomer(customer.id, true),
                                )
                              }
                            >
                              <ArchiveRestore /> Activar
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {(page > 0 || customers.data?.hasMore) && (
          <Pager
            page={page}
            total={customers.data?.total ?? 0}
            change={setPage}
          />
        )}
      </Card>

      {editing && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !mutation.isPending) setEditing(null);
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {editing.customer ? "Editar cliente" : "Nuevo cliente"}
              </DialogTitle>
              <DialogDescription>
                Completá los datos del cliente.
              </DialogDescription>
            </DialogHeader>
            <CustomerForm
              customer={editing.customer}
              pending={mutation.isPending}
              submit={(action) => mutation.mutate(action)}
            />
          </DialogContent>
        </Dialog>
      )}

      <AlertDialog
        open={Boolean(archiving)}
        onOpenChange={(open) => {
          if (!open && !mutation.isPending) setArchiving(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Archivar cliente</AlertDialogTitle>
            <AlertDialogDescription>
              {archiving?.name} quedará en el listado de archivados. Podés
              volver a activarlo desde <strong>Incluir archivados</strong>.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={mutation.isPending}>
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={mutation.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={(event) => {
                event.preventDefault();
                if (archiving)
                  mutation.mutate(() =>
                    repo.archiveCustomer(archiving.id, false),
                  );
              }}
            >
              {mutation.isPending ? "Archivando…" : "Archivar"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppShell>
  );
}
