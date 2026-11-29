import { Money } from "../../shared-kernel/index.js";
import type { ReportPeriod } from "../domain/report-period.js";
import type {
  AccountClosingBalance,
  CashFlowAccountTotals,
} from "./ports/cash-flow-report.port.js";

/**
 * Per-account cash flow for `GET /api/v1/reports/cash-flow`
 * (reports-monthly T3, S1). `accountId === null` is the explicit
 * "unassigned" group for transactions without an account.
 */
export interface CashFlowAccountView {
  readonly accountId: string | null;
  readonly name: string | null;
  readonly kind: string | null;
  readonly income: string; // decimal string, never a float (INV-DIN-03)
  readonly expense: string;
  readonly transfersIn: string;
  readonly transfersOut: string;
  readonly netFlow: string;
  /**
   * S16: initial balance plus every confirmed movement through the
   * period end, as a decimal string. Null only for the unassigned
   * group, which is not an account and has no balance.
   */
  readonly closingBalance: string | null;
}

export interface CashFlowReportView {
  readonly period: ReportPeriod;
  readonly accounts: CashFlowAccountView[];
}

function toDecimal(minorUnits: bigint, currency: string): string {
  const money = Money.fromMinorUnits(minorUnits, currency);
  if (!money.ok) {
    throw money.error;
  }
  return money.value.toDecimalString();
}

/**
 * Maps raw minor-unit totals to the public view. netFlow =
 * income − expense + transfersIn − transfersOut. Named accounts sort
 * alphabetically; the unassigned group always comes last.
 */
export function toCashFlowReportView(
  period: ReportPeriod,
  rows: readonly CashFlowAccountTotals[],
  closingBalances: readonly AccountClosingBalance[] = [],
): CashFlowReportView {
  const sorted = [...rows].sort((a, b) => {
    if (a.accountId === null) return 1;
    if (b.accountId === null) return -1;
    const byName = (a.accountName ?? "").localeCompare(b.accountName ?? "");
    return byName !== 0 ? byName : a.accountId.localeCompare(b.accountId);
  });
  const balanceByAccount = new Map(
    closingBalances.map((entry) => [entry.accountId, entry.closingBalanceMinor]),
  );
  return {
    period,
    accounts: sorted.map((row) => {
      const netFlowMinor =
        row.incomeMinor -
        row.expenseMinor +
        row.transfersInMinor -
        row.transfersOutMinor;
      const closingMinor =
        row.accountId === null ? undefined : balanceByAccount.get(row.accountId);
      return {
        accountId: row.accountId,
        name: row.accountName,
        kind: row.accountKind,
        income: toDecimal(row.incomeMinor, period.currency),
        expense: toDecimal(row.expenseMinor, period.currency),
        transfersIn: toDecimal(row.transfersInMinor, period.currency),
        transfersOut: toDecimal(row.transfersOutMinor, period.currency),
        netFlow: toDecimal(netFlowMinor, period.currency),
        closingBalance:
          closingMinor === undefined
            ? null
            : toDecimal(closingMinor, period.currency),
      };
    }),
  };
}
