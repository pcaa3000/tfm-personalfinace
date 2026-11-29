import { describe, expect, it } from "vitest";

import {
  DomainError,
  WorkspaceId,
  err,
  type Result,
} from "../../shared-kernel/index.js";
import { SAVINGS_TEMPLATE, SavingsPlan } from "../domain/savings-plan.js";
import type {
  SavingsAccountCreatorPort,
  SavingsAccountListerPort,
  SavingsAccountRef,
} from "./ports/savings-account-directory.port.js";
import type { SavingsPlanRepositoryPort } from "./ports/savings-plan-repository.port.js";
import { EnsureSavingsPlanUseCase } from "./ensure-savings-plan.use-case.js";
import { UpdateSavingsPlanUseCase } from "./update-savings-plan.use-case.js";

const WS = unwrap(WorkspaceId.create("ws-update-spec"));

function unwrap<T>(result: Result<T, DomainError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}

class FakePlanRepository implements SavingsPlanRepositoryPort {
  stored: SavingsPlan | null = null;
  async findByWorkspace(): Promise<SavingsPlan | null> {
    return this.stored;
  }
  async save(plan: SavingsPlan): Promise<void> {
    this.stored = plan;
  }
}

function fakeAccounts() {
  const accounts: SavingsAccountRef[] = SAVINGS_TEMPLATE.map((s, i) => ({
    id: `acc-${i + 1}`,
    name: s.name,
    currency: "PEN",
    kind: "savings",
  }));
  const lister: SavingsAccountListerPort = {
    execute: async () => accounts,
  };
  const creator: SavingsAccountCreatorPort = {
    execute: async () =>
      err(new DomainError("UNEXPECTED", "no creation expected")),
  };
  return { accounts, lister, creator };
}

async function bootedPlan(): Promise<{
  plans: FakePlanRepository;
  lister: SavingsAccountListerPort;
  useCase: UpdateSavingsPlanUseCase;
}> {
  const plans = new FakePlanRepository();
  const { lister, creator } = fakeAccounts();
  let next = 0;
  const ensure = new EnsureSavingsPlanUseCase(plans, lister, creator, {
    next: () => `id-${++next}`,
  });
  // Seed the stored plan bound to acc-1..acc-6 (bootstrap shape).
  const plan = unwrap(
    SavingsPlan.create({
      id: "plan-1",
      workspaceId: WS,
      allocations: SAVINGS_TEMPLATE.map((s, i) => ({
        accountId: `acc-${i + 1}`,
        percentUnits: s.percentUnits,
      })),
    }),
  );
  plans.stored = plan;
  return {
    plans,
    lister,
    useCase: new UpdateSavingsPlanUseCase(ensure, plans),
  };
}

describe("UpdateSavingsPlanUseCase (S4)", () => {
  it("updates target percent and all six percents", async () => {
    const { useCase } = await bootedPlan();
    const result = unwrap(
      await useCase.execute({
        workspaceId: WS,
        currency: "PEN",
        targetPercent: 15,
        percentages: [
          { accountId: "acc-1", percent: 50 },
          { accountId: "acc-2", percent: 20 },
          { accountId: "acc-3", percent: 10 },
          { accountId: "acc-4", percent: 10 },
          { accountId: "acc-5", percent: 5 },
          { accountId: "acc-6", percent: 5 },
        ],
      }),
    );
    expect(result.targetPercent).toBe(15);
    expect(result.accounts.map((a) => a.percent)).toEqual([
      50, 20, 10, 10, 5, 5,
    ]);
  });

  it("rejects percentages that do not sum 100", async () => {
    const { useCase, plans } = await bootedPlan();
    const result = await useCase.execute({
      workspaceId: WS,
      currency: "PEN",
      percentages: [
        { accountId: "acc-1", percent: 40 },
        { accountId: "acc-2", percent: 30 },
        { accountId: "acc-3", percent: 10 },
        { accountId: "acc-4", percent: 10 },
        { accountId: "acc-5", percent: 5 },
        { accountId: "acc-6", percent: 4 },
      ],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("SAVINGS_PERCENTS_SUM_INVALID");
    }
    // The stored plan keeps the template percents — rejected input leaves
    // persisted state untouched.
    expect(plans.stored?.allocations[0]?.percentUnits).toBe(4000);
  });

  it("rejects partial or unknown account sets", async () => {
    const { useCase } = await bootedPlan();
    const partial = await useCase.execute({
      workspaceId: WS,
      currency: "PEN",
      percentages: [{ accountId: "acc-1", percent: 100 }],
    });
    expect(partial.ok).toBe(false);
    if (!partial.ok) {
      expect(partial.error.code).toBe("SAVINGS_PLAN_ACCOUNTS_INVALID");
    }

    const unknown = await useCase.execute({
      workspaceId: WS,
      currency: "PEN",
      percentages: [
        { accountId: "acc-1", percent: 40 },
        { accountId: "acc-2", percent: 30 },
        { accountId: "acc-3", percent: 10 },
        { accountId: "acc-4", percent: 10 },
        { accountId: "acc-5", percent: 5 },
        { accountId: "acc-XX", percent: 5 },
      ],
    });
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) {
      expect(unknown.error.code).toBe("SAVINGS_PLAN_ACCOUNTS_INVALID");
    }
  });

  it("rejects percents with more than 2 decimals", async () => {
    const { useCase } = await bootedPlan();
    const result = await useCase.execute({
      workspaceId: WS,
      currency: "PEN",
      percentages: [
        { accountId: "acc-1", percent: 33.334 },
        { accountId: "acc-2", percent: 30 },
        { accountId: "acc-3", percent: 10 },
        { accountId: "acc-4", percent: 10 },
        { accountId: "acc-5", percent: 5 },
        { accountId: "acc-6", percent: 11.666 },
      ],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("SAVINGS_PERCENT_INVALID");
    }
  });
});
