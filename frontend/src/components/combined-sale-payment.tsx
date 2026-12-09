import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { SalePaymentPart } from "@/lib/collections";
import {
  emptyCombinedMethod,
  getCombinedCardOptions,
  type CombinedMethodDraft,
  type CombinedPaymentDraft,
} from "@/lib/combined-sale-payment";
import type { PaymentCardSetting, PaymentMethodSetting } from "@/lib/contracts";
import { formatAmountCentsAsARS } from "@/lib/money";
import { formatCardPayment, isCardPaymentMethod } from "@/lib/payment-methods";

export function CombinedSalePaymentFields({
  value,
  methods,
  cards,
  netAmountCents,
  firstAmountCents,
  disabled,
  onChange,
}: {
  value: CombinedPaymentDraft;
  methods: PaymentMethodSetting[];
  cards: PaymentCardSetting[];
  netAmountCents?: number;
  firstAmountCents?: number;
  disabled: boolean;
  onChange: (value: CombinedPaymentDraft) => void;
}) {
  const update = (index: number, entry: CombinedMethodDraft) => {
    const next: CombinedPaymentDraft["methods"] = [...value.methods];
    next[index] = entry;
    onChange({ ...value, methods: next });
  };

  return (
    <fieldset disabled={disabled} className="space-y-3">
      <legend className="mb-2 text-sm font-medium">
        Reparto antes de recargos
      </legend>
      <div className="flex justify-between gap-2 rounded-md bg-muted/50 p-3 text-sm">
        <span>Importe a repartir</span>
        <span className="font-semibold tabular-nums">
          {netAmountCents === undefined
            ? "—"
            : formatAmountCentsAsARS(netAmountCents)}
        </span>
      </div>
      {value.methods.map((entry, index) => {
        const title = index === 0 ? "Primer medio" : "Segundo medio";
        const method = methods.find(({ id }) => id === entry.methodId);
        const otherMethodId = value.methods[1 - index].methodId;
        const id = `combined-method-${index}`;
        return (
          <section
            className="space-y-3 rounded-md border border-border p-3"
            key={id}
          >
            <div className="grid items-start gap-3 sm:grid-cols-2">
              <div className="min-w-0 space-y-2">
                <Label htmlFor={id}>{title}</Label>
                <Select
                  value={entry.methodId}
                  disabled={disabled}
                  onValueChange={(id) => update(index, emptyCombinedMethod(id))}
                >
                  <SelectTrigger id={id} className="w-full">
                    <SelectValue placeholder="Elegir medio" />
                  </SelectTrigger>
                  <SelectContent>
                    {methods.map((option) => (
                      <SelectItem
                        key={option.id}
                        value={option.id}
                        disabled={option.id === otherMethodId}
                      >
                        {option.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {index === 0 ? (
                <div className="space-y-2">
                  <Label htmlFor="combined-first-amount">
                    Importe del primer medio
                  </Label>
                  <Input
                    id="combined-first-amount"
                    inputMode="decimal"
                    placeholder="Ej. 10000"
                    value={value.firstAmount}
                    onChange={(event) =>
                      onChange({ ...value, firstAmount: event.target.value })
                    }
                  />
                </div>
              ) : (
                <div className="space-y-2 text-sm">
                  <p className="font-medium">Importe restante</p>
                  <output className="flex h-9 items-center tabular-nums">
                    {netAmountCents !== undefined &&
                    firstAmountCents !== undefined
                      ? formatAmountCentsAsARS(
                          netAmountCents - firstAmountCents,
                        )
                      : "—"}
                  </output>
                </div>
              )}
            </div>
            {method?.cashHandling && (
              <div className="space-y-2">
                <Label htmlFor={`${id}-cash`}>
                  Dinero recibido en {method.name}
                </Label>
                <Input
                  id={`${id}-cash`}
                  inputMode="decimal"
                  placeholder="Importe exacto si queda vacío"
                  value={entry.cashReceived}
                  onChange={(event) =>
                    update(index, {
                      ...entry,
                      cashReceived: event.target.value,
                    })
                  }
                />
              </div>
            )}
            {method && isCardPaymentMethod(method) && (
              <CombinedCardFields
                id={id}
                method={method}
                cards={cards}
                entry={entry}
                disabled={disabled}
                onChange={(next) => update(index, next)}
              />
            )}
          </section>
        );
      })}
    </fieldset>
  );
}

function CombinedCardFields({
  id,
  method,
  cards,
  entry,
  disabled,
  onChange,
}: {
  id: string;
  method: PaymentMethodSetting;
  cards: PaymentCardSetting[];
  entry: CombinedMethodDraft;
  disabled: boolean;
  onChange: (next: CombinedMethodDraft) => void;
}) {
  const { configured, options } = getCombinedCardOptions(method, cards);
  const plans = options.find((card) => card.id === entry.cardId)?.plans ?? [];
  if (configured && options.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        No hay planes habilitados para este medio.
      </p>
    );
  }
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="min-w-0 space-y-2">
        <Label htmlFor={`${id}-card`}>Tarjeta</Label>
        {configured ? (
          <Select
            value={entry.cardId}
            disabled={disabled}
            onValueChange={(cardId) =>
              onChange({ ...entry, cardId, planId: "" })
            }
          >
            <SelectTrigger id={`${id}-card`} className="w-full">
              <SelectValue placeholder="Elegir tarjeta" />
            </SelectTrigger>
            <SelectContent>
              {options.map((card) => (
                <SelectItem key={card.id} value={card.id}>
                  {card.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <Input
            id={`${id}-card`}
            maxLength={100}
            placeholder="Ej. Tuya o Visa"
            value={entry.cardName}
            onChange={(event) =>
              onChange({ ...entry, cardName: event.target.value })
            }
          />
        )}
      </div>
      {configured && (
        <div className="space-y-2">
          <Label htmlFor={`${id}-plan`}>Plan de cuotas</Label>
          <Select
            value={entry.planId}
            disabled={disabled || !plans.length}
            onValueChange={(planId) => onChange({ ...entry, planId })}
          >
            <SelectTrigger id={`${id}-plan`} className="w-full">
              <SelectValue placeholder="Elegir plan" />
            </SelectTrigger>
            <SelectContent>
              {plans.map((plan) => (
                <SelectItem key={plan.id} value={plan.id}>
                  {plan.installmentCount}{" "}
                  {plan.installmentCount === 1 ? "cuota" : "cuotas"}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {!configured && method.supportsInstallments && (
        <div className="space-y-2">
          <Label htmlFor={`${id}-installments`}>Cantidad de cuotas</Label>
          <Input
            id={`${id}-installments`}
            type="number"
            inputMode="numeric"
            min={1}
            max={120}
            step={1}
            value={entry.installments}
            onChange={(event) =>
              onChange({ ...entry, installments: event.target.value })
            }
          />
        </div>
      )}
    </div>
  );
}

export function CombinedSalePaymentSummary({
  payments,
  showCommission = false,
}: {
  payments: SalePaymentPart[];
  showCommission?: boolean;
}) {
  return (
    <ul className="space-y-2 text-sm" aria-label="Detalle del pago combinado">
      {payments.map((part) => (
        <li key={part.paymentMethodId} className="border-t border-border pt-2">
          <div className="flex justify-between gap-2 font-medium">
            <span>{part.paymentMethodName}</span>
            <span className="tabular-nums">
              {formatAmountCentsAsARS(part.amountCents)}
            </span>
          </div>
          {part.cardPayment && (
            <p className="text-xs text-muted-foreground">
              {formatCardPayment(part.cardPayment)}
            </p>
          )}
          {showCommission && part.surchargeAmountCents > 0 && (
            <p className="text-xs text-muted-foreground">
              Recargo {formatAmountCentsAsARS(part.surchargeAmountCents)}
            </p>
          )}
          {showCommission && part.commissionAmountCents > 0 && (
            <p className="text-xs text-muted-foreground">
              Comisión {formatAmountCentsAsARS(part.commissionAmountCents)} ·
              Neto{" "}
              {formatAmountCentsAsARS(
                part.amountCents - part.commissionAmountCents,
              )}
            </p>
          )}
          {part.changeAmountCents !== null && part.changeAmountCents > 0 && (
            <p className="text-xs text-muted-foreground">
              Vuelto {formatAmountCentsAsARS(part.changeAmountCents)}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}
