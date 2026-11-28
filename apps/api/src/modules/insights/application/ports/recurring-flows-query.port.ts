import type { WorkspaceId } from "../../../shared-kernel/index.js";

/**
 * One eligible ledger flow for the recurring/fixed-vs-variable detection
 * (analytics-insights T1, S1): a confirmed, non-voided `income` or
 * `expense` row of the workspace+currency inside the inclusive
 * [from, to] lookback window. Transfers never enter the flow universe.
 * `merchant` is the normalized ledger column; a NULL merchant falls
 * back to grouping by category.
 */
export interface RecurringFlowLine {
  readonly transactionId: string;
  readonly kind: "income" | "expense";
  readonly merchant: string | null;
  readonly categoryId: string | null;
  readonly categoryLabel: string | null;
  /**
   * Stable taxonomy key of the category row (financial-diagnosis T16,
   * S23): keys — never user-editable labels — drive taxonomy rules like
   * the restaurants+delivery income-ratio alert. Null when the line is
   * uncategorized.
   */
  readonly categoryKey: string | null;
  readonly amountMinor: bigint;
  /** Business day as YYYY-MM-DD. */
  readonly businessDate: string;
}

/**
 * Read port for the liquidity-radar detection (T1, S1): every confirmed
 * income/expense line of one workspace+currency inside the lookback
 * window — never mixes workspaces or currencies (INV-HOR-02).
 */
export interface RecurringFlowsQueryPort {
  confirmedFlowLines(
    workspaceId: WorkspaceId,
    currency: string,
    from: string,
    to: string,
  ): Promise<RecurringFlowLine[]>;
}

export const RECURRING_FLOWS_QUERY = Symbol("RECURRING_FLOWS_QUERY");
