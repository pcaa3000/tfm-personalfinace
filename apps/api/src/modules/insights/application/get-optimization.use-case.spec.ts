import { describe, expect, it } from "vitest";

import {
  DomainError,
  Money,
  WorkspaceId,
  err,
  ok,
  type Result,
} from "../../shared-kernel/index.js";
import {
  Goal,
  type GoalRepositoryPort,
  type SavingsActivityPort,
} from "../../savings/index.js";
import type {
  AvoidableExpensesView,
  GetAvoidableExpensesUseCase,
} from "../../reports/index.js";
import type {
  GetRecurringFlowsUseCase,
  RecurringFlowsView,
} from "../index.js";
import { Debt } from "../domain/debt.js";
import type { DebtRepositoryPort } from "./ports/debt-repository.port.js";
import type { DebtAccountListerPort } from "./ports/debt-account-directory.port.js";
import {
  GetOptimizationUseCase,
  type GetOptimizationCommand,
} from "./get-optimization.use-case.js";

function unwrap<T>(result: Result<T, DomainError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}

const ws = unwrap(WorkspaceId.create("ws-opt-1"));

const clock = () => ({ now: () => new Date("2026-09-15T12:00:00Z") });

const PERIOD = {
  from: "2026-08-17",
  to: "2026-09-15",
  currency: "PEN",
  periodStatus: "provisional" as const,
};

function avoidableWith(potentialSavings: string) {
  const calls: unknown[] = [];
  const view: AvoidableExpensesView = {
    period: PERIOD,
    totalDiscretionary: "1200.00",
    potentialSavings,
    groups: [],
  };
  return {
    calls,
    fake: {
      execute: async (command: unknown) => {
        calls.push(command);
        return ok(view);
      },
    } as Pick<GetAvoidableExpensesUseCase, "execute">,
  };
}

function radarWith(
  groups: RecurringFlowsView["groups"],
): Pick<GetRecurringFlowsUseCase, "execute"> {
  return {
    execute: async () =>
      ok({
        currency: "PEN",
        window: { from: "2025-09-15", to: "2026-09-15" },
        lookbackMonths: 12,
        groups,
      }),
  } as Pick<GetRecurringFlowsUseCase, "execute">;
}

function flowGroup(overrides: Record<string, unknown>) {
  return {
    groupKind: "merchant",
    key: "k",
    label: "k",
    kind: "expense",
    classification: "fixed",
    cadence: "monthly",
    typicalAmount: "100.00",
    occurrences: 6,
    transactionIds: ["t1"],
    ...overrides,
  } as RecurringFlowsView["groups"][number];
}

class FakeDebtRepository implements DebtRepositoryPort {
  readonly stored = new Map<string, Debt>();
  async list(): Promise<Debt[]> {
    return [...this.stored.values()];
  }
  async findById(_w: WorkspaceId, id: string): Promise<Debt | null> {
    return this.stored.get(id) ?? null;
  }
  async save(debt: Debt): Promise<void> {
    this.stored.set(debt.id, debt);
  }
  async remove(debt: Debt): Promise<void> {
    this.stored.delete(debt.id);
  }
}

class FakeGoalRepository implements GoalRepositoryPort {
  readonly stored = new Map<string, Goal>();
  async list(): Promise<Goal[]> {
    return [...this.stored.values()];
  }
  async findById(_w: WorkspaceId, id: string): Promise<Goal | null> {
    return this.stored.get(id) ?? null;
  }
  async save(goal: Goal): Promise<void> {
    this.stored.set(goal.id, goal);
  }
  async remove(goal: Goal): Promise<void> {
    this.stored.delete(goal.id);
  }
}

function activityWith(balances: Record<string, bigint>): SavingsActivityPort {
  return {
    accountBalancesMinor: async () => new Map(Object.entries(balances)),
    transfersInMinor: async () => new Map(),
    confirmedIncomeMinor: async () => 0n,
    monthlySavedTotalsMinor: async () => [],
  };
}

function makeDebt(overrides: Record<string, unknown> = {}): Debt {
  return unwrap(
    Debt.create({
      id: "debt-1",
      workspaceId: ws,
      kind: "credit_card",
      name: "Visa BCP",
      balance: unwrap(Money.create("5000.00", "PEN")),
      annualRatePercentUnits: 2500,
      minInstallment: unwrap(Money.create("0.00", "PEN")),
      ...overrides,
    }),
  );
}

function makeGoal(
  id: string,
  accountId: string,
  target: string,
  deadline: string | null,
): Goal {
  return unwrap(
    Goal.create({
      id,
      workspaceId: ws,
      name: `Goal ${id}`,
      accountId,
      targetAmount: unwrap(Money.create(target, "PEN")),
      deadline,
      timezone: "UTC",
    }),
  );
}

function accountsLister(
  accounts: readonly { id: string; name: string; currency: string; kind: string }[],
): DebtAccountListerPort {
  return { execute: async () => [...accounts] };
}

const COMMAND: GetOptimizationCommand = {
  workspaceId: ws,
  currency: "PEN",
  timezone: "UTC",
};

