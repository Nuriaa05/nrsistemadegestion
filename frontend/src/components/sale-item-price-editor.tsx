import { useId, useState, type FormEvent } from "react";
import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  formatAmountCentsAsARS,
  parsePesosToAmountCents,
  retailPriceAmountCents,
} from "@/lib/money";

export function SaleItemPriceEditor({
  name,
  priceAmountCents,
  hasManualPrice,
  disabled,
  onApply,
}: {
  name: string;
  priceAmountCents: number;
  hasManualPrice: boolean;
  disabled: boolean;
  onApply: (amountCents: number | undefined) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);

  const apply = (amountCents?: number) => {
    if (disabled) return;
    onApply(amountCents);
    setOpen(false);
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const input = value.trim();
    if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(input)) {
      setError("Ingresá un precio válido. Usá coma para los centavos.");
      return;
    }
    const amountCents = parsePesosToAmountCents(input);
    if (
      amountCents < 1 ||
      retailPriceAmountCents(amountCents) > 2_147_483_647
    ) {
      setError(
        "Ingresá un precio mayor que cero y dentro del límite permitido.",
      );
      return;
    }
    apply(amountCents);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setValue(formatAmountCentsAsARS(priceAmountCents).slice(1));
          setError(null);
        }
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-7"
          aria-label={`Editar precio base de ${name}`}
          disabled={disabled}
        >
          <Pencil className="size-3.5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" aria-label={`Precio base de ${name}`}>
        <form className="space-y-2" onSubmit={submit}>
          <Label htmlFor={id}>Precio base unitario (sin IVA)</Label>
          <Input
            id={id}
            inputMode="decimal"
            value={value}
            aria-invalid={Boolean(error)}
            aria-describedby={`${id}-help`}
            onChange={(event) => {
              setValue(event.target.value);
              setError(null);
            }}
          />
          <p
            id={`${id}-help`}
            role={error ? "alert" : undefined}
            className={
              error
                ? "text-xs text-destructive"
                : "text-xs text-muted-foreground"
            }
          >
            {error ??
              "Se aplica a todas las unidades de este artículo en la venta."}
          </p>
          <div className="flex justify-end gap-2">
            {hasManualPrice && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={disabled}
                onClick={() => apply()}
              >
                Restaurar precio
              </Button>
            )}
            <Button type="submit" size="sm" disabled={disabled}>
              Aplicar
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
