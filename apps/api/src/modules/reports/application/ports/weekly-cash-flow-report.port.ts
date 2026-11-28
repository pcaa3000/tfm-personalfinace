import type { WorkspaceId } from "../../../shared-kernel/index.js";

/**
 * Raw per-day income/expense totals for the weekly cash-flow report
 * (financial-diagnosis T12, S18): confirmed, non-voided `income` and
 * `expense` rows in `currency` whose `businessDate` lies inside the
 * inclusive [from, to] window, grouped by day. Transfers never
 * participate; days without movements are simply absent — the view
 * layer zero-fills the Monday–Sunday buckets.
 */
export interface WeeklyCashFlowDayTotals {
  /** YYYY-MM-DD business date. */
  readonly businessDate: string;
  readonly incomeMinor: bigint;
  readonly expenseMinor: bigint;
}

/** Read port for the weekly cash-flow report. */
export interface WeeklyCashFlowReportQueryPort {
  dailyTotals(
    workspaceId: WorkspaceId,
    currency: string,
    from: string,
    to: string,
  ): Promise<WeeklyCashFlowDayTotals[]>;
}

export const WEEKLY_CASH_FLOW_REPORT_QUERY = Symbol(
  "WEEKLY_CASH_FLOW_REPORT_QUERY",
);
