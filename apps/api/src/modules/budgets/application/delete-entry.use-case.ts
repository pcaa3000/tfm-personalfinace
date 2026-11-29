import {
  DomainError,
  type WorkspaceId,
  err,
  ok,
  type Result,
} from "../../shared-kernel/index.js";
import type { BudgetEntryRepositoryPort } from "./ports/budget-entry-repository.port.js";

export interface DeleteBudgetEntryCommand {
  readonly workspaceId: WorkspaceId;
  readonly entryId: string;
}

/**
 * DELETE /budgets/entries/:id (annual-budget T4, S1): hard delete —
 * entries carry no dependent history in MVP (the execution layer is
 * post-MVP). Workspace-scoped like every read (INV-PRB-05).
 */
export class DeleteBudgetEntryUseCase {
  constructor(private readonly entries: BudgetEntryRepositoryPort) {}

  async execute(
    command: DeleteBudgetEntryCommand,
  ): Promise<Result<void, DomainError>> {
    const entry = await this.entries.findById(command.workspaceId, command.entryId);
    if (!entry) {
      return err(
        new DomainError(
          "BUDGET_ENTRY_NOT_FOUND",
          `Budget entry does not exist in this workspace: ${command.entryId}`,
        ),
      );
    }
    await this.entries.remove(entry);
    return ok(undefined);
  }
}
