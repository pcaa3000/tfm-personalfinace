import { describe, expect, it } from "vitest";

import {
  WorkspaceId,
  type Result,
  type DomainError,
} from "../../shared-kernel/index.js";
import { Goal } from "../domain/goal.js";
import type { GoalRepositoryPort } from "./ports/goal-repository.port.js";
import type { SavingsAccountListerPort } from "./ports/savings-account-directory.port.js";
import type { SavingsActivityPort } from "./ports/savings-activity.port.js";
import { CreateGoalUseCase } from "./create-goal.use-case.js";

const WS = unwrap(WorkspaceId.create("ws-create-goal"));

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

const SAVINGS_ACCOUNT = {
  id: "acc-sav",
  name: "Cuenta Año Sabático",
  currency: "PEN",
  kind: "savings",
};
const BANK_ACCOUNT = {
  id: "acc-bank",
  name: "Cuenta corriente",
  currency: "PEN",
  kind: "bank",
};

function makeUseCase(
  accountList: { id: string; name: string; currency: string; kind: string }[],
  balances: Map<string, bigint> = new Map(),
) {
  const goals = new FakeGoalRepository();
  const lister: SavingsAccountListerPort = {
    execute: async () => accountList,
  };
  let next = 0;
  const useCase = new CreateGoalUseCase(
    goals,
    lister,
    fakeActivity(balances),
    { next: () => `goal-${++next}` },
  );
  return { goals, useCase };
}

describe("CreateGoalUseCase (analytics-insights T9, S6)", () => {
  it("creates a goal anchored to a kind=\"savings\" account, currency derived from it", async () => {
    const { goals, useCase } = makeUseCase([SAVINGS_ACCOUNT]);
    const result = await useCase.execute({
      workspaceId: WS,
      timezone: "UTC",
      name: "Viaje",
      accountId: "acc-sav",
      target: "1500.00",
      deadline: "2027-06-01",
    });
    expect(result.ok).toBe(true);
    const view = unwrap(result);
    expect(view.id).toBe("goal-1");
    expect(view.name).toBe("Viaje");
    expect(view.accountId).toBe("acc-sav");
    expect(view.accountName).toBe("Cuenta Año Sabático");
    expect(view.currency).toBe("PEN");
    expect(view.target).toBe("1500.00");
    expect(view.deadline).toBe("2027-06-01");
    expect(view.progress).toBe("0.00");
    expect(goals.stored.size).toBe(1);
  });

  it("rejects anchoring to a non-savings account — nothing is persisted", async () => {
    const { goals, useCase } = makeUseCase([BANK_ACCOUNT]);
    const result = await useCase.execute({
      workspaceId: WS,
      timezone: "UTC",
      name: "Viaje",
      accountId: "acc-bank",
      target: "1500.00",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("GOAL_ACCOUNT_NOT_SAVINGS");
    }
    expect(goals.stored.size).toBe(0);
  });

  it("rejects an unknown (or archived/other-workspace) account", async () => {
    const { goals, useCase } = makeUseCase([SAVINGS_ACCOUNT]);
    const result = await useCase.execute({
      workspaceId: WS,
      timezone: "UTC",
      name: "Viaje",
      accountId: "acc-ghost",
      target: "1500.00",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("GOAL_ACCOUNT_NOT_FOUND");
    }
    expect(goals.stored.size).toBe(0);
  });

  it("rejects a malformed target and a non-positive amount", async () => {
    const { goals, useCase } = makeUseCase([SAVINGS_ACCOUNT]);
    const malformed = await useCase.execute({
      workspaceId: WS,
      timezone: "UTC",
      name: "Viaje",
      accountId: "acc-sav",
      target: "abc",
    });
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) {
      expect(malformed.error.code).toBe("MONEY_INVALID_AMOUNT");
    }
    const zero = await useCase.execute({
      workspaceId: WS,
      timezone: "UTC",
      name: "Viaje",
      accountId: "acc-sav",
      target: "0.00",
    });
    expect(zero.ok).toBe(false);
    if (!zero.ok) {
      expect(zero.error.code).toBe("GOAL_TARGET_NOT_POSITIVE");
    }
    expect(goals.stored.size).toBe(0);
  });

  it("rejects an unreal deadline through the BusinessDate invariant", async () => {
    const { useCase } = makeUseCase([SAVINGS_ACCOUNT]);
    const result = await useCase.execute({
      workspaceId: WS,
      timezone: "UTC",
      name: "Viaje",
      accountId: "acc-sav",
      target: "1500.00",
      deadline: "2027-02-30",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("BUSINESS_DATE_INVALID");
    }
  });

  it("answers progress from the anchored account balance", async () => {
    const { useCase } = makeUseCase(
      [SAVINGS_ACCOUNT],
      new Map([["acc-sav", 500_000n]]),
    );
    const result = await useCase.execute({
      workspaceId: WS,
      timezone: "UTC",
      name: "Viaje",
      accountId: "acc-sav",
      target: "1000.00",
    });
    const view = unwrap(result);
    expect(view.progress).toBe("5000.00");
    expect(view.progressPercent).toBe(500);
    expect(view.reached).toBe(true);
  });
});
