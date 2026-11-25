import { unitsToPercent, type SavingsPlan } from "../domain/savings-plan.js";
import type { SavingsAccountRef } from "./ports/savings-account-directory.port.js";

export interface SavingsPlanAccountView {
  readonly accountId: string;
  readonly name: string;
  /** Display percent: 40 means 40%. */
  readonly percent: number;
}

export interface SavingsPlanView {
  readonly planId: string;
  readonly workspaceId: string;
  readonly targetPercent: number;
  readonly accounts: readonly SavingsPlanAccountView[];
}

export function toSavingsPlanView(
  plan: SavingsPlan,
  accounts: readonly SavingsAccountRef[],
): SavingsPlanView {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  return {
    planId: plan.id,
    workspaceId: plan.workspaceId.value,
    targetPercent: unitsToPercent(plan.targetPercentUnits),
    accounts: plan.allocations.map((allocation) => ({
      accountId: allocation.accountId,
      name: byId.get(allocation.accountId)?.name ?? allocation.accountId,
      percent: unitsToPercent(allocation.percentUnits),
    })),
  };
}
