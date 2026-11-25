import {
  DomainError,
  WorkspaceId,
  err,
  ok,
  type Result,
} from "../../shared-kernel/index.js";
import { percentToUnits } from "../domain/savings-plan.js";
import type { EnsureSavingsPlanUseCase } from "./ensure-savings-plan.use-case.js";
import type { SavingsPlanRepositoryPort } from "./ports/savings-plan-repository.port.js";
import {
  toSavingsPlanView,
  type SavingsPlanView,
} from "./savings-plan.view.js";

export interface SavingsPercentUpdate {
  readonly accountId: string;
  /** 0..100 with at most 2 decimals. */
  readonly percent: number;
}

export interface UpdateSavingsPlanCommand {
  readonly workspaceId: WorkspaceId;
  /** Workspace default currency (needed if first access bootstraps). */
  readonly currency: string;
  /** Optional new recommendation target: 0..100, ≤2 decimals. */
  readonly targetPercent?: number;
  /**
   * Optional full re-allocation: must cover every plan account exactly
   * once, and the percents must sum exactly 100.00% (S4). Percent 0
   * deactivates a destination while keeping it in the plan.
   */
  readonly percentages?: readonly SavingsPercentUpdate[];
}

/**
 * PATCH semantics for the plan (S4): target percent and/or a complete
 * allocation replacement. Coverage is exact — partial sets are
 * rejected so an edit can never silently drop a savings destination.
 */
export class UpdateSavingsPlanUseCase {
  constructor(
    private readonly ensure: EnsureSavingsPlanUseCase,
    private readonly plans: SavingsPlanRepositoryPort,
  ) {}

  async execute(
    command: UpdateSavingsPlanCommand,
  ): Promise<Result<SavingsPlanView, DomainError>> {
    const ensured = await this.ensure.execute({
      workspaceId: command.workspaceId,
      currency: command.currency,
    });
    if (!ensured.ok) {
      return ensured;
    }
    const { plan, accounts } = ensured.value;

    let targetPercentUnits: number | undefined;
    if (command.targetPercent !== undefined) {
      const units = percentToUnits(command.targetPercent);
      if (!units.ok) {
        return units;
      }
      targetPercentUnits = units.value;
    }

    let allocations:
      | { accountId: string; percentUnits: number }[]
      | undefined;
    if (command.percentages !== undefined) {
      const planAccountIds = new Set(
        plan.allocations.map((a) => a.accountId),
      );
      const providedIds = new Set<string>();
      allocations = [];
      for (const entry of command.percentages) {
        if (!planAccountIds.has(entry.accountId)) {
          return err(
            new DomainError(
              "SAVINGS_PLAN_ACCOUNTS_INVALID",
              `Percentages must cover exactly the plan savings accounts; got unknown account: ${entry.accountId}`,
            ),
          );
        }
        providedIds.add(entry.accountId);
        const units = percentToUnits(entry.percent);
        if (!units.ok) {
          return units;
        }
        allocations.push({
          accountId: entry.accountId,
          percentUnits: units.value,
        });
      }
      if (providedIds.size !== planAccountIds.size) {
        return err(
          new DomainError(
            "SAVINGS_PLAN_ACCOUNTS_INVALID",
            `Percentages must cover exactly the ${planAccountIds.size} plan savings accounts; got ${providedIds.size}`,
          ),
        );
      }
    }

    const revised = plan.revise({
      ...(targetPercentUnits !== undefined ? { targetPercentUnits } : {}),
      ...(allocations !== undefined ? { allocations } : {}),
    });
    if (!revised.ok) {
      return revised;
    }
    await this.plans.save(plan);
    return ok(toSavingsPlanView(plan, accounts));
  }
}
