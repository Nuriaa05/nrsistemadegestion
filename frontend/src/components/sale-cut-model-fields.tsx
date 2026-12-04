import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { SaleCutModel } from "@/lib/contracts";
import { normalizeCartQty } from "@/lib/sale-cart";
import { Plus, X } from "lucide-react";

export function SaleCutModelFields({
  models,
  quantity,
  onChange,
}: {
  models: SaleCutModel[];
  quantity: number;
  onChange: (models: SaleCutModel[]) => void;
}) {
  const assigned = models.reduce((total, cut) => total + cut.qty, 0);
  const edit = (index: number, change: Partial<SaleCutModel>) =>
    onChange(
      models.map((cut, i) => (i === index ? { ...cut, ...change } : cut)),
    );

  return (
    <fieldset className="mt-2 max-w-sm space-y-1.5">
      <legend className="text-xs text-muted-foreground">
        Modelo de celular para el corte
      </legend>
      {models.map((cut, index) => (
        <div key={index} className="flex items-center gap-1.5">
          <Input
            value={cut.model}
            maxLength={100}
            aria-label={`Modelo de corte ${index + 1}`}
            placeholder="Ej. iPhone 13"
            className="h-8 min-w-0"
            onChange={(event) => edit(index, { model: event.target.value })}
          />
          {models.length > 1 && (
            <>
              <Input
                value={cut.qty}
                type="number"
                min={1}
                max={quantity}
                aria-label={`Cantidad del modelo ${index + 1}`}
                className="h-8 w-16"
                onChange={(event) =>
                  edit(index, { qty: normalizeCartQty(event.target.value) })
                }
              />
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="size-8 shrink-0"
                aria-label={`Quitar modelo ${index + 1}`}
                onClick={() => onChange(models.filter((_, i) => i !== index))}
              >
                <X className="size-4" />
              </Button>
            </>
          )}
        </div>
      ))}
      {quantity > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 px-1 text-xs"
            disabled={models.length >= Math.min(quantity, 100)}
            onClick={() => {
              const next =
                models.length === 1
                  ? [{ ...models[0], qty: quantity - 1 }]
                  : models;
              onChange([
                ...next,
                { model: "", qty: Math.max(1, quantity - assigned) },
              ]);
            }}
          >
            <Plus className="size-3.5" />
            Agregar otro modelo
          </Button>
          {models.length > 1 && (
            <span className="text-xs text-muted-foreground">
              {assigned} de {quantity} láminas asignadas
            </span>
          )}
        </div>
      )}
    </fieldset>
  );
}
