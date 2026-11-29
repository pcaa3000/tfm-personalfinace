import {
  DomainError,
  WorkspaceId,
  ok,
  type Result,
} from "../../shared-kernel/index.js";
import type { IdGenerator } from "../../ledger/index.js";
import {
  DEFAULT_TARGET_PERCENT_UNITS,
  SAVINGS_TEMPLATE,
  SavingsPlan,
} from "../domain/savings-plan.js";
import type {
  SavingsAccountCreatorPort,
  SavingsAccountListerPort,
  SavingsAccountRef,
} from "./ports/savings-account-directory.port.js";
import type { SavingsPlanRepositoryPort } from "./ports/savings-plan-repository.port.js";

export interface EnsureSavingsPlanCommand {
  readonly workspaceId: WorkspaceId;
  /** Workspace default currency — the template accounts are created in it. */
  readonly currency: string;
}

/** The stored plan plus its allocation accounts, in plan order. */
export interface EnsuredSavingsPlan {
  readonly plan: SavingsPlan;
  readonly accounts: readonly SavingsAccountRef[];
}

/**
 * Lazy, idempotent bootstrap (S1+S2, L2): the first savings access
 * creates the six real `kind="savings"` template accounts in the
 * workspace default currency and the plan row with the base percents
 * and the 10% reference target. Re-entry is safe — an existing plan
 * short-circuits, and a previously created template account (same
 * name + savings kind) is reused rather than duplicated.
 */
export class EnsureSavingsPlanUseCase {
  constructor(
    private readonly plans: SavingsPlanRepositoryPort,
    private readonly accountLister: SavingsAccountListerPort,
    private readonly accountCreator: SavingsAccountCreatorPort,
    private readonly ids: IdGenerator,
  ) {}

  async execute(
    command: EnsureSavingsPlanCommand,
  ): Promise<Result<EnsuredSavingsPlan, DomainError>> {
    const existing = await this.plans.findByWorkspace(command.workspaceId);
    if (existing) {
      const accounts = await this.resolveAccounts(
        command.workspaceId,
        existing,
      );
      return ok({ plan: existing, accounts });
    }

    const current = await this.accountLister.execute(command.workspaceId);
    const ordered: SavingsAccountRef[] = [];
    for (const slot of SAVINGS_TEMPLATE) {
      const found = current.find(
        (a) => a.name === slot.name && a.kind === "savings",
      );
      if (found) {
        ordered.push(found);
        continue;
      }
      const created = await this.accountCreator.execute({
        workspaceId: command.workspaceId,
        name: slot.name,
        currency: command.currency,
        kind: "savings",
      });
      if (!created.ok) {
        return created;
      }
      ordered.push(created.value);
      current.push(created.value);
    }

    const plan = SavingsPlan.create({
      id: this.ids.next(),
      workspaceId: command.workspaceId,
      targetPercentUnits: DEFAULT_TARGET_PERCENT_UNITS,
      allocations: ordered.map((account, index) => ({
        accountId: account.id,
        percentUnits: SAVINGS_TEMPLATE[index]!.percentUnits,
      })),
    });
    if (!plan.ok) {
      return plan;
    }
    await this.plans.save(plan.value);
    return ok({ plan: plan.value, accounts: ordered });
  }

  /** Resolves the plan's allocation accounts in position order. */
  private async resolveAccounts(
    workspaceId: WorkspaceId,
    plan: SavingsPlan,
  ): Promise<SavingsAccountRef[]> {
    const all = await this.accountLister.execute(workspaceId);
    const byId = new Map(all.map((a) => [a.id, a]));
    const ordered: SavingsAccountRef[] = [];
    for (const allocation of plan.allocations) {
      const account = byId.get(allocation.accountId);
      if (account) {
        ordered.push(account);
      }
    }
    return ordered;
  }
}
