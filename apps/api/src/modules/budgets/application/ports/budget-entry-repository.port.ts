import type { WorkspaceId } from "../../../shared-kernel/index.js";
import type { BudgetEntry } from "../../domain/budget-entry.js";

/**
 * Persistence port for budget entries (annual-budget T4, S1).
 * All reads are workspace-scoped — an entry of another workspace is
 * invisible (`findById` answers null), enforcing INV-PRB-05.
 */
export interface BudgetEntryRepositoryPort {
  /** Upserts the entry row keyed by its id. */
  save(entry: BudgetEntry): Promise<void>;
  /** Workspace entries in creation order. */
  list(workspaceId: WorkspaceId): Promise<BudgetEntry[]>;
  /** The workspace's entry, or null when absent/other workspace. */
  findById(
    workspaceId: WorkspaceId,
    entryId: string,
  ): Promise<BudgetEntry | null>;
  /** Hard delete — entries carry no dependent history in MVP. */
  remove(entry: BudgetEntry): Promise<void>;
}

export const BUDGET_ENTRY_REPOSITORY = Symbol("BUDGET_ENTRY_REPOSITORY");
