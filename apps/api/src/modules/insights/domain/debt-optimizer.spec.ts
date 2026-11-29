import { describe, expect, it } from "vitest";

import {
  optimizeSavingsSurplus,
  type OptimizerDebtInput,
  type OptimizerGoalInput,
} from "./debt-optimizer.js";

function debt(
  overrides: Partial<OptimizerDebtInput> = {},
): OptimizerDebtInput {
  return {
    id: "debt-a",
    balanceMinor: 500_000n,
    annualRatePercentUnits: 2000,
    minInstallmentMinor: 0n,
    ...overrides,
  };
}

function goal(
  overrides: Partial<OptimizerGoalInput> = {},
): OptimizerGoalInput {
  return {
    id: "goal-a",
    gapMinor: 300_000n,
    daysToDeadline: null,
    ...overrides,
  };
}

describe("optimizeSavingsSurplus — debt avalanche (analytics-insights T6, S6)", () => {
  it("allocates the whole surplus to the higher-rate debt — optimal for the stated constraints", () => {
    const plan = optimizeSavingsSurplus({
      surplusMinor: 100_000n,
      floorNeedMinor: 0n,
      debts: [
        debt({ id: "debt-low", annualRatePercentUnits: 500 }),
        debt({
          id: "debt-high",
          balanceMinor: 200_000n,
          annualRatePercentUnits: 2500,
        }),
      ],
      goals: [],
    });
    expect(plan.mode).toBe("debts");
    expect(plan.debtAllocations).toEqual([
      {
        debtId: "debt-high",
        amountMinor: 100_000n,
        annualRatePercentUnits: 2500,
        remainingBalanceMinor: 100_000n,
        monthlyInterestAvoidedMinor: 2083n, // 100000·2500/(12·10000), half-up
      },
    ]);
    expect(plan.unallocatedMinor).toBe(0n);
    expect(plan.monthlyInterestAvoidedMinor).toBe(2083n);
  });

  it("rolls the remainder to the next-rate debt once the headroom is exhausted", () => {
    const plan = optimizeSavingsSurplus({
      surplusMinor: 300_000n,
      floorNeedMinor: 0n,
      debts: [
        debt({
          id: "debt-high",
          balanceMinor: 100_000n,
          annualRatePercentUnits: 2500,
        }),
        debt({
          id: "debt-low",
          balanceMinor: 900_000n,
          annualRatePercentUnits: 500,
        }),
      ],
      goals: [],
    });
    expect(plan.debtAllocations.map((a) => a.debtId)).toEqual([
      "debt-high",
      "debt-low",
    ]);
    expect(plan.debtAllocations[0]?.amountMinor).toBe(100_000n);
    expect(plan.debtAllocations[1]?.amountMinor).toBe(200_000n);
    expect(plan.debtAllocations[1]?.remainingBalanceMinor).toBe(700_000n);
  });

  it("breaks rate ties deterministically by id ascending", () => {
    const plan = optimizeSavingsSurplus({
      surplusMinor: 10_000n,
      floorNeedMinor: 0n,
      debts: [
        debt({ id: "debt-b", annualRatePercentUnits: 2000 }),
        debt({ id: "debt-a", annualRatePercentUnits: 2000 }),
      ],
      goals: [],
    });
    expect(plan.debtAllocations[0]?.debtId).toBe("debt-a");
  });

  it("treats the minimum installment as already covering balance minus headroom — a debt retires on its minimum", () => {
    const plan = optimizeSavingsSurplus({
      surplusMinor: 50_000n,
      floorNeedMinor: 0n,
      debts: [
        debt({ id: "debt-paid", balanceMinor: 5_000n, minInstallmentMinor: 8_000n }),
        debt({ id: "debt-open", balanceMinor: 90_000n, minInstallmentMinor: 0n }),
      ],
      goals: [],
    });
    // balance 5_000 <= minInstallment 8_000 → headroom 0 → no line.
    expect(plan.debtAllocations.map((a) => a.debtId)).toEqual(["debt-open"]);
    expect(plan.debtAllocations[0]?.amountMinor).toBe(50_000n);
  });

  it("caps the extra payment at balance minus minimum installment", () => {
    const plan = optimizeSavingsSurplus({
      surplusMinor: 50_000n,
      floorNeedMinor: 0n,
      debts: [
        debt({ id: "debt-cap", balanceMinor: 10_000n, minInstallmentMinor: 4_000n }),
      ],
      goals: [],
    });
    expect(plan.debtAllocations).toEqual([
      {
        debtId: "debt-cap",
        amountMinor: 6_000n,
        annualRatePercentUnits: 2000,
        remainingBalanceMinor: 0n,
        monthlyInterestAvoidedMinor: 100n, // 6000·2000/120000
      },
    ]);
    expect(plan.unallocatedMinor).toBe(44_000n);
  });

  it("funds the emergency floor before any debt (floor binding)", () => {
    const plan = optimizeSavingsSurplus({
      surplusMinor: 40_000n,
      floorNeedMinor: 100_000n,
      debts: [debt({ id: "debt-high", annualRatePercentUnits: 9900 })],
      goals: [],
    });
    expect(plan.reserveMinor).toBe(40_000n);
    expect(plan.debtAllocations).toEqual([]);
    expect(plan.unallocatedMinor).toBe(0n);
  });

  it("funds a partial floor, then avalanches the rest", () => {
    const plan = optimizeSavingsSurplus({
      surplusMinor: 50_000n,
      floorNeedMinor: 30_000n,
      debts: [debt({ id: "debt-a", balanceMinor: 500_000n })],
      goals: [],
    });
    expect(plan.reserveMinor).toBe(30_000n);
    expect(plan.debtAllocations[0]?.amountMinor).toBe(20_000n);
  });

  it("reports the surplus honestly when nothing can absorb it", () => {
    const plan = optimizeSavingsSurplus({
      surplusMinor: 10_000n,
      floorNeedMinor: 0n,
      debts: [debt({ id: "debt-paid", balanceMinor: 1_000n, minInstallmentMinor: 5_000n })],
      goals: [],
    });
    expect(plan.debtAllocations).toEqual([]);
    expect(plan.unallocatedMinor).toBe(10_000n);
  });
});

