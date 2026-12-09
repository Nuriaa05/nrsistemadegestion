import {
  ArrowLeftRight,
  Banknote,
  Check,
  CreditCard,
  QrCode,
  Split,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { PaymentCardSetting, PaymentMethodSetting } from "@/lib/contracts";
import {
  checkoutPaymentMethodLabel,
  getCheckoutPaymentKind,
  type CheckoutPaymentKind,
} from "@/lib/payment-methods";
import { cn } from "@/lib/utils";

const primaryMethods = [
  { id: "cash", label: "Efectivo", icon: Banknote },
  { id: "transfer", label: "Transferencia", icon: ArrowLeftRight },
  { id: "qr", label: "QR", icon: QrCode },
  { id: "card", label: "Tarjeta", icon: CreditCard },
] as const;

const cardKinds = [
  { id: "debit", label: "Débito" },
  { id: "credit", label: "Crédito 1 pago" },
  { id: "installments", label: "Cuotas" },
] as const;

export function SalePaymentMethodPicker({
  methods,
  value,
  combined,
  disabled,
  onSelect,
  onToggleCombined,
}: {
  methods: PaymentMethodSetting[];
  value: string;
  combined: boolean;
  disabled: boolean;
  onSelect: (id: string) => void;
  onToggleCombined: () => void;
}) {
  const methodsFor = (kind: CheckoutPaymentKind) =>
    methods.filter((method) => getCheckoutPaymentKind(method) === kind);
  const selected = methods.find((method) => method.id === value);
  const kind = selected && getCheckoutPaymentKind(selected);
  const activeCard = cardKinds.some(({ id }) => id === kind);
  const cardMethods = cardKinds.flatMap(({ id }) => methodsFor(id));
  const otherMethods = methodsFor("other");
  const selectedAlternatives = kind && kind !== "other" ? methodsFor(kind) : [];
  const showMethodDetails =
    !combined &&
    (activeCard || selectedAlternatives.length > 1 || otherMethods.length > 0);

  return (
    <fieldset
      className="min-w-0 space-y-2.5"
      disabled={disabled}
      aria-label="Medios de pago"
    >
      <div
        className="grid grid-cols-2 gap-2 sm:grid-cols-4"
        role="group"
        aria-label="Forma de cobro"
      >
        {primaryMethods.map(({ id, label, icon: Icon }) => {
          const options = id === "card" ? cardMethods : methodsFor(id);
          const active =
            !combined && (id === "card" ? activeCard : kind === id);
          const option =
            options.find((method) => method.id === value) ?? options[0];
          return (
            <button
              key={id}
              type="button"
              disabled={!option}
              aria-pressed={active}
              className={cn(
                "relative flex min-h-12 min-w-0 items-center justify-center gap-2 rounded-md border px-2 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-40 sm:flex-col sm:gap-1",
                active
                  ? "border-accent bg-accent/10 text-accent"
                  : "border-border hover:bg-muted",
              )}
              onClick={() => {
                if (option) onSelect(option.id);
              }}
            >
              <Icon className="size-4 shrink-0" aria-hidden="true" />
              <span>{label}</span>
              {active && (
                <Check
                  className="absolute right-1 top-1 size-3"
                  aria-hidden="true"
                />
              )}
            </button>
          );
        })}
      </div>
      {methods.length > 1 && (
        <Button
          type="button"
          variant="outline"
          aria-pressed={combined}
          onClick={onToggleCombined}
          className="w-full border-dashed aria-pressed:border-accent aria-pressed:bg-accent/10 aria-pressed:text-accent"
        >
          {combined ? (
            <Check aria-hidden="true" />
          ) : (
            <Split aria-hidden="true" />
          )}
          Dividir en varios medios
        </Button>
      )}
      {showMethodDetails && (
        <div className="space-y-2.5 border-t border-border pt-3">
          {activeCard && (
            <PaymentSegments
              name="checkout-card-kind"
              label="Tarjeta"
              value={kind ?? ""}
              options={cardKinds.map((option) => ({
                ...option,
                disabled: !methodsFor(option.id).length,
              }))}
              onChange={(id) => {
                const option = cardMethods.find(
                  (method) => getCheckoutPaymentKind(method) === id,
                );
                if (option) onSelect(option.id);
              }}
            />
          )}
          {selectedAlternatives.length > 1 && (
            <PaymentMethodAlternatives
              id="checkout-payment-alternative"
              label="Medio de pago"
              methods={selectedAlternatives}
              value={value}
              disabled={disabled}
              onChange={onSelect}
            />
          )}
          {otherMethods.length > 0 && (
            <PaymentMethodAlternatives
              id="checkout-payment-other"
              label="Otros medios"
              methods={otherMethods}
              value={kind === "other" ? value : ""}
              disabled={disabled}
              onChange={onSelect}
            />
          )}
        </div>
      )}
    </fieldset>
  );
}

function PaymentMethodAlternatives({
  id,
  label,
  methods,
  value,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  methods: PaymentMethodSetting[];
  value: string;
  disabled: boolean;
  onChange: (id: string) => void;
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value} onValueChange={onChange} disabled={disabled}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue placeholder="Elegir medio" />
        </SelectTrigger>
        <SelectContent>
          {methods.map((method) => (
            <SelectItem key={method.id} value={method.id}>
              {checkoutPaymentMethodLabel(method)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export function PaymentSegments({
  name,
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  name: string;
  label: string;
  value: string;
  options: { id: string; label: string; disabled?: boolean }[];
  disabled?: boolean;
  onChange: (id: string) => void;
}) {
  return (
    <fieldset className="min-w-0" disabled={disabled}>
      <legend className="mb-1.5 text-sm font-medium">{label}</legend>
      <div className="flex rounded-md border border-border bg-muted/40 p-0.5">
        {options.map((option) => (
          <label
            key={option.id}
            className="relative flex min-h-8 min-w-0 flex-1 cursor-pointer items-center justify-center rounded-sm px-2 py-1 text-center text-xs font-medium text-muted-foreground has-checked:bg-card has-checked:pr-4 has-checked:text-foreground has-checked:shadow-sm has-disabled:cursor-default has-disabled:opacity-45 has-focus-visible:outline-2 has-focus-visible:outline-ring sm:text-sm"
          >
            <input
              type="radio"
              name={name}
              className="sr-only"
              checked={value === option.id}
              disabled={option.disabled}
              onChange={() => onChange(option.id)}
            />
            <span>{option.label}</span>
            {value === option.id && (
              <Check
                className="absolute right-1 top-1 size-3 text-accent"
                aria-hidden="true"
              />
            )}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function SinglePaymentCardField({
  id,
  value,
  cards,
  disabled,
  onChange,
}: {
  id: string;
  value: string;
  cards: PaymentCardSetting[];
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const names = cards.filter((card) => card.enabled).map((card) => card.name);
  const selectedName = value.trim();
  const configured = names.length > 0;
  if (selectedName && !names.includes(selectedName)) names.push(selectedName);

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>Tarjeta (opcional)</Label>
      {configured ? (
        <Select
          value={selectedName ? `card:${selectedName}` : "none"}
          disabled={disabled}
          onValueChange={(option) =>
            onChange(option === "none" ? "" : option.slice(5))
          }
        >
          <SelectTrigger id={id} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">Sin especificar</SelectItem>
            {names.map((name) => (
              <SelectItem key={name} value={`card:${name}`}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <Input
          id={id}
          value={value}
          maxLength={100}
          placeholder="Ej. Tuya o Visa"
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </div>
  );
}
