import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  billing,
  fiscalEnvironmentLabel,
  type BillingSettings,
  type FiscalEnvironment,
} from "@/lib/billing";

function SettingsForm({
  profile,
  environment,
  active,
}: {
  profile: NonNullable<BillingSettings["profiles"][FiscalEnvironment]> | null;
  environment: FiscalEnvironment;
  active: boolean;
}) {
  const client = useQueryClient();
  const [enabled, setEnabled] = useState(profile?.enabled ?? false);
  const [confirmProduction, setConfirmProduction] = useState(false);
  const [saveMessage, setSaveMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const connection = useMutation({ mutationFn: billing.testConnection });
  const busy = saving || connection.isPending;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const field = (name: string) => String(fields.get(name) ?? "").trim();
    const certificate = fields.get("certificate");
    const privateKey = fields.get("privateKey");
    setSaveMessage("");
    setSaving(true);
    connection.reset();
    try {
      const result = await billing.save({
        environment,
        enabled,
        confirmProduction,
        issuer: {
          cuit: field("cuit").replaceAll("-", ""),
          name: field("name"),
          address: field("address"),
          grossIncome: field("grossIncome"),
          activityStart: field("activityStart"),
          pointOfSale: Number(field("pointOfSale")),
        },
        certificate:
          certificate instanceof File && certificate.size
            ? await certificate.text()
            : undefined,
        privateKey:
          privateKey instanceof File && privateKey.size
            ? await privateKey.text()
            : undefined,
      });
      for (const name of ["certificate", "privateKey"]) {
        const file = form.elements.namedItem(name);
        if (file instanceof HTMLInputElement) file.value = "";
      }
      client.setQueryData(["billing", "settings"], result);
      await client.invalidateQueries({ queryKey: ["billing", "sale"] });
      setConfirmProduction(false);
      setSaveMessage("Configuración guardada.");
    } catch (error) {
      setSaveMessage(
        error instanceof Error
          ? error.message
          : "No se pudo guardar la configuración.",
      );
    } finally {
      setSaving(false);
    }
  }

  const issuer = profile?.issuer;
  return (
    <form className="space-y-4" onSubmit={submit}>
      <fieldset className="grid gap-4 sm:grid-cols-2" disabled={busy}>
        <label className="grid gap-2 text-sm" htmlFor="fiscal-name">
          Nombre o razón social
          <Input
            id="fiscal-name"
            name="name"
            defaultValue={issuer?.name}
            required
            maxLength={150}
          />
        </label>
        <label className="grid gap-2 text-sm" htmlFor="fiscal-cuit">
          CUIT
          <Input
            id="fiscal-cuit"
            name="cuit"
            defaultValue={issuer?.cuit}
            required
            inputMode="numeric"
            maxLength={13}
          />
        </label>
        <label className="grid gap-2 text-sm" htmlFor="fiscal-address">
          Domicilio fiscal
          <Input
            id="fiscal-address"
            name="address"
            defaultValue={issuer?.address}
            required
            maxLength={230}
          />
        </label>
        <label className="grid gap-2 text-sm" htmlFor="fiscal-gross-income">
          Ingresos Brutos o condición de exento
          <Input
            id="fiscal-gross-income"
            name="grossIncome"
            defaultValue={issuer?.grossIncome}
            required
            maxLength={50}
          />
        </label>
        <label className="grid gap-2 text-sm" htmlFor="fiscal-activity">
          Inicio de actividades
          <Input
            id="fiscal-activity"
            name="activityStart"
            type="date"
            defaultValue={issuer?.activityStart}
            required
          />
        </label>
        <label className="grid gap-2 text-sm" htmlFor="fiscal-point">
          Punto de venta de Web Services
          <Input
            id="fiscal-point"
            name="pointOfSale"
            type="number"
            min={1}
            max={99999}
            defaultValue={issuer?.pointOfSale}
            required
          />
        </label>
        <label
          className="grid min-w-0 gap-2 text-sm"
          htmlFor="fiscal-certificate"
        >
          Certificado de ARCA
          <Input
            id="fiscal-certificate"
            name="certificate"
            type="file"
            accept=".crt,.cer,.pem"
            required={!profile?.hasCredentials}
          />
        </label>
        <label className="grid min-w-0 gap-2 text-sm" htmlFor="fiscal-key">
          Clave privada RSA en formato PEM
          <Input
            id="fiscal-key"
            name="privateKey"
            type="file"
            accept=".key,.pem"
            required={!profile?.hasCredentials}
          />
        </label>
      </fieldset>
      {profile?.hasCredentials && (
        <p className="text-sm text-muted-foreground">
          Hay credenciales guardadas. Seleccioná archivos para reemplazarlas.
        </p>
      )}
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(event) => setEnabled(event.target.checked)}
          disabled={busy}
        />
        Habilitar emisión en {fiscalEnvironmentLabel[environment].toLowerCase()}
      </label>
      {environment === "production" &&
        enabled &&
        (!profile?.enabled || !active) && (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={confirmProduction}
              onChange={(event) => setConfirmProduction(event.target.checked)}
              required
              disabled={busy}
            />
            Confirmo que este ambiente emitirá comprobantes reales.
          </label>
        )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>
          {saving ? "Guardando…" : "Guardar y seleccionar ambiente"}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={busy || !active || !profile}
          onClick={() => connection.mutate()}
        >
          {connection.isPending ? "Conectando…" : "Probar conexión guardada"}
        </Button>
      </div>
      <div className="space-y-1 text-sm" aria-live="polite">
        {saveMessage && <p>{saveMessage}</p>}
        {connection.data && (
          <p>
            Conexión con ARCA verificada para el punto de venta{" "}
            {connection.data.pointOfSale}.
          </p>
        )}
        {connection.error && (
          <p className="text-destructive">{connection.error.message}</p>
        )}
      </div>
    </form>
  );
}

export function FiscalSettings() {
  const settings = useQuery({
    queryKey: ["billing", "settings"],
    queryFn: billing.settings,
  });
  const [selected, setSelected] = useState<FiscalEnvironment>();
  const current = settings.data?.environment;
  const environment = selected ?? current ?? "homologation";
  return (
    <Card className="app-card-body space-y-4">
      <div>
        <h2 className="text-base font-semibold">
          Facturación electrónica ARCA
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Factura C · Responsable Monotributo
        </p>
      </div>
      {settings.isPending && (
        <p className="text-sm text-muted-foreground">Cargando configuración…</p>
      )}
      {settings.error && (
        <p className="text-sm text-destructive" role="alert">
          {settings.error.message}
        </p>
      )}
      {settings.data && (
        <>
          <div className="grid max-w-xs gap-2">
            <Label htmlFor="fiscal-environment">Ambiente</Label>
            <select
              id="fiscal-environment"
              className="h-9 rounded-md border bg-background px-2 text-sm"
              value={environment}
              onChange={(event) =>
                setSelected(event.target.value as FiscalEnvironment)
              }
            >
              <option value="homologation">Homologación (pruebas)</option>
              <option value="production">Producción</option>
            </select>
            <p className="text-sm text-muted-foreground">
              {fiscalEnvironmentLabel[settings.data.environment]} activo ·{" "}
              {settings.data.enabled
                ? "Emisión habilitada"
                : "Emisión desactivada"}
            </p>
          </div>
          <SettingsForm
            key={environment}
            profile={settings.data.profiles[environment]}
            environment={environment}
            active={environment === current}
          />
        </>
      )}
    </Card>
  );
}
