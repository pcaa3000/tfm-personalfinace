import {
  DomainError,
  Money,
  WorkspaceId,
  err,
  ok,
  type Result,
} from "../../shared-kernel/index.js";
import type { IdGenerator } from "../../ledger/index.js";
import { Goal } from "../domain/goal.js";
import type { GoalRepositoryPort } from "./ports/goal-repository.port.js";
import type { SavingsAccountListerPort } from "./ports/savings-account-directory.port.js";
import type { SavingsActivityPort } from "./ports/savings-activity.port.js";
import { toGoalView, type GoalView } from "./goal.view.js";

export interface CreateGoalCommand {
  readonly workspaceId: WorkspaceId;
  /** Workspace IANA timezone — the deadline is a BusinessDate in it. */
  readonly timezone: string;
  readonly name: string;
  /** Must resolve to an ACTIVE `kind="savings"` account of the workspace. */
  readonly accountId: string;
  /** Decimal string in the anchored account's currency. */
  readonly target: string;
  readonly deadline?: string;
}

/**
 * POST /savings/goals (analytics-insights T9, S6): creates a goal
 * anchored to a `kind="savings"` account. The anchor invariant lives
 * here AND in UpdateGoalUseCase — every mutation path verifies the
 * account is savings-kind in the same workspace (INV: goal ⇒ savings
 * account). The goal's currency is DERIVED from the account, never
 * taken from the client.
 */
export class CreateGoalUseCase {
  constructor(
    private readonly goals: GoalRepositoryPort,
    private readonly accounts: SavingsAccountListerPort,
    private readonly activity: SavingsActivityPort,
    private readonly ids: IdGenerator,
  ) {}

  async execute(
    command: CreateGoalCommand,
  ): Promise<Result<GoalView, DomainError>> {
    const accounts = await this.accounts.execute(command.workspaceId);
    const account = accounts.find((a) => a.id === command.accountId);
    if (!account) {
      return err(
        new DomainError(
          "GOAL_ACCOUNT_NOT_FOUND",
          `Account does not exist in this workspace: ${command.accountId}`,
        ),
      );
    }
    if (account.kind !== "savings") {
      return err(
        new DomainError(
          "GOAL_ACCOUNT_NOT_SAVINGS",
          `A goal must anchor to a kind="savings" account; "${account.name}" is kind="${account.kind}"`,
        ),
      );
    }
    const target = Money.create(command.target, account.currency);
    if (!target.ok) {
      return target;
    }
    const goal = Goal.create({
      id: this.ids.next(),
      workspaceId: command.workspaceId,
      name: command.name,
      accountId: account.id,
      targetAmount: target.value,
      deadline: command.deadline ?? null,
      timezone: command.timezone,
    });
    if (!goal.ok) {
      return goal;
    }
    await this.goals.save(goal.value);
    const balances = await this.activity.accountBalancesMinor(
      command.workspaceId,
      [account.id],
    );
    return ok(
      toGoalView(goal.value, account.name, balances.get(account.id) ?? 0n),
    );
  }
}
