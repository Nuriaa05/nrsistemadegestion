import { useRef, useState, type KeyboardEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Search,
  UserPlus,
} from "lucide-react";
import { toast } from "sonner";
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
import { ShippingFields } from "@/components/shipping-fields";
import type { Customer } from "@/lib/collections";
import type { ShippingDetails } from "@/lib/customer-details";
import { collectionsRepository } from "@/lib/repositories/collections-repository";
import { cn } from "@/lib/utils";

const CUSTOMER_PAGE_SIZE = 20;
type CustomerOption = Pick<Customer, "id" | "name" | "phone"> & ShippingDetails;

export function SaleCustomerCombobox({
  customerId,
  name,
  phone,
  required,
  includeShipping = false,
  onSelect,
}: {
  customerId: string;
  name: string;
  phone: string;
  required: boolean;
  includeShipping?: boolean;
  onSelect: (
    id: string,
    name: string,
    phone: string,
    shipping: ShippingDetails,
  ) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newPhoneModel, setNewPhoneModel] = useState("");
  const [shipping, setShipping] = useState<ShippingDetails>({});
  const listRef = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();
  const query = search.trim();
  const phoneQuery = /^[\d+()\s./-]+$/.test(query)
    ? query.replace(/\D/g, "").slice(0, 40)
    : "";
  const nameQuery = phoneQuery ? "" : query;
  const offset = page * CUSTOMER_PAGE_SIZE;
  const customers = useQuery({
    queryKey: ["customers", "sale", { phoneQuery, nameQuery, page }],
    queryFn: () =>
      collectionsRepository.findCustomers({
        q: nameQuery || undefined,
        phone: phoneQuery || undefined,
        take: CUSTOMER_PAGE_SIZE,
        skip: offset,
      }),
    enabled: open && !creating,
  });
  const items = customers.data?.items ?? [];
  const total = customers.data?.total ?? 0;
  const options: CustomerOption[] = [
    ...(!query && page === 0
      ? [
          {
            id: "",
            name: required ? "Sin cliente seleccionado" : "Consumidor final",
            phone: null,
          },
        ]
      : []),
    ...items,
  ];
  const exactMatch =
    Boolean(phoneQuery) &&
    items.some((customer) => customer.phone?.replace(/\D/g, "") === phoneQuery);
  const canCreate =
    !customers.isPending &&
    !customers.isFetching &&
    !customers.isError &&
    !exactMatch;
  const create = useMutation({
    mutationFn: () =>
      collectionsRepository.createCustomer({
        ...(includeShipping ? shipping : {}),
        name: newName.trim(),
        phone: newPhone.trim(),
        phoneModel: newPhoneModel.trim() || undefined,
      }),
    onSuccess: (customer) => {
      select(customer);
      void queryClient.invalidateQueries({ queryKey: ["customers"] });
      void queryClient.invalidateQueries({ queryKey: ["collections"] });
      toast.success("Cliente creado y seleccionado.");
    },
  });
  const canSaveCustomer =
    !create.isPending && Boolean(newName.trim()) && /\d/.test(newPhone);

  function select({
    id,
    name,
    phone,
    address,
    postalCode,
    province,
  }: CustomerOption) {
    onSelect(
      id,
      id ? name : "",
      phone ?? "",
      includeShipping ? { address, postalCode, province } : {},
    );
    setOpen(false);
    setSearch("");
    setPage(0);
    setCreating(false);
  }

  function startCreating() {
    const initialName = nameQuery || (query || customerId ? "" : name);
    const initialPhone = phoneQuery ? query : customerId ? "" : phone;
    setNewName(initialName.slice(0, 100));
    setNewPhone(initialPhone.slice(0, 40));
    setNewPhoneModel("");
    setShipping({});
    create.reset();
    setCreating(true);
  }

  function navigateOptions(event: KeyboardEvent<HTMLDivElement>) {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const buttons = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>(
        '[role="option"]',
      ),
    );
    if (!buttons.length) return;
    event.preventDefault();
    const current = buttons.indexOf(event.target as HTMLButtonElement);
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? buttons.length - 1
          : (current + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) %
            buttons.length;
    buttons[next]?.focus();
  }

  return (
    <div className="space-y-1.5">
      <Label htmlFor="sale-customer">
        Buscar cliente por nombre o teléfono
      </Label>
      <Dialog
        open={open}
        onOpenChange={(nextOpen) => {
          if (create.isPending) return;
          setOpen(nextOpen);
          if (!nextOpen) {
            setSearch("");
            setPage(0);
            setCreating(false);
          }
        }}
      >
        <DialogTrigger asChild>
          <button
            id="sale-customer"
            type="button"
            className="flex h-9 w-full min-w-0 items-center justify-between rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            <span
              className={cn("truncate", !customerId && "text-muted-foreground")}
            >
              {customerId
                ? [name, phone].filter(Boolean).join(" · ")
                : required
                  ? "Seleccioná o buscá un cliente"
                  : "Consumidor final"}
            </span>
            <Search className="ml-2 h-4 w-4 shrink-0 text-primary" />
          </button>
        </DialogTrigger>
        <DialogContent className="gap-3 p-4 sm:max-w-2xl sm:gap-4 sm:p-6">
          <DialogHeader className="pr-6">
            <DialogTitle>
              {creating ? "Nuevo cliente" : "Buscar clientes"}
            </DialogTitle>
            <DialogDescription className="sr-only">
              {creating
                ? "Completá los datos para crear y seleccionar el cliente."
                : "Buscá por nombre o teléfono y elegí un cliente."}
            </DialogDescription>
          </DialogHeader>
          {creating ? (
            <form
              className="space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                event.stopPropagation();
                if (canSaveCustomer) create.mutate();
              }}
            >
              <div className="space-y-1.5">
                <Label htmlFor="new-sale-customer-name">Nombre</Label>
                <Input
                  id="new-sale-customer-name"
                  autoFocus
                  required
                  maxLength={100}
                  value={newName}
                  disabled={create.isPending}
                  onChange={(event) => setNewName(event.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-sale-customer-phone">
                  Celular (obligatorio)
                </Label>
                <Input
                  id="new-sale-customer-phone"
                  type="tel"
                  autoComplete="tel"
                  required
                  maxLength={40}
                  value={newPhone}
                  disabled={create.isPending}
                  onChange={(event) => setNewPhone(event.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-sale-customer-phone-model">
                  Modelo de celular (opcional)
                </Label>
                <Input
                  id="new-sale-customer-phone-model"
                  maxLength={100}
                  value={newPhoneModel}
                  disabled={create.isPending}
                  onChange={(event) => setNewPhoneModel(event.target.value)}
                />
              </div>
              {includeShipping && (
                <ShippingFields
                  value={shipping}
                  onChange={setShipping}
                  disabled={create.isPending}
                />
              )}
              {create.error ? (
                <p role="alert" className="text-sm text-destructive">
                  {create.error.message}
                </p>
              ) : null}
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={create.isPending}
                  onClick={() => setCreating(false)}
                >
                  Volver
                </Button>
                <Button type="submit" size="sm" disabled={!canSaveCustomer}>
                  {create.isPending ? "Guardando..." : "Crear y seleccionar"}
                </Button>
              </div>
            </form>
          ) : (
            <>
              <div className="relative flex shrink-0 items-center">
                <Search className="pointer-events-none absolute left-3 h-4 w-4 text-muted-foreground" />
                <Input
                  autoFocus
                  type="search"
                  aria-label="Nombre o teléfono del cliente"
                  maxLength={100}
                  value={search}
                  autoComplete="off"
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setPage(0);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "ArrowDown") {
                      event.preventDefault();
                      listRef.current
                        ?.querySelector<HTMLButtonElement>('[role="option"]')
                        ?.focus();
                    } else if (event.key === "Enter") {
                      event.preventDefault();
                      if (customers.isFetching || customers.isError) return;
                      if (
                        (phoneQuery || nameQuery) &&
                        items.length === 1 &&
                        !customers.data?.hasMore &&
                        page === 0
                      ) {
                        select(items[0]);
                      } else if (phoneQuery && !items.length && canCreate)
                        startCreating();
                    }
                  }}
                  placeholder="Nombre o teléfono"
                  className="border-muted-foreground/55 pl-9"
                />
              </div>
              {customers.isFetching ? (
                <p
                  role="status"
                  className="px-3 py-2 text-sm text-muted-foreground"
                >
                  Buscando clientes...
                </p>
              ) : customers.isError ? (
                <p role="alert" className="px-3 py-2 text-sm text-destructive">
                  No se pudieron cargar los clientes.{" "}
                  <button
                    type="button"
                    className="underline"
                    onClick={() => void customers.refetch()}
                  >
                    Reintentar
                  </button>
                </p>
              ) : (
                <div
                  key={page}
                  ref={listRef}
                  role="listbox"
                  aria-label="Clientes encontrados"
                  onKeyDown={navigateOptions}
                  className="max-h-[min(48dvh,26rem)] min-h-0 divide-y divide-border overflow-y-auto overscroll-contain rounded-md border border-border"
                >
                  {options.map((customer) => (
                    <button
                      key={customer.id}
                      type="button"
                      role="option"
                      aria-selected={customer.id === customerId}
                      onClick={() => select(customer)}
                      className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none"
                    >
                      <Check
                        className={cn(
                          "h-4 w-4 shrink-0",
                          customer.id !== customerId && "opacity-0",
                        )}
                      />
                      <span className="min-w-0 flex-1">
                        <span
                          className={cn(
                            "block truncate",
                            !customer.name && "text-muted-foreground",
                          )}
                        >
                          {customer.name || "Sin nombre"}
                        </span>
                        {customer.phone ? (
                          <span className="block text-xs text-muted-foreground">
                            {customer.phone}
                          </span>
                        ) : null}
                      </span>
                    </button>
                  ))}
                  {!items.length ? (
                    <p className="px-3 py-2 text-sm text-muted-foreground">
                      {query
                        ? "No se encontraron clientes que coincidan con la búsqueda."
                        : "Todavía no hay clientes registrados."}
                    </p>
                  ) : null}
                </div>
              )}
              <DialogFooter className="flex-row flex-wrap items-center justify-between gap-2 sm:justify-between">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={startCreating}
                  disabled={!canCreate}
                >
                  <UserPlus />
                  Nuevo cliente
                </Button>
                {(page > 0 || customers.data?.hasMore) && (
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span role="status">
                      {customers.isFetching
                        ? "Cargando…"
                        : items.length
                          ? `${offset + 1}–${offset + items.length} de ${total}`
                          : "0 resultados"}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label="Página anterior"
                      disabled={page === 0 || customers.isFetching}
                      onClick={() => setPage((current) => current - 1)}
                    >
                      <ChevronLeft />
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label="Página siguiente"
                      disabled={
                        !customers.data?.hasMore || customers.isFetching
                      }
                      onClick={() => setPage((current) => current + 1)}
                    >
                      <ChevronRight />
                    </Button>
                  </div>
                )}
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
