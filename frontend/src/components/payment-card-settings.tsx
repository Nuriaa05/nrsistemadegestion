import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type {
  PaymentCardPlanSetting,
  PaymentCardSetting,
} from "@/lib/contracts";
import {
  basisPointsToPercentInput,
  percentInputToBasisPoints,
} from "@/lib/payment-pricing";
import { settingsRepository } from "@/lib/repositories/settings-repository";

type CardEditor = Pick<PaymentCardSetting, "name" | "enabled"> & {
  kind: "card";
  id?: string;
};
type PlanEditor = {
  kind: "plan";
  cardId: string;
  cardName: string;
  id?: string;
  installmentCount: string;
  surcharge: string;
  commission: string;
  enabled: boolean;
};

function editPlan(
  card: PaymentCardSetting,
  plan?: PaymentCardPlanSetting,
): PlanEditor {
  return {
    kind: "plan",
    cardId: card.id,
    cardName: card.name,
    id: plan?.id,
    installmentCount: plan ? String(plan.installmentCount) : "",
    surcharge: basisPointsToPercentInput(plan?.surchargeBasisPoints ?? 0),
    commission: basisPointsToPercentInput(plan?.commissionBasisPoints ?? 0),
    enabled: plan?.enabled ?? true,
  };
}

export function PaymentCardSettings({
  cards,
}: {
  cards: PaymentCardSetting[];
}) {
  const queryClient = useQueryClient();
  const [editor, setEditor] = useState<CardEditor | PlanEditor | null>(null);
  const [error, setError] = useState<string | null>(null);
  const saveMutation = useMutation({
    mutationFn: async (form: CardEditor | PlanEditor) => {
      if (form.kind === "card") {
        const name = form.name.trim();
        if (!name) throw new Error("Ingresá el nombre de la tarjeta.");
        await settingsRepository.savePaymentCard(
          { name, enabled: form.enabled },
          form.id,
        );
        return;
      }
      const installmentCount = Number(form.installmentCount);
      if (
        !Number.isInteger(installmentCount) ||
        installmentCount < 1 ||
        installmentCount > 120
      ) {
        throw new Error("Ingresá una cantidad de cuotas entre 1 y 120.");
      }
      await settingsRepository.savePaymentCardPlan(
        form.cardId,
        {
          installmentCount,
          surchargeBasisPoints: percentInputToBasisPoints(form.surcharge),
          commissionBasisPoints: percentInputToBasisPoints(form.commission),
          enabled: form.enabled,
        },
        form.id,
      );
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["settings"] }),
  });

  const open = (form: CardEditor | PlanEditor) => {
    setError(null);
    setEditor(form);
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!editor || saveMutation.isPending) return;
    setError(null);
    try {
      await saveMutation.mutateAsync(editor);
      setEditor(null);
      toast.success(
        editor.kind === "card" ? "Tarjeta guardada." : "Plan guardado.",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar.");
    }
  };

  return (
    <div className="space-y-4">
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => open({ kind: "card", name: "", enabled: true })}
      >
        <Plus /> Nueva tarjeta
      </Button>

      {cards.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Todavía no hay tarjetas configuradas.
        </p>
      )}
      <ul className="space-y-3">
        {cards.map((card) => (
          <li key={card.id} className="rounded-md border border-border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-x-2">
                <h3 className="text-sm font-semibold wrap-anywhere">
                  {card.name}
                </h3>
                {!card.enabled && (
                  <span className="text-xs text-muted-foreground">
                    Deshabilitada
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => open(editPlan(card))}
                >
                  <Plus /> Agregar plan
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={`Editar tarjeta ${card.name}`}
                  onClick={() =>
                    open({
                      kind: "card",
                      id: card.id,
                      name: card.name,
                      enabled: card.enabled,
                    })
                  }
                >
                  <Pencil />
                </Button>
              </div>
            </div>
            {card.plans.length ? (
              <ul className="mt-2 divide-y divide-border border-t border-border">
                {card.plans.map((plan) => (
                  <li
                    className="flex flex-wrap items-center justify-between gap-2 py-2 last:pb-0"
                    key={plan.id}
                  >
                    <div className="space-y-1 text-sm">
                      <p>
                        {plan.installmentCount}{" "}
                        {plan.installmentCount === 1 ? "cuota" : "cuotas"}
                        {!plan.enabled && (
                          <span className="ml-2 text-xs text-muted-foreground">
                            Deshabilitado
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Recargo{" "}
                        {basisPointsToPercentInput(plan.surchargeBasisPoints)}%
                        · Comisión{" "}
                        {basisPointsToPercentInput(plan.commissionBasisPoints)}%
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label={`Editar plan de ${plan.installmentCount} cuotas de ${card.name}`}
                      onClick={() => open(editPlan(card, plan))}
                    >
                      <Pencil />
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-xs text-muted-foreground">
                Sin planes configurados.
              </p>
            )}
          </li>
        ))}
      </ul>

      <Dialog
        open={editor !== null}
        onOpenChange={(open) => {
          if (!open && !saveMutation.isPending) setEditor(null);
        }}
      >
        {editor && (
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {editor.kind === "card"
                  ? editor.id
                    ? "Editar tarjeta"
                    : "Nueva tarjeta"
                  : editor.id
                    ? "Editar plan"
                    : "Nuevo plan"}
              </DialogTitle>
              <DialogDescription>
                {editor.kind === "card"
                  ? "Ingresá el nombre que vas a elegir al cobrar."
                  : editor.cardName}
              </DialogDescription>
            </DialogHeader>
            <form
              className="space-y-4"
              onSubmit={(event) => void submit(event)}
            >
              <fieldset className="space-y-4" disabled={saveMutation.isPending}>
                {editor.kind === "card" ? (
                  <div className="space-y-2">
                    <Label htmlFor="payment-card-title">
                      Nombre de la tarjeta
                    </Label>
                    <Input
                      id="payment-card-title"
                      maxLength={100}
                      required
                      value={editor.name}
                      onChange={(event) =>
                        setEditor({ ...editor, name: event.target.value })
                      }
                    />
                  </div>
                ) : (
                  <>
                    <div className="space-y-2">
                      <Label htmlFor="payment-plan-installments">
                        Cantidad de cuotas
                      </Label>
                      <Input
                        id="payment-plan-installments"
                        type="number"
                        min={1}
                        max={120}
                        step={1}
                        required
                        value={editor.installmentCount}
                        onChange={(event) =>
                          setEditor({
                            ...editor,
                            installmentCount: event.target.value,
                          })
                        }
                      />
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-2">
                        <Label htmlFor="payment-plan-surcharge">
                          Recargo al cliente (%)
                        </Label>
                        <Input
                          id="payment-plan-surcharge"
                          inputMode="decimal"
                          required
                          value={editor.surcharge}
                          onChange={(event) =>
                            setEditor({
                              ...editor,
                              surcharge: event.target.value,
                            })
                          }
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="payment-plan-commission">
                          Comisión del comercio (%)
                        </Label>
                        <Input
                          id="payment-plan-commission"
                          inputMode="decimal"
                          required
                          value={editor.commission}
                          onChange={(event) =>
                            setEditor({
                              ...editor,
                              commission: event.target.value,
                            })
                          }
                        />
                      </div>
                    </div>
                  </>
                )}
                <label className="flex items-center gap-2 text-sm">
                  <Switch
                    checked={editor.enabled}
                    onCheckedChange={(enabled) =>
                      setEditor({ ...editor, enabled })
                    }
                  />
                  Habilitado para cobrar
                </label>
              </fieldset>
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
              <DialogFooter>
                <DialogClose asChild>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={saveMutation.isPending}
                  >
                    Cancelar
                  </Button>
                </DialogClose>
                <Button type="submit" disabled={saveMutation.isPending}>
                  Guardar
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
