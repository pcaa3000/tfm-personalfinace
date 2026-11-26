import { describe, expect, it } from "vitest";

import {
  Money,
  WorkspaceId,
  type Result,
  type DomainError,
} from "../../shared-kernel/index.js";
import { Goal } from "../domain/goal.js";
import type { GoalRepositoryPort } from "./ports/goal-repository.port.js";
import type { SavingsAccountListerPort } from "./ports/savings-account-directory.port.js";
import type { SavingsActivityPort } from "./ports/savings-activity.port.js";
import { UpdateGoalUseCase } from "./update-goal.use-case.js";

const WS = unwrap(WorkspaceId.create("ws-update-goal"));

function unwrap<T>(result: Result<T, DomainError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}

class FakeGoalRepository implements GoalRepositoryPort {
  readonly stored = new Map<string, Goal>();
  async save(goal: Goal): Promise<void> {
    this.stored.set(goal.id, goal);
  }
  async list(): Promise<Goal[]> {
    return [...this.stored.values()];
  }
  async findById(
    _workspaceId: WorkspaceId,
    goalId: string,
  ): Promise<Goal | null> {
    return this.stored.get(goalId) ?? null;
  }
  async remove(goal: Goal): Promise<void> {
    this.stored.delete(goal.id);
  }
}

function fakeActivity(
  balances: Map<string, bigint> = new Map(),
): SavingsActivityPort {
  return {
    accountBalancesMinor: async () => new Map(balances),
    transfersInMinor: async () => new Map(),
    confirmedIncomeMinor: async () => 0n,
    monthlySavedTotalsMinor: async () => [],
  };
}

const SAV = { id: "acc-sav", name: "Año Sabático", currency: "PEN", kind: "savings" };
const SAV_USD = { id: "acc-usd", name: "Viaje USD", currency: "USD", kind: "savings" };
const BANK = { id: "acc-bank", name: "Corriente", currency: "PEN", kind: "bank" };

function seedGoal(repo: FakeGoalRepository): Goal {
  const goal = unwrap(
    Goal.create({
      id: "goal-1",
      workspaceId: WS,
      name: "Viaje",
      accountId: "acc-sav",
      targetAmount: unwrap(Money.create("2000.00", "PEN")),
      timezone: "UTC",
    }),
  );
  repo.stored.set(goal.id, goal);
  return goal;
}

function makeUseCase(
  repo: FakeGoalRepository,
  accountList: { id: string; name: string; currency: string; kind: string }[],
) {
  const lister: SavingsAccountListerPort = {
    execute: async () => accountList,
  };
  return new UpdateGoalUseCase(repo, lister, fakeActivity());
}

describe("UpdateGoalUseCase (analytics-insights T9, S6)", () => {
  it("edits name, target and deadline and persists them", async () => {
    const repo = new FakeGoalRepository();
    seedGoal(repo);
    const useCase = makeUseCase(repo, [SAV]);
    const result = await useCase.execute({
      workspaceId: WS,
      goalId: "goal-1",
      timezone: "UTC",
      name: "Independizarme",
      target: "3000.00",
      deadline: "2028-01-31",
    });
    expect(result.ok).toBe(true);
    const view = unwrap(result);
    expect(view.name).toBe("Independizarme");
    expect(view.target).toBe("3000.00");
    expect(view.deadline).toBe("2028-01-31");
    expect(view.accountName).toBe("Año Sabático");
    const stored = repo.stored.get("goal-1");
    expect(stored?.name).toBe("Independizarme");
    expect(stored?.deadline).toBe("2028-01-31");
  });

  it("rejects re-anchoring to a non-savings account — invariant on the edit path", async () => {
    const repo = new FakeGoalRepository();
    seedGoal(repo);
    const useCase = makeUseCase(repo, [SAV, BANK]);
    const result = await useCase.execute({
      workspaceId: WS,
      goalId: "goal-1",
      timezone: "UTC",
      accountId: "acc-bank",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("GOAL_ACCOUNT_NOT_SAVINGS");
    }
    expect(repo.stored.get("goal-1")?.accountId).toBe("acc-sav");
  });

  it("rejects re-anchoring to an unknown account", async () => {
    const repo = new FakeGoalRepository();
    seedGoal(repo);
    const useCase = makeUseCase(repo, [SAV]);
    const result = await useCase.execute({
      workspaceId: WS,
      goalId: "goal-1",
      timezone: "UTC",
      accountId: "acc-ghost",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("GOAL_ACCOUNT_NOT_FOUND");
    }
  });

  it("rejects any edit while the anchored account drifted out of kind=\"savings\"", async () => {
    const repo = new FakeGoalRepository();
    seedGoal(repo);
    // The account kept its id but its kind was revised to "bank".
    const drifted = { ...SAV, kind: "bank" };
    const useCase = makeUseCase(repo, [drifted]);
    const result = await useCase.execute({
      workspaceId: WS,
      goalId: "goal-1",
      timezone: "UTC",
      name: "Otro nombre",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("GOAL_ACCOUNT_NOT_SAVINGS");
    }
  });

  it("re-anchors to another savings account, reinterpreting the decimal target in the new currency", async () => {
    const repo = new FakeGoalRepository();
    seedGoal(repo);
    const useCase = makeUseCase(repo, [SAV, SAV_USD]);
    const result = await useCase.execute({
      workspaceId: WS,
      goalId: "goal-1",
      timezone: "UTC",
      accountId: "acc-usd",
    });
    expect(result.ok).toBe(true);
    const view = unwrap(result);
    expect(view.accountId).toBe("acc-usd");
    expect(view.currency).toBe("USD");
    expect(view.target).toBe("2000.00");
  });

  it("answers GOAL_NOT_FOUND for a missing goal and GOAL_NO_CHANGES for an empty edit", async () => {
    const repo = new FakeGoalRepository();
    seedGoal(repo);
    const useCase = makeUseCase(repo, [SAV]);
    const missing = await useCase.execute({
      workspaceId: WS,
      goalId: "goal-ghost",
      timezone: "UTC",
      name: "X",
    });
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.error.code).toBe("GOAL_NOT_FOUND");
    }
    const noChanges = await useCase.execute({
      workspaceId: WS,
      goalId: "goal-1",
      timezone: "UTC",
    });
    expect(noChanges.ok).toBe(false);
    if (!noChanges.ok) {
      expect(noChanges.error.code).toBe("GOAL_NO_CHANGES");
    }
  });
});
