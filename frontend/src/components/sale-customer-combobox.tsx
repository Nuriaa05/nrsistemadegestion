import { useRef, useState, type KeyboardEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronsUpDown, Search, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { collectionsRepository } from "@/lib/repositories/collections-repository";
import { cn } from "@/lib/utils";

export function SaleCustomerCombobox({
  customerId,
  name,
  phone,
  required,
  onSelect,
}: {
  customerId: string;
  name: string;
  phone: string;
  required: boolean;
  onSelect: (id: string, name: string, phone: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newPhoneModel, setNewPhoneModel] = useState("");
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();
  const query = search.trim();
  const phoneQuery = query.replace(/\D/g, "");
  const customers = useQuery({
    queryKey: ["customers", "sale", phoneQuery],
    queryFn: () =>
      collectionsRepository.findCustomers({
        phone: phoneQuery || undefined,
        take: phoneQuery ? 30 : 5,
      }),
    enabled: open && !creating && (!query || Boolean(phoneQuery)),
  });
  const items = !query || phoneQuery ? (customers.data?.items ?? []) : [];
  const options = [
    ...(!query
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
  const exactMatch = items.some(
    (customer) => customer.phone?.replace(/\D/g, "") === phoneQuery,
  );
  const canCreate =
    !customers.isPending &&
    !customers.isFetching &&
    !customers.isError &&
    (!query || (Boolean(phoneQuery) && !exactMatch));
  const create = useMutation({
    mutationFn: () =>
      collectionsRepository.createCustomer({
        name: newName.trim(),
        phone: newPhone.trim(),
        phoneModel: newPhoneModel.trim() || undefined,
      }),
    onSuccess: (customer) => {
      select(customer.id, customer.name, customer.phone ?? "");
      void queryClient.invalidateQueries({ queryKey: ["customers"] });
      void queryClient.invalidateQueries({ queryKey: ["collections"] });
      toast.success("Cliente creado y seleccionado.");
    },
  });
  const canSaveCustomer =
    !create.isPending && Boolean(newName.trim()) && /\d/.test(newPhone);

  function select(id: string, selectedName: string, selectedPhone: string) {
    onSelect(id, selectedName, selectedPhone);
    setOpen(false);
    setSearch("");
    setCreating(false);
  }

  function startCreating() {
    const initialName = query || customerId ? "" : name;
    const initialPhone = phoneQuery ? query : customerId ? "" : phone;
    setNewName(initialName.slice(0, 100));
    setNewPhone(initialPhone.slice(0, 40));
    setNewPhoneModel("");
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
      <Label htmlFor="sale-customer">Buscar cliente por teléfono</Label>
      <Popover
        open={open}
        onOpenChange={(nextOpen) => {
          if (create.isPending) return;
          const trigger = triggerRef.current;
          if (nextOpen && trigger) {
            const viewport = window.visualViewport;
            const viewportBottom = viewport
              ? viewport.offsetTop + viewport.height
              : window.innerHeight;
            if (viewportBottom - trigger.getBoundingClientRect().bottom < 160)
              trigger.scrollIntoView({ block: "center" });
          }
          setOpen(nextOpen);
          if (!nextOpen) {
            setSearch("");
            setCreating(false);
          }
        }}
      >
        <PopoverTrigger asChild>
          <button
            ref={triggerRef}
            id="sale-customer"
            type="button"
            role="combobox"
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-required={required}
            className="flex h-9 w-full min-w-0 items-center justify-between rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            <span
              className={cn("truncate", !customerId && "text-muted-foreground")}
            >
              {customerId
                ? `${name}${phone ? ` · ${phone}` : ""}`
                : required
                  ? "Seleccioná o buscá un cliente"
                  : "Consumidor final"}
            </span>
            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
          </button>
        </PopoverTrigger>
        <PopoverContent
          aria-label="Clientes de la venta"
          className="flex max-h-[calc(var(--radix-popover-content-available-height)/var(--interface-scale))] w-[calc(var(--radix-popover-trigger-width)/var(--interface-scale))] max-w-[calc(100vw-2rem)] flex-col overflow-y-auto p-0"
          side="bottom"
          align="start"
          sideOffset={4}
          avoidCollisions={false}
          collisionPadding={8}
        >
          {creating ? (
            <form
              className="space-y-3 p-3"
              onSubmit={(event) => {
                event.preventDefault();
                if (canSaveCustomer) create.mutate();
              }}
            >
              <p className="text-sm font-medium">Nuevo cliente</p>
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
              <div className="flex shrink-0 items-center border-b border-border px-2">
                <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
                <Input
                  autoFocus
                  type="tel"
                  aria-label="Número de teléfono del cliente"
                  maxLength={40}
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value.replace(/[^\d+()\s./-]/g, ""));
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
                      if (phoneQuery && items.length === 1) {
                        const customer = items[0];
                        select(
                          customer.id,
                          customer.name,
                          customer.phone ?? "",
                        );
                      } else if (phoneQuery && !items.length && canCreate)
                        startCreating();
                    }
                  }}
                  placeholder="Número de teléfono"
                  className="h-9 border-0 shadow-none focus-visible:ring-0"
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
                  ref={listRef}
                  role="listbox"
                  aria-label="Clientes encontrados"
                  onKeyDown={navigateOptions}
                  className="min-h-0 max-h-52 overflow-y-auto overscroll-contain py-1"
                >
                  {options.map((customer) => (
                    <button
                      key={customer.id}
                      type="button"
                      role="option"
                      aria-selected={customer.id === customerId}
                      onClick={() =>
                        select(
                          customer.id,
                          customer.id ? customer.name : "",
                          customer.phone ?? "",
                        )
                      }
                      className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none"
                    >
                      <Check
                        className={cn(
                          "h-4 w-4 shrink-0",
                          customer.id !== customerId && "opacity-0",
                        )}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{customer.name}</span>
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
                        ? phoneQuery
                          ? "No se encontró ningún cliente con ese teléfono."
                          : "Ingresá un número de teléfono."
                        : "Todavía no hay clientes registrados."}
                    </p>
                  ) : null}
                  {customers.data?.hasMore ? (
                    <p className="px-3 py-2 text-xs text-muted-foreground">
                      Escribí el teléfono para filtrar los resultados.
                    </p>
                  ) : null}
                </div>
              )}
              {canCreate ? (
                <button
                  type="button"
                  onClick={startCreating}
                  className="flex w-full shrink-0 items-center gap-2 border-t border-border px-3 py-2 text-left text-sm text-primary hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none"
                >
                  <UserPlus className="h-4 w-4 shrink-0" />
                  <span className="truncate">
                    {query ? `Crear cliente «${query}»` : "Nuevo cliente"}
                  </span>
                </button>
              ) : null}
            </>
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}
