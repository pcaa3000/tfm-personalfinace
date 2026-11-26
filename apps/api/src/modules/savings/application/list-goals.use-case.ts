import type { WorkspaceId } from "../../shared-kernel/index.js";
import type { GoalRepositoryPort } from "./ports/goal-repository.port.js";
import type { SavingsAccountListerPort } from "./ports/savings-account-directory.port.js";
import type { SavingsActivityPort } from "./ports/savings-activity.port.js";
import { toGoalView, type GoalView } from "./goal.view.js";

export interface ListGoalsCommand {
  readonly workspaceId: WorkspaceId;
}

/**
 * GET /savings/goals (analytics-insights T9, S6): every workspace goal
 * with its progress — the anchored account's current balance vs the
 * target, computed over the same confirmed-ledger projection the
 * savings summary uses. An account missing from the active catalog
 * (archived after the goal was created) degrades to an empty name,
 * never to a dropped goal.
 */
export class ListGoalsUseCase {
  constructor(
    private readonly goals: GoalRepositoryPort,
    private readonly accounts: SavingsAccountListerPort,
    private readonly activity: SavingsActivityPort,
  ) {}

  async execute(command: ListGoalsCommand): Promise<GoalView[]> {
    const [goals, accounts] = await Promise.all([
      this.goals.list(command.workspaceId),
      this.accounts.execute(command.workspaceId),
    ]);
    if (goals.length === 0) {
      return [];
    }
    const accountNames = new Map(accounts.map((a) => [a.id, a.name]));
    const balances = await this.activity.accountBalancesMinor(
      command.workspaceId,
      goals.map((goal) => goal.accountId),
    );
    return goals.map((goal) =>
      toGoalView(
        goal,
        accountNames.get(goal.accountId) ?? "",
        balances.get(goal.accountId) ?? 0n,
      ),
    );
  }
}
