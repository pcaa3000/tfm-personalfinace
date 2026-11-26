import {
  DomainError,
  Money,
  WorkspaceId,
  err,
  ok,
  type Result,
} from "../../shared-kernel/index.js";
import type { GoalRepositoryPort } from "./ports/goal-repository.port.js";
import type { SavingsAccountListerPort } from "./ports/savings-account-directory.port.js";
import type { SavingsActivityPort } from "./ports/savings-activity.port.js";
import { toGoalView, type GoalView } from "./goal.view.js";

export interface UpdateGoalCommand {
  readonly workspaceId: WorkspaceId;
  readonly goalId: string;
  /** Workspace IANA timezone — revalidates any new deadline day. */
  readonly timezone: string;
  readonly name?: string;
  readonly target?: string;
  /** New ISO day, or null to clear the deadline. */
  readonly deadline?: string | null;
  /** Re-anchor: must still be a `kind="savings"` account. */
  readonly accountId?: string;
}

/**
 * PATCH /savings/goals/:id (analytics-insights T9, S6): edits the goal.
 * The anchor invariant is verified on EVERY mutation path — the
 * effective account (re-anchored or already stored) must exist in the
 * workspace and be `kind="savings"`, so a goal can never persist
 * anchored to a non-savings account even if the account's kind drifted
 * after creation. Re-anchoring reinterprets the decimal target in the
 * new account's currency unless an explicit new target is sent; an
 * exponent-incompatible reinterpretation surfaces as the honest
 * MONEY_SCALE_EXCEEDED error.
 */
export class UpdateGoalUseCase {
  constructor(
    private readonly goals: GoalRepositoryPort,
    private readonly accounts: SavingsAccountListerPort,
    private readonly activity: SavingsActivityPort,
  ) {}

  async execute(
    command: UpdateGoalCommand,
  ): Promise<Result<GoalView, DomainError>> {
    const goal = await this.goals.findById(
      command.workspaceId,
      command.goalId,
    );
    if (!goal) {
      return err(
        new DomainError(
          "GOAL_NOT_FOUND",
          `Goal does not exist in this workspace: ${command.goalId}`,
        ),
      );
    }

    const effectiveAccountId = command.accountId ?? goal.accountId;
    const accounts = await this.accounts.execute(command.workspaceId);
    const account = accounts.find((a) => a.id === effectiveAccountId);
    if (!account) {
      return err(
        new DomainError(
          "GOAL_ACCOUNT_NOT_FOUND",
          `Account does not exist in this workspace: ${effectiveAccountId}`,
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

    let targetAmount: Money | undefined;
    if (command.target !== undefined) {
      const parsed = Money.create(command.target, account.currency);
      if (!parsed.ok) {
        return parsed;
      }
      targetAmount = parsed.value;
    } else if (
      command.accountId !== undefined &&
      account.currency !== goal.targetAmount.currency.code
    ) {
      // Re-anchor across currencies: keep the same DECIMAL target in the
      // new currency — a scale mismatch is a real input error, not a
      // silent conversion.
      const reinterpreted = Money.create(
        goal.targetAmount.toDecimalString(),
        account.currency,
      );
      if (!reinterpreted.ok) {
        return reinterpreted;
      }
      targetAmount = reinterpreted.value;
    }

    const revised = goal.revise({
      timezone: command.timezone,
      ...(command.name !== undefined ? { name: command.name } : {}),
      ...(command.accountId !== undefined
        ? { accountId: command.accountId }
        : {}),
      ...(targetAmount !== undefined ? { targetAmount } : {}),
      ...(command.deadline !== undefined
        ? { deadline: command.deadline }
        : {}),
    });
    if (!revised.ok) {
      return revised;
    }
    await this.goals.save(goal);
    const balances = await this.activity.accountBalancesMinor(
      command.workspaceId,
      [goal.accountId],
    );
    return ok(
      toGoalView(goal, account.name, balances.get(goal.accountId) ?? 0n),
    );
  }
}
