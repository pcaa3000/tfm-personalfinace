import {
  DomainError,
  WorkspaceId,
  err,
  ok,
  type Result,
} from "../../shared-kernel/index.js";
import type { DebtRepositoryPort } from "./ports/debt-repository.port.js";

export interface DeleteDebtCommand {
  readonly workspaceId: WorkspaceId;
  readonly debtId: string;
}

/**
 * DELETE /insights/debts/:id (analytics-insights T6, S6): hard delete —
 * the declared profile carries no dependent history in MVP and the LP
 * only ever reads the live set. Workspace-scoped like every read.
 */
export class DeleteDebtUseCase {
  constructor(private readonly debts: DebtRepositoryPort) {}

  async execute(
    command: DeleteDebtCommand,
  ): Promise<Result<void, DomainError>> {
    const debt = await this.debts.findById(
      command.workspaceId,
      command.debtId,
    );
    if (!debt) {
      return err(
        new DomainError(
          "DEBT_NOT_FOUND",
          `Debt does not exist in this workspace: ${command.debtId}`,
        ),
      );
    }
    await this.debts.remove(debt);
    return ok(undefined);
  }
}
