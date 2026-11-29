import type { WorkspaceId } from "../../../shared-kernel/index.js";

/**
 * One category×month expense total (analytics-insights T7, S7):
 * confirmed, non-voided `expense` rows of one workspace+currency inside
 * the inclusive [from, to] window, grouped by category and calendar
 * month. `categoryId === null` marks spend without a category.
 * `month` is the business date's calendar month as YYYY-MM.
 */
export interface CategoryMonthTotalRow {
  readonly categoryId: string | null;
  readonly categoryKey: string | null;
  readonly categoryLabel: string | null;
  readonly nature: string | null;
  /** Calendar month as YYYY-MM. */
  readonly month: string;
  readonly totalMinor: bigint;
  /** Distinct transactions contributing to the group. */
  readonly transactionCount: number;
}

/**
 * Read port for the elasticity model (T7, S7): per-category monthly
 * totals over the window.
 *
 * Why a dedicated grouped query instead of reusing the T1
 * `confirmedFlowLines`: elasticity attributes spend by CATEGORY, and
 * split transactions must attribute each split to its own categoryId
 * (INV-TRX-SPLIT-01) — the head `categoryId` the flow-lines port
 * returns is wrong for split transactions. The expenses-by-category
 * report adapter (modules/reports) is the precedent for this
 * split-aware attribution shape.
 */
export interface CategoryMonthlyTotalsQueryPort {
  expenseTotalsPerCategoryMonth(
    workspaceId: WorkspaceId,
    currency: string,
    from: string,
    to: string,
  ): Promise<CategoryMonthTotalRow[]>;
}

export const CATEGORY_MONTHLY_TOTALS_QUERY = Symbol(
  "CATEGORY_MONTHLY_TOTALS_QUERY",
);