describe("GetOptimizationUseCase — inputs traceability (T6, S6)", () => {
  it("resolves the running-month recoverable savings, the monthly-normalized floor and the net floor need", async () => {
    const avoidable = avoidableWith("2000.00");
    const radar = radarWith([
      flowGroup({ key: "renta", typicalAmount: "1500.00" }),
      // weekly fixed expense → monthly equivalent 70·30/7 = 300.00
      flowGroup({ key: "menu", cadence: "weekly", typicalAmount: "70.00" }),
      flowGroup({ key: "sueldo", kind: "income", typicalAmount: "5000.00" }),
      flowGroup({ key: "cafe", classification: "variable" }),
    ]);
    const debts = new FakeDebtRepository();
    debts.stored.set(
      "debt-hi",
      makeDebt({ id: "debt-hi", annualRatePercentUnits: 2500 }),
    );
    debts.stored.set(
      "debt-lo",
      makeDebt({
        id: "debt-lo",
        annualRatePercentUnits: 500,
        balance: unwrap(Money.create("9000.00", "PEN")),
      }),
    );
    const useCase = new GetOptimizationUseCase(
      avoidable.fake,
      radar,
      debts,
      new FakeGoalRepository(),
      accountsLister([{ id: "acc-sav", name: "Fondo", currency: "PEN", kind: "savings" }]),
      activityWith({ "acc-sav": 60_000n }),
      clock(),
    );
    const view = unwrap(await useCase.execute(COMMAND));
    // Recoverable savings come from the avoidable-expenses report of the
    // RUNNING month (provisional window).
    expect(avoidable.calls[0]).toMatchObject({
      currency: "PEN",
      year: 2026,
      month: 9,
      timezone: "UTC",
    });
    expect(view.state).toBe("optimized");
    expect(view.currency).toBe("PEN");
    expect(view.inputs.period).toEqual(PERIOD);
    expect(view.inputs.recoverableAmount).toBe("2000.00");
    // Floor = 1500.00 monthly + 300.00 weekly-normalized = 1800.00; the
    // savings accounts already hold 600.00 → net need 1200.00.
    expect(view.inputs.emergencyFloor).toEqual({
      target: "1800.00",
      savingsBalance: "600.00",
      need: "1200.00",
    });
    expect(view.reserve.amount).toBe("1200.00");
    // Remainder 800.00 avalanches into the higher-rate debt only.
    expect(view.debtAllocations).toEqual([
      {
        debtId: "debt-hi",
        name: "Visa BCP",
        amount: "800.00",
        annualRatePercent: "25.00",
        remainingBalance: "4200.00",
        monthlyInterestAvoided: "16.67",
      },
    ]);
    expect(view.unallocated).toBe("0.00");
    expect(view.monthlyInterestAvoided).toBe("16.67");
    // Full input traceability: every declared debt, even unallocated ones.
    expect(view.inputs.debts.map((d) => d.id)).toEqual(["debt-hi", "debt-lo"]);
    expect(view.inputs.goals).toEqual([]);
  });

  it("skips the reserve when the savings accounts already cover the floor", async () => {
    const avoidable = avoidableWith("500.00");
    const radar = radarWith([
      flowGroup({ key: "renta", typicalAmount: "1500.00" }),
    ]);
    const debts = new FakeDebtRepository();
    debts.stored.set("debt-1", makeDebt());
    const useCase = new GetOptimizationUseCase(
      avoidable.fake,
      radar,
      debts,
      new FakeGoalRepository(),
      accountsLister([{ id: "acc-sav", name: "Fondo", currency: "PEN", kind: "savings" }]),
      activityWith({ "acc-sav": 200_000n }),
      clock(),
    );
    const view = unwrap(await useCase.execute(COMMAND));
    expect(view.inputs.emergencyFloor.need).toBe("0.00");
    expect(view.reserve.amount).toBe("0.00");
    expect(view.debtAllocations[0]?.amount).toBe("500.00");
  });

  it("ignores savings balances in other currencies for the floor (per-currency, no FX)", async () => {
    const avoidable = avoidableWith("500.00");
    const radar = radarWith([
      flowGroup({ key: "renta", typicalAmount: "1500.00" }),
    ]);
    const debts = new FakeDebtRepository();
    debts.stored.set("debt-1", makeDebt());
    const useCase = new GetOptimizationUseCase(
      avoidable.fake,
      radar,
      debts,
      new FakeGoalRepository(),
      accountsLister([
        { id: "acc-pen", name: "Fondo PEN", currency: "PEN", kind: "savings" },
        { id: "acc-usd", name: "Fondo USD", currency: "USD", kind: "savings" },
      ]),
      // USD balance 2000.00 must NOT cover the 1500.00 PEN floor; only the
      // 1000.00 PEN account counts → need 500.00, reserve=min(500,500)=500.00.
      activityWith({ "acc-pen": 100_000n, "acc-usd": 200_000n }),
      clock(),
    );
    const view = unwrap(await useCase.execute(COMMAND));
    expect(view.inputs.emergencyFloor.need).toBe("500.00");
    expect(view.reserve.amount).toBe("500.00");
    expect(view.debtAllocations).toEqual([]);
    expect(view.unallocated).toBe("0.00");
  });

  it("ignores debts declared in other currencies (per-currency, no FX)", async () => {
    const avoidable = avoidableWith("500.00");
    const radar = radarWith([]);
    const debts = new FakeDebtRepository();
    debts.stored.set(
      "debt-usd",
      makeDebt({
        id: "debt-usd",
        balance: unwrap(Money.create("100.00", "USD")),
        minInstallment: unwrap(Money.create("0.00", "USD")),
      }),
    );
    const useCase = new GetOptimizationUseCase(
      avoidable.fake,
      radar,
      debts,
      new FakeGoalRepository(),
      accountsLister([]),
      activityWith({}),
      clock(),
    );
    const view = unwrap(await useCase.execute(COMMAND));
    expect(view.inputs.debts).toEqual([]);
    expect(view.state).toBe("nothing_to_optimize");
  });
});

