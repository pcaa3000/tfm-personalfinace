import type { WorkspaceId } from "../../shared-kernel/index.js";
import { summarizeBudget } from "../domain/budget-summary.js";
import type { BudgetEntryRepositoryPort } from "./ports/budget-entry-repository.port.js";
import { toBudgetSummaryView, type BudgetSummaryView } from "./budget-summary.view.js";

export interface GetBudgetSummaryCommand {
  readonly workspaceId: WorkspaceId;
}

/**
 * GET /budgets/summary (annual-budget T4, S3 — INV-PRB-02): totals per
 * type per currency with both frequency normalizations, as decimal
 * strings. Currencies never mix — each one gets its own group.
 */
export class GetBudgetSummaryUseCase {
  constructor(private readonly entries: BudgetEntryRepositoryPort) {}

  async execute(command: GetBudgetSummaryCommand): Promise<BudgetSummaryView> {
    const entries = await this.entries.list(command.workspaceId);
    return toBudgetSummaryView(summarizeBudget(entries));
  }
}
