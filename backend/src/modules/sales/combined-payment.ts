import { BadRequestException } from "@nestjs/common";
import type { SaleTotals } from "../../domain/totals.service";
import { money } from "../collections/finance-rules";
import type { SaleFinance } from "./sale-finance";

export const COMBINED_PAYMENT_LABEL = "Combinado";

type PaymentPartInput = {
  paymentMethodId: string;
  paymentMethodName: string;
  cashHandling: boolean;
  surchargeBasisPoints: number;
  commissionBasisPoints: number;
  cashReceivedAmountCents?: number;
  cardPayment?: SaleFinance["cardPayment"];
};

export type SalePaymentPart = Omit<PaymentPartInput, "cashHandling" | "cashReceivedAmountCents"> & {
  baseAmountCents: number;
  surchargeAmountCents: number;
  commissionAmountCents: number;
  amountCents: number;
  cashReceivedAmountCents: number | null;
  changeAmountCents: number | null;
};

export function calculateCombinedPayment(
  baseTotals: SaleTotals,
  firstAmountCents: number,
  methods: PaymentPartInput[],
  roundToWholePeso: boolean,
) {
  const net = money(baseTotals.netAmountCents);
  if (!Number.isInteger(firstAmountCents) || firstAmountCents <= 0 || firstAmountCents >= net) {
    throw new BadRequestException("Asigná un importe mayor a cero a cada medio de pago.");
  }
  const amounts = [firstAmountCents, net - firstAmountCents];
  const surcharges = methods.map((method, index) =>
    Math.round((amounts[index] * method.surchargeBasisPoints) / 10_000),
  );
  const surchargeAmountCents = surcharges[0] + surcharges[1];
  const unroundedTotal = net + surchargeAmountCents;
  const totalAmountCents = money(
    roundToWholePeso ? Math.round(unroundedTotal / 100) * 100 : unroundedTotal,
  );
  const roundingIndex = amounts[0] + surcharges[0] >= amounts[1] + surcharges[1] ? 0 : 1;
  let cashReceived = 0;
  let cashChange = 0;
  let cashShortfall = 0;
  let cashUsed = false;

  const payments: SalePaymentPart[] = methods.map(({ cashHandling, ...method }, index) => {
    const amountCents = amounts[index] + surcharges[index] +
      (index === roundingIndex ? totalAmountCents - unroundedTotal : 0);
    if (amountCents <= 0) {
      throw new BadRequestException("Cada cobro debe tener un importe mayor a cero.");
    }
    const received = cashHandling ? money(method.cashReceivedAmountCents ?? amountCents) : null;
    const change = received !== null && received >= amountCents ? received - amountCents : null;
    if (received !== null) {
      cashUsed = true;
      cashReceived += received;
      cashChange += change ?? 0;
      cashShortfall += Math.max(amountCents - received, 0);
    }
    return {
      ...method,
      baseAmountCents: amounts[index],
      surchargeAmountCents: surcharges[index],
      commissionAmountCents: Math.round((amountCents * method.commissionBasisPoints) / 10_000),
      amountCents,
      cashReceivedAmountCents: received,
      changeAmountCents: change,
    };
  });
  return {
    payments,
    totals: {
      ...baseTotals,
      surchargeAmountCents,
      totalAmountCents,
      cashReceivedAmountCents: cashUsed ? money(cashReceived) : null,
      changeAmountCents: cashUsed && !cashShortfall ? money(cashChange) : null,
      cashShortfallAmountCents: cashShortfall,
    },
  };
}
