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
import { ListGoalsUseCase } from "./list-goals.use-case.js";

const WS = unwrap(WorkspaceId.create("ws-list-goals"));
const OTHER_WS = unwrap(WorkspaceId.create("ws-other"));

function unwrap<T>(result: Result<T, DomainError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}

class FakeGoalRepository implements GoalRepositoryPort {
  readonly stored = new Map<string, Goal>();
  async save(goal: Goal): Promise<void> {
    this.stored.set(goal.id, goal);
  }
  async list(workspaceId: WorkspaceId): Promise<Goal[]> {
    return [...this.stored.values()].filter(
      (goal) => goal.workspaceId.value === workspaceId.value,
    );
  }
  async findById(): Promise<Goal | null> {
    return null;
  }
  async remove(goal: Goal): Promise<void> {
    this.stored.delete(goal.id);
  }
}

function fakeActivity(
  balances: Map<string, bigint>,
): SavingsActivityPort {
  return {
    accountBalancesMinor: async () => new Map(balances),
    transfersInMinor: async () => new Map(),
    confirmedIncomeMinor: async () => 0n,
    monthlySavedTotalsMinor: async () => [],
  };
}

const ACCOUNTS = [
  { id: "acc-sav", name: "Cuenta Año Sabático", currency: "PEN", kind: "savings" },
  { id: "acc-big", name: "Compras Grandes", currency: "PEN", kind: "savings" },
];

function seedGoal(
  repo: FakeGoalRepository,
  overrides: { id: string; accountId: string; target: string; name?: string },
): Goal {
  const goal = unwrap(
    Goal.create({
      id: overrides.id,
      workspaceId: WS,
      name: overrides.name ?? `Goal ${overrides.id}`,
      accountId: overrides.accountId,
      targetAmount: unwrap(Money.create(overrides.target, "PEN")),
      timezone: "UTC",
    }),
  );
  repo.stored.set(goal.id, goal);
  return goal;
}

describe("ListGoalsUseCase (analytics-insights T9, S6)", () => {
  it("answers an empty list when the workspace has no goals", async () => {
    const lister: SavingsAccountListerPort = { execute: async () => ACCOUNTS };
    const useCase = new ListGoalsUseCase(
      new FakeGoalRepository(),
      lister,
      fakeActivity(new Map()),
    );
    expect(await useCase.execute({ workspaceId: WS })).toEqual([]);
  });

  it("projects progress = anchored account balance vs target, decimal strings", async () => {
    const repo = new FakeGoalRepository();
    seedGoal(repo, { id: "g-1", accountId: "acc-sav", target: "2000.00" });
    seedGoal(repo, { id: "g-2", accountId: "acc-big", target: "800.00" });
    // A goal of another workspace must never leak into the list.
    const other = unwrap(
      Goal.create({
        id: "g-other",
        workspaceId: OTHER_WS,
        name: "Other",
        accountId: "acc-sav",
        targetAmount: unwrap(Money.create("10.00", "PEN")),
        timezone: "UTC",
      }),
    );
    repo.stored.set(other.id, other);

    const lister: SavingsAccountListerPort = { execute: async () => ACCOUNTS };
    const useCase = new ListGoalsUseCase(
      repo,
      lister,
      fakeActivity(
        new Map([
          ["acc-sav", 150_000n], // 1500.00 of 2000.00 → 75%
          ["acc-big", 80_000n], // 800.00 of 800.00 → reached
        ]),
      ),
    );
    const views = await useCase.execute({ workspaceId: WS });
    expect(views).toHaveLength(2);
    const [first, second] = views;
    expect(first!.id).toBe("g-1");
    expect(first!.accountName).toBe("Cuenta Año Sabático");
    expect(first!.target).toBe("2000.00");
    expect(first!.progress).toBe("1500.00");
    expect(first!.remaining).toBe("500.00");
    expect(first!.progressPercent).toBe(75);
    expect(first!.reached).toBe(false);
    expect(second!.id).toBe("g-2");
    expect(second!.progressPercent).toBe(100);
    expect(second!.reached).toBe(true);
  });

  it("treats a missing balance row as zero progress", async () => {
    const repo = new FakeGoalRepository();
    seedGoal(repo, { id: "g-1", accountId: "acc-sav", target: "2000.00" });
    const lister: SavingsAccountListerPort = { execute: async () => ACCOUNTS };
    const useCase = new ListGoalsUseCase(
      repo,
      lister,
      fakeActivity(new Map()),
    );
    const [view] = await useCase.execute({ workspaceId: WS });
    expect(view!.progress).toBe("0.00");
    expect(view!.progressPercent).toBe(0);
    expect(view!.reached).toBe(false);
  });
});
