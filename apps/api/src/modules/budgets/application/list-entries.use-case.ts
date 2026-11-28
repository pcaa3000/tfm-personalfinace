import type { WorkspaceId } from "../../shared-kernel/index.js";
import type { BudgetEntryRepositoryPort } from "./ports/budget-entry-repository.port.js";
import { toBudgetEntryView, type BudgetEntryView } from "./budget-entry.view.js";

export interface ListBudgetEntriesCommand {
  readonly workspaceId: WorkspaceId;
}

/**
 * GET /budgets/entries (annual-budget T4, S1): every entry of the
 * caller workspace in creation order. Workspace scoping lives in the
 * repository port — entries of other workspaces are invisible
 * (INV-PRB-05).
 */
export class ListBudgetEntriesUseCase {
  constructor(private readonly entries: BudgetEntryRepositoryPort) {}

  async execute(command: ListBudgetEntriesCommand): Promise<BudgetEntryView[]> {
    const entries = await this.entries.list(command.workspaceId);
    return entries.map(toBudgetEntryView);
  }
}
