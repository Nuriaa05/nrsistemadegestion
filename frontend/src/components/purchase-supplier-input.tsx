import { Search } from "lucide-react";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type SupplierOption = { id: string; name: string };

function normalizeName(value: string) {
  return value
    .trim()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("es-AR");
}

export function PurchaseSupplierInput({
  id,
  value,
  suppliers,
  onChange,
}: {
  id: string;
  value: string;
  suppliers: SupplierOption[];
  onChange: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(-1);
  const selected = suppliers.find((supplier) => supplier.id === value);
  const search = normalizeName(query ?? "");
  const suggestions = suppliers
    .filter((supplier) => normalizeName(supplier.name).includes(search))
    .slice(0, 25);
  const listId = `${id}-sugerencias`;
  const active = open ? suggestions[activeIndex] : undefined;

  const close = () => {
    setOpen(false);
    setQuery(null);
    setActiveIndex(-1);
  };

  const select = (supplierId: string) => {
    onChange(supplierId);
    close();
  };

  return (
    <div className="relative">
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-autocomplete="list"
        aria-activedescendant={active ? `${listId}-${activeIndex}` : undefined}
        autoComplete="off"
        placeholder="Buscar proveedor por nombre"
        className="pl-9"
        value={query ?? selected?.name ?? ""}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={close}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
          setActiveIndex(-1);
          if (value) onChange("");
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setOpen(true);
            if (!suggestions.length) return;
            const last = suggestions.length - 1;
            const next =
              event.key === "ArrowDown"
                ? Math.min(activeIndex + 1, last)
                : activeIndex < 0
                  ? last
                  : Math.max(0, activeIndex - 1);
            setActiveIndex(next);
            document
              .getElementById(`${listId}-${next}`)
              ?.scrollIntoView({ block: "nearest" });
          } else if (open && event.key === "Enter") {
            const match =
              active ?? (suggestions.length === 1 ? suggestions[0] : undefined);
            if (!match) return;
            event.preventDefault();
            select(match.id);
          } else if (open && event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            close();
          }
        }}
      />
      {open && (
        <div className="absolute inset-x-0 top-full z-20 mt-1 max-h-56 overflow-y-auto rounded-md border border-border bg-popover text-popover-foreground shadow-md">
          <ul
            id={listId}
            role="listbox"
            aria-label="Proveedores encontrados"
            className="py-1"
          >
            {suggestions.map((supplier, index) => (
              <li
                key={supplier.id}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={supplier.id === value}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => select(supplier.id)}
                className={cn(
                  "cursor-pointer px-3 py-2 text-sm hover:bg-muted/60",
                  activeIndex === index && "bg-muted",
                )}
              >
                {supplier.name}
              </li>
            ))}
          </ul>
          {suggestions.length === 0 && (
            <p
              role="status"
              className="px-3 pb-2 text-sm text-muted-foreground"
            >
              No se encontraron proveedores.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
