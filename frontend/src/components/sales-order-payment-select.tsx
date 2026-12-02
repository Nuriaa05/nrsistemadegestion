import { useQuery } from "@tanstack/react-query";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { settingsRepository } from "@/lib/repositories/settings-repository";

export function SalesOrderPaymentSelect({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
}) {
  const query = useQuery({
    queryKey: ["settings"],
    queryFn: () => settingsRepository.getSettings(),
  });
  const methods =
    query.data?.paymentMethods.filter((method) => method.enabled) ?? [];
  return (
    <div className="space-y-1.5">
      <Label htmlFor="order-payment">Medio de pago</Label>
      <Select
        value={value}
        onValueChange={onChange}
        disabled={disabled || !methods.length}
      >
        <SelectTrigger id="order-payment">
          <SelectValue placeholder="Seleccioná un medio de pago" />
        </SelectTrigger>
        <SelectContent>
          {methods.map((method) => (
            <SelectItem key={method.id} value={method.id}>
              {method.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {query.isError && (
        <p className="text-sm text-destructive" role="alert">
          No se pudieron cargar los medios de pago.
        </p>
      )}
      {!query.isError && !query.isPending && !methods.length && (
        <p className="text-sm text-muted-foreground">
          No hay medios de pago habilitados.
        </p>
      )}
    </div>
  );
}
