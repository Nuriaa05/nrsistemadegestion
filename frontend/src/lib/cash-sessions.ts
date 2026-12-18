import { apiClient } from "@/lib/api-client";
import { parsePesosToAmountCents } from "@/lib/money";

export const cashSessionsKey = ["cash-sessions"] as const;
export const administrativeCashKey = ["administrative-cash"] as const;

export function parseCashAmount(value: string): number | null {
  const input = value.trim().replace(/[\s$]/g, "");
  const decimalPoint = /^\d+\.\d{1,2}$/.test(input);
  if (
    !decimalPoint &&
    !/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(input)
  )
    return null;
  const cents = parsePesosToAmountCents(
    decimalPoint ? input.replace(".", ",") : input,
  );
  return Number.isSafeInteger(cents) ? cents : null;
}

type CashSessionPaymentTotal = {
  amountCents: number;
  unbilledAmountCents: number;
};

export type CashSession = {
  id: string;
  openedAt: string;
  closedAt: string | null;
  openingAmountCents: number;
  cashSalesAmountCents: number;
  cashOrderNetAmountCents: number;
  totalCollectedAmountCents: number;
  paymentTotals: {
    transfer: CashSessionPaymentTotal;
    debit: CashSessionPaymentTotal;
    credit: CashSessionPaymentTotal;
  };
  expectedAmountCents: number;
  countedAmountCents: number | null;
  differenceAmountCents: number | null;
  transferredAmountCents: number | null;
  retainedAmountCents: number | null;
  changeShortfallCents: number | null;
};

export type AdministrativeExpense = {
  amountCents: number;
  description: string;
  operationId: string;
};

type AdministrativeMovement = {
  id: string;
  kind: "Transfer" | "Expense";
  description: string;
  amountCents: number;
  createdAt: string;
  dailySessionId: string | null;
};

type AdministrativeCashPage = {
  balanceAmountCents: number;
  incomeAmountCents: number;
  expenseAmountCents: number;
  history: AdministrativeMovement[];
  hasMore: boolean;
};

export const administrativeCash = {
  list: (page: number) =>
    apiClient.get<AdministrativeCashPage>("/administrative-cash", { page }),
  expense: (expense: AdministrativeExpense) =>
    apiClient.post<AdministrativeMovement>(
      "/administrative-cash/expenses",
      expense,
    ),
};

type CashSessionsPage = {
  active: CashSession | null;
  history: CashSession[];
  hasMore: boolean;
};

export const cashSessions = {
  list: (page: number) =>
    apiClient.get<CashSessionsPage>("/cash-sessions", { page }),
  open: (openingAmountCents: number) =>
    apiClient.post<CashSession>("/cash-sessions/open", { openingAmountCents }),
  close: (id: string, countedAmountCents: number) =>
    apiClient.post<CashSession>(
      `/cash-sessions/${encodeURIComponent(id)}/close`,
      { countedAmountCents },
    ),
};

export type CashMovementKind =
  | "Opening"
  | "CashSale"
  | "OrderDeposit"
  | "OrderBalance"
  | "OrderRefund"
  | "Closing"
  | "Transfer"
  | "Expense";
export type CashMovementBox = "Daily" | "Administrative";

export type CashMovement = {
  id: string;
  occurredAt: string;
  kind: CashMovementKind;
  description: string;
  amountCents: number;
  saleStatus: "Voided" | "VoidedAfterClose" | null;
};

export const cashMovements = {
  list: (query: {
    page: number;
    kind?: CashMovementKind;
    box?: CashMovementBox;
    date?: string;
  }) =>
    apiClient.get<{ history: CashMovement[]; hasMore: boolean }>(
      "/cash-movements",
      query,
    ),
};