describe("GetOptimizationUseCase — no-debt goal fallback (S6, L4/L5)", () => {
  it("reallocates the surplus across goals earliest-deadline-first when no debts exist", async () => {
    const avoidable = avoidableWith("600.00");
    const radar = radarWith([
      flowGroup({ key: "renta", typicalAmount: "1500.00" }),
    ]);
    const goals = new FakeGoalRepository();
    goals.stored.set("goal-open", makeGoal("goal-open", "acc-g-open", "500.00", null));
    goals.stored.set(
      "goal-soon",
      makeGoal("goal-soon", "acc-g-soon", "2000.00", "2026-10-15"),
    );
    const useCase = new GetOptimizationUseCase(
      avoidable.fake,
      radar,
      new FakeDebtRepository(),
      goals,
      accountsLister([
        { id: "acc-g-soon", name: "Independencia", currency: "PEN", kind: "savings" },
        { id: "acc-g-open", name: "Fondo libre", currency: "PEN", kind: "savings" },
      ]),
      activityWith({ "acc-g-soon": 160_000n, "acc-g-open": 0n }),
      clock(),
    );
    const view = unwrap(await useCase.execute(COMMAND));
    expect(view.state).toBe("optimized");
    // Savings balance 1600.00 covers the 1500.00 floor → nothing reserved.
    expect(view.reserve.amount).toBe("0.00");
    // goal-soon gap = 2000−1600 = 400.00 at 30 days; goal-open gap 500.00
    // undated → deadline first.
    expect(view.goalAllocations).toEqual([
      {
        goalId: "goal-soon",
        name: "Goal goal-soon",
        amount: "400.00",
        gapAfter: "0.00",
        funded: true,
        daysToDeadline: 30,
      },
      {
        goalId: "goal-open",
        name: "Goal goal-open",
        amount: "200.00",
        gapAfter: "300.00",
        funded: false,
        daysToDeadline: null,
      },
    ]);
    expect(view.unallocated).toBe("0.00");
    expect(view.inputs.goals).toHaveLength(2);
  });

  it("surfaces the recoverable figure with an explicit nothing_to_optimize state when there are no debts and no goals", async () => {
    const avoidable = avoidableWith("500.00");
    const useCase = new GetOptimizationUseCase(
      avoidable.fake,
      radarWith([flowGroup({ key: "renta", typicalAmount: "1500.00" })]),
      new FakeDebtRepository(),
      new FakeGoalRepository(),
      accountsLister([]),
      activityWith({}),
      clock(),
    );
    const view = unwrap(await useCase.execute(COMMAND));
    expect(view.state).toBe("nothing_to_optimize");
    expect(view.inputs.recoverableAmount).toBe("500.00");
    expect(view.debtAllocations).toEqual([]);
    expect(view.goalAllocations).toEqual([]);
    expect(view.reserve.amount).toBe("0.00");
    expect(view.unallocated).toBe("500.00");
  });
});

describe("GetOptimizationUseCase — failure propagation", () => {
  it("propagates the avoidable-expenses period error untouched", async () => {
    const avoidable = {
      execute: async () =>
        err(new DomainError("PERIOD_INVALID", "bad period")),
    } as Pick<GetAvoidableExpensesUseCase, "execute">;
    const result = await new GetOptimizationUseCase(
      avoidable,
      radarWith([]),
      new FakeDebtRepository(),
      new FakeGoalRepository(),
      accountsLister([]),
      activityWith({}),
      clock(),
    ).execute(COMMAND);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("PERIOD_INVALID");
    }
  });

  it("propagates an invalid currency untouched", async () => {
    const result = await new GetOptimizationUseCase(
      avoidableWith("0.00").fake,
      radarWith([]),
      new FakeDebtRepository(),
      new FakeGoalRepository(),
      accountsLister([]),
      activityWith({}),
      clock(),
    ).execute({ ...COMMAND, currency: "XX" });
    expect(result.ok).toBe(false);
  });
});