describe("optimizeSavingsSurplus — no-debt goal fallback (S6, L4/L5)", () => {
  it("funds goals earliest-deadline-first and caps each at its gap", () => {
    const plan = optimizeSavingsSurplus({
      surplusMinor: 60_000n,
      floorNeedMinor: 0n,
      debts: [],
      goals: [
        goal({ id: "goal-late", gapMinor: 50_000n, daysToDeadline: 90 }),
        goal({ id: "goal-soon", gapMinor: 40_000n, daysToDeadline: 30 }),
        goal({ id: "goal-open", gapMinor: 10_000n, daysToDeadline: null }),
      ],
    });
    expect(plan.mode).toBe("goals");
    expect(plan.goalAllocations.map((a) => a.goalId)).toEqual([
      "goal-soon",
      "goal-late",
    ]);
    expect(plan.goalAllocations[0]).toMatchObject({
      amountMinor: 40_000n,
      gapAfterMinor: 0n,
      funded: true,
      daysToDeadline: 30,
    });
    expect(plan.goalAllocations[1]).toMatchObject({
      amountMinor: 20_000n,
      gapAfterMinor: 30_000n,
      funded: false,
    });
    // The open-ended goal got nothing — it never beats a deadline.
    expect(plan.unallocatedMinor).toBe(0n);
  });

  it("orders undated goals after dated ones and skips funded goals", () => {
    const plan = optimizeSavingsSurplus({
      surplusMinor: 10_000n,
      floorNeedMinor: 0n,
      debts: [],
      goals: [
        goal({ id: "goal-open", gapMinor: 90_000n, daysToDeadline: null }),
        goal({ id: "goal-funded", gapMinor: 0n, daysToDeadline: 5 }),
        goal({ id: "goal-soon", gapMinor: 8_000n, daysToDeadline: 5 }),
      ],
    });
    expect(plan.goalAllocations.map((a) => a.goalId)).toEqual([
      "goal-soon",
      "goal-open",
    ]);
    expect(plan.goalAllocations[0]?.amountMinor).toBe(8_000n);
    expect(plan.goalAllocations[1]?.amountMinor).toBe(2_000n);
  });

  it("keeps the floor ahead of goals too", () => {
    const plan = optimizeSavingsSurplus({
      surplusMinor: 30_000n,
      floorNeedMinor: 30_000n,
      debts: [],
      goals: [goal({ id: "goal-a", gapMinor: 50_000n })],
    });
    expect(plan.reserveMinor).toBe(30_000n);
    expect(plan.goalAllocations).toEqual([]);
  });
});

describe("optimizeSavingsSurplus — nothing to optimize (S6, L4/L5)", () => {
  it("with neither debts nor goals returns the surplus unallocated in mode empty", () => {
    const plan = optimizeSavingsSurplus({
      surplusMinor: 70_000n,
      floorNeedMinor: 10_000n,
      debts: [],
      goals: [],
    });
    expect(plan.mode).toBe("empty");
    expect(plan.reserveMinor).toBe(0n);
    expect(plan.allocatedMinor).toBe(0n);
    expect(plan.unallocatedMinor).toBe(70_000n);
  });

  it("throws on negative inputs", () => {
    expect(() =>
      optimizeSavingsSurplus({
        surplusMinor: -1n,
        floorNeedMinor: 0n,
        debts: [],
        goals: [],
      }),
    ).toThrow();
    expect(() =>
      optimizeSavingsSurplus({
        surplusMinor: 1n,
        floorNeedMinor: -1n,
        debts: [],
        goals: [],
      }),
    ).toThrow();
  });
});
