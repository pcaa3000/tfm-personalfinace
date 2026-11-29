import type { WorkspaceId } from "../../../shared-kernel/index.js";

/**
 * Raw minor-unit totals feeding the monthly balance-change report
 * (financial-diagnosis T17, S24): the authoritative ledger position of
 * one currency split at the start of the inclusive [from, to] window.
 *
 * - `initialBalanceMinor`: sum of the initial balances of the active
 *   (non-archived) accounts in the currency — the same account universe
 *   as the workspace balance aggregate.
 * - `netBeforeMinor`: confirmed income − expense with `businessDate`
 *   strictly before `from`.
 * - `netWithinMinor`: confirmed income − expense with `businessDate`
 *   inside [from, to], both bounds inclusive.
 *
 * Transfers never participate: INV-TFR-03 forces source, destination
 * and amount to share one currency inside the workspace, so their net
 * effect on the workspace-level currency total is exactly zero
 * (INV-TFR-04) — excluding them is the authoritative balance semantics
 * of `DrizzleBalanceAdapter`, not an income/expense-only approximation.
 */
export interface MonthlyBalanceChangeTotals {
  readonly initialBalanceMinor: bigint;
  readonly netBeforeMinor: bigint;
  readonly netWithinMinor: bigint;
}

/** Read port for the monthly balance-change report. */
export interface MonthlyBalanceChangeReportQueryPort {
  balanceChangeTotals(
    workspaceId: WorkspaceId,
    currency: string,
    from: string,
    to: string,
  ): Promise<MonthlyBalanceChangeTotals>;
}

export const MONTHLY_BALANCE_CHANGE_REPORT_QUERY = Symbol(
  "MONTHLY_BALANCE_CHANGE_REPORT_QUERY",
);
