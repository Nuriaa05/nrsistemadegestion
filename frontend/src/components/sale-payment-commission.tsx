import { formatAmountCentsAsARS, pesosToAmountCents } from "@/lib/money";
import { basisPointsToPercentInput } from "@/lib/payment-pricing";

export function SalePaymentCommission({
  total,
  paymentCommissionBasisPoints = 0,
  paymentCommissionAmountCents = 0,
  inline = false,
}: {
  total: number;
  paymentCommissionBasisPoints?: number;
  paymentCommissionAmountCents?: number;
  inline?: boolean;
}) {
  if (paymentCommissionBasisPoints === 0) return null;
  const rate = basisPointsToPercentInput(paymentCommissionBasisPoints);
  const commission = formatAmountCentsAsARS(-paymentCommissionAmountCents);
  const net = formatAmountCentsAsARS(
    pesosToAmountCents(total) - paymentCommissionAmountCents,
  );
  if (inline) {
    return (
      <p className="text-xs text-muted-foreground">
        Comisión {rate}% ({commission}) · Neto {net}
      </p>
    );
  }

  return (
    <dl
      aria-label="Detalle interno del cobro"
      className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground"
    >
      <dt>Comisión del comercio ({rate}%)</dt>
      <dd className="text-right tabular-nums">{commission}</dd>
      <dt className="font-medium text-foreground">Neto estimado a recibir</dt>
      <dd className="text-right font-medium tabular-nums text-foreground">
        {net}
      </dd>
    </dl>
  );
}
