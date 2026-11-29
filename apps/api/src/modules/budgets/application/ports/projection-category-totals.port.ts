import type { WorkspaceId } from "../../../shared-kernel/index.js";
import type { CategoryMonthTotalRow } from "../../../insights/index.js";

/**
 * Narrow read port of the budget projection (projected-budget T3, S4):
 * split-aware expense totals per category×month over the window
 * (INV-TRX-SPLIT-01 — each split attributed to its own category). Same
 * narrow-port policy as {@link ProjectionFlowLinesPort}: owned by
 * budgets, satisfied in the composition root by the existing insights
 * drizzle adapter, row type reused from the insights public barrel.
 */
export interface ProjectionCategoryTotalsPort {
  expenseTotalsPerCategoryMonth(
    workspaceId: WorkspaceId,
    currency: string,
    from: string,
    to: string,
  ): Promise<CategoryMonthTotalRow[]>;
}

export const PROJECTION_CATEGORY_TOTALS = Symbol("PROJECTION_CATEGORY_TOTALS");
