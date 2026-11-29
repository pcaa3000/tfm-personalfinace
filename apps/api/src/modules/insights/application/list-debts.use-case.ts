import type { WorkspaceId } from "../../shared-kernel/index.js";
import type { DebtRepositoryPort } from "./ports/debt-repository.port.js";
import type { DebtAccountListerPort } from "./ports/debt-account-directory.port.js";
import { debtAccountNameOf, toDebtView, type DebtView } from "./debt.view.js";

export interface ListDebtsCommand {
  readonly workspaceId: WorkspaceId;
}

/**
 * GET /insights/debts (analytics-insights T6, S6): every declared debt
 * of the workspace with its linked-account name resolved. A debt
 * linked to an account that left the active catalog (archived after
 * linking) keeps the link and degrades to an empty name — never a
 * dropped row (same policy as the goals list).
 */
export class ListDebtsUseCase {
  constructor(
    private readonly debts: DebtRepositoryPort,
    private readonly accounts: DebtAccountListerPort,
  ) {}

  async execute(command: ListDebtsCommand): Promise<DebtView[]> {
    const debts = await this.debts.list(command.workspaceId);
    if (debts.length === 0) {
      return [];
    }
    const accounts = await this.accounts.execute(command.workspaceId);
    const names = new Map(accounts.map((a) => [a.id, a.name]));
    return debts.map((debt) =>
      toDebtView(debt, debtAccountNameOf(debt, names)),
    );
  }
}
