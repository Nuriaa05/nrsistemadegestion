import { useId } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  shippingDetailFields,
  type ShippingDetails,
} from "@/lib/customer-details";

export function ShippingFields({
  value,
  onChange,
  disabled,
}: {
  value: ShippingDetails;
  onChange: (value: ShippingDetails) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <fieldset disabled={disabled} className="grid gap-3 sm:grid-cols-2">
      <legend className="mb-2 text-sm font-medium">
        Datos de envío (opcionales)
      </legend>
      {shippingDetailFields.map(({ key, label, maxLength, autoComplete }) => (
        <div
          key={key}
          className={
            key === "address" ? "space-y-1.5 sm:col-span-2" : "space-y-1.5"
          }
        >
          <Label htmlFor={`${id}-${key}`}>{label}</Label>
          <Input
            id={`${id}-${key}`}
            maxLength={maxLength}
            autoComplete={autoComplete}
            value={value[key] ?? ""}
            onChange={(event) =>
              onChange({ ...value, [key]: event.target.value })
            }
          />
        </div>
      ))}
    </fieldset>
  );
}
