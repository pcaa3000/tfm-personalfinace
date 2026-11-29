import { describe, expect, it } from "vitest";

import {
  evaluateScenario,
  type ScenarioCategoryCutInput,
  type ScenarioEngineInput,
  type ScenarioInstallmentPlanInput,
} from "./scenario-engine.js";

/** Baseline factory — every spec tunes only what it exercises. */
function base(overrides: Partial<ScenarioEngineInput> = {}): ScenarioEngineInput {
  return {
    startMonth: "2026-10",
    horizonMonths: 3,
    startBalanceMinor: 100_000n,
    monthlyIncomeMinor: 200_000n,
    monthlyExpenseMinor: 150_000n,
    monthlyDebtMinimumMinor: 10_000n,
    floorTargetMinor: 0n,
    plans: [],
    cuts: [],
    ...overrides,
  };
}

function plan(
  overrides: Partial<ScenarioInstallmentPlanInput> = {},
): ScenarioInstallmentPlanInput {
  return {
    label: "laptop",
    amountMinor: 120_000n,
    installments: 6,
    startMonth: "2026-10",
    ...overrides,
  };
}

function cut(
  overrides: Partial<ScenarioCategoryCutInput> = {},
): ScenarioCategoryCutInput {
  return {
    category: "restaurants",
    label: "Restaurantes",
    percentUnits: 2_500,
    durationMonths: 2,
    typicalMonthMinor: 40_000n,
    cutCeilingMinor: 15_000n,
    ...overrides,
  };
}

describe("evaluateScenario (analytics-insights T8, S8)", () => {
  it("projects the untouched baseline for an empty scenario: linear net, no attributions", () => {
    const result = evaluateScenario(base({ horizonMonths: 3 }));

    // Net = 2000.00 − 1500.00 − 100.00 = +400.00/month over 1000.00.
    expect(result.months.map((month) => month.month)).toEqual([
      "2026-10",
      "2026-11",
      "2026-12",
    ]);
    expect(
      result.months.map((month) => month.baselineBalanceMinor),
    ).toEqual([140_000n, 180_000n, 220_000n]);
    for (const month of result.months) {
      expect(month.balanceMinor).toBe(month.baselineBalanceMinor);
      expect(month.deltaMinor).toBe(0n);
      expect(month.attributions).toEqual([]);
      expect(month.floorBreached).toBe(false);
      expect(month.belowZero).toBe(false);
    }
    expect(result.viable).toBe(true);
    expect(result.firstBreachedMonth).toBeNull();
  });

  it("is deterministic: identical inputs project identical months", () => {
    const input = base({ plans: [plan()], cuts: [cut()] });
    expect(evaluateScenario(input)).toEqual(evaluateScenario(input));
  });

  it("splits a plan into N monthly payments; the first absorbs the indivisible residual", () => {
    const result = evaluateScenario(
      base({
        horizonMonths: 2,
        plans: [
          plan({ amountMinor: 100_000n, installments: 3, startMonth: "2026-10" }),
        ],
      }),
    );

    const resolved = result.plans[0];
    expect(resolved?.installmentAmountMinor).toBe(33_333n);
    expect(resolved?.residualMinor).toBe(1n);
    expect(resolved?.payments).toEqual([
      { month: "2026-10", amountMinor: 33_334n, inHorizon: true },
      { month: "2026-11", amountMinor: 33_333n, inHorizon: true },
      { month: "2026-12", amountMinor: 33_333n, inHorizon: false },
    ]);
    // The schedule always sums exactly to the purchase amount.
    const total = resolved?.payments.reduce(
      (sum, payment) => sum + payment.amountMinor,
      0n,
    );
    expect(total).toBe(100_000n);
  });

  it("keeps installments scheduled beyond the horizon out of the balances, honestly flagged", () => {
    const result = evaluateScenario(
      base({
        horizonMonths: 2,
        plans: [plan({ amountMinor: 60_000n, installments: 4 })],
      }),
    );

    const resolved = result.plans[0];
    expect(
      resolved?.payments.map((payment) => payment.inHorizon),
    ).toEqual([true, true, false, false]);
    // Only the Oct/Nov installments reach the projected balances —
    // and their effect persists (cumulative −300.00 by November).
    expect(result.months[0]?.deltaMinor).toBe(-15_000n);
    expect(result.months[1]?.deltaMinor).toBe(-30_000n);
  });

  it("counts a plan that started before the projection through its remaining in-horizon installments", () => {
    const result = evaluateScenario(
      base({
        horizonMonths: 2,
        plans: [
          plan({ amountMinor: 30_000n, installments: 3, startMonth: "2026-08" }),
        ],
      }),
    );

    const resolved = result.plans[0];
    // Aug and Sep already happened — only Oct lands inside the window.
    expect(
      resolved?.payments.map((payment) => payment.inHorizon),
    ).toEqual([false, false, true]);
    expect(result.months[0]?.deltaMinor).toBe(-10_000n);
    // The paid installment persists in the balance — November keeps
    // the −100.00 cumulative deviation even with no new payment.
    expect(result.months[1]?.deltaMinor).toBe(-10_000n);
  });

  it("applies a cut for exactly its declared duration, priced at the requested percent", () => {
    const result = evaluateScenario(base({ horizonMonths: 4, cuts: [cut()] }));

    const resolved = result.cuts[0];
    // 25% of a 400.00 typical month = 100.00/month, under the 150.00 ceiling.
    expect(resolved?.requestedCutMinor).toBe(10_000n);
    expect(resolved?.appliedCutMinor).toBe(10_000n);
    expect(resolved?.clamped).toBe(false);
    expect(resolved?.appliedPercentUnits).toBe(2_500);
    expect(resolved?.activeMonths).toEqual(["2026-10", "2026-11"]);
    // Months 3 and 4 carry no NEW relief, but the saved money stays
    // saved: the cumulative +200.00 persists after the cut expires.
    expect(result.months[1]?.deltaMinor).toBe(20_000n);
    expect(result.months[2]?.deltaMinor).toBe(20_000n);
    expect(result.months[3]?.deltaMinor).toBe(20_000n);
  });

  it("clamps a cut beyond the elasticity ceiling and surfaces the clamp honestly", () => {
    const result = evaluateScenario(
      base({ cuts: [cut({ percentUnits: 5_000 })] }),
    );

    const resolved = result.cuts[0];
    // 50% of 400.00 asks for 200.00/month; the ceiling allows only 150.00.
    expect(resolved?.requestedCutMinor).toBe(20_000n);
    expect(resolved?.appliedCutMinor).toBe(15_000n);
    expect(resolved?.clamped).toBe(true);
    // 150.00/400.00 → 37.50% effective.
    expect(resolved?.appliedPercentUnits).toBe(3_750);
    expect(resolved?.ceilingMinor).toBe(15_000n);
  });

  it("clamps a cut on a rigid category to zero instead of rejecting the scenario", () => {
    const result = evaluateScenario(
      base({ cuts: [cut({ cutCeilingMinor: 0n })] }),
    );

    const resolved = result.cuts[0];
    expect(resolved?.appliedCutMinor).toBe(0n);
    expect(resolved?.appliedPercentUnits).toBe(0);
    expect(resolved?.clamped).toBe(true);
    // A zero-effect cut still appears in the honest traceability trail.
    expect(result.months[0]?.deltaMinor).toBe(0n);
  });

  it("attributes each month's delta exactly to the named inputs (linear engine — attribution is exact)", () => {
    const result = evaluateScenario(
      base({
        plans: [plan({ amountMinor: 60_000n, installments: 3 })],
        cuts: [cut()],
      }),
    );

    const october = result.months[0];
    // −200.00 installment + 100.00 cut → delta −100.00.
    expect(october?.deltaMinor).toBe(-10_000n);
    expect(october?.attributions).toEqual([
      {
        source: "installment",
        key: "laptop",
        label: "laptop",
        deltaMinor: -20_000n,
      },
      {
        source: "cut",
        key: "restaurants",
        label: "Restaurantes",
        deltaMinor: 10_000n,
      },
    ]);
    // Exactness invariant: delta = Σ contributions, every month.
    for (const month of result.months) {
      const sum = month.attributions.reduce(
        (total, entry) => total + entry.deltaMinor,
        0n,
      );
      expect(month.deltaMinor).toBe(sum);
      expect(month.balanceMinor).toBe(month.baselineBalanceMinor + sum);
    }
  });

  it("flags floor breaches and reports the first breached month (breach is strict <)", () => {
    // Flat baseline at 1000.00; a −200.00/month plan drops it to the floor.
    const result = evaluateScenario(
      base({
        startBalanceMinor: 100_000n,
        monthlyIncomeMinor: 200_000n,
        monthlyExpenseMinor: 200_000n,
        monthlyDebtMinimumMinor: 0n,
        floorTargetMinor: 80_000n,
        plans: [plan({ amountMinor: 60_000n, installments: 3 })],
      }),
    );

    // Oct 800.00 lands exactly ON the floor — not a breach.
    expect(result.months[0]?.balanceMinor).toBe(80_000n);
    expect(result.months[0]?.floorBreached).toBe(false);
    // Nov 600.00 / Dec 400.00 break it.
    expect(result.months[1]?.floorBreached).toBe(true);
    expect(result.months[2]?.floorBreached).toBe(true);
    expect(result.viable).toBe(false);
    expect(result.firstBreachedMonth).toBe("2026-11");
    expect(result.months.every((month) => !month.belowZero)).toBe(true);
  });

  it("reports below-zero balances distinctly (and always as floor breaches too)", () => {
    const result = evaluateScenario(
      base({
        startBalanceMinor: 50_000n,
        monthlyIncomeMinor: 200_000n,
        monthlyExpenseMinor: 200_000n,
        monthlyDebtMinimumMinor: 0n,
        floorTargetMinor: 20_000n,
        plans: [plan({ amountMinor: 90_000n, installments: 2 })],
      }),
    );

    // Oct 500 − 450 = 50 → above zero but already under the 200.00
    // floor; Nov 50 − 450 = −400 → below zero AND breached.
    expect(result.months[0]?.belowZero).toBe(false);
    expect(result.months[0]?.floorBreached).toBe(true);
    expect(result.months[1]?.balanceMinor).toBe(-40_000n);
    expect(result.months[1]?.belowZero).toBe(true);
    expect(result.months[1]?.floorBreached).toBe(true);
    expect(result.viable).toBe(false);
  });

  it("combines several simultaneous changes into one month-by-month outcome", () => {
    const result = evaluateScenario(
      base({
        monthlyIncomeMinor: 200_000n,
        monthlyExpenseMinor: 200_000n,
        monthlyDebtMinimumMinor: 0n,
        plans: [
          plan({ label: "tv", amountMinor: 30_000n, installments: 3 }),
          plan({ label: "phone", amountMinor: 20_000n, installments: 2 }),
        ],
        cuts: [
          cut({ category: "restaurants", label: "Restaurantes" }),
          cut({
            category: "entertainment",
            label: "Ocio",
            percentUnits: 1_000,
            durationMonths: 1,
            typicalMonthMinor: 50_000n,
            cutCeilingMinor: 10_000n,
          }),
        ],
      }),
    );

    const october = result.months[0];
    // −100 −100 +100 +50 = −50.00.
    expect(october?.deltaMinor).toBe(-5_000n);
    expect(october?.attributions).toHaveLength(4);
  });

  it("reproduces the S8 example: 12 installments breaks the floor in August; viable with −25% restaurants for 4 months", () => {
    const shared: Omit<ScenarioEngineInput, "plans" | "cuts"> = {
      startMonth: "2026-06",
      horizonMonths: 3,
      startBalanceMinor: 150_000n,
      monthlyIncomeMinor: 300_000n,
      monthlyExpenseMinor: 300_000n,
      monthlyDebtMinimumMinor: 0n,
      floorTargetMinor: 100_000n,
    };

    // "6 installments breaks the emergency fund in July".
    const six = evaluateScenario({
      ...shared,
      plans: [
        plan({ amountMinor: 240_000n, installments: 6, startMonth: "2026-06" }),
      ],
      cuts: [],
    });
    expect(six.months[0]?.floorBreached).toBe(false); // Jun: 1100.00
    expect(six.months[1]?.balanceMinor).toBe(70_000n); // Jul: 700.00
    expect(six.months[1]?.floorBreached).toBe(true);
    expect(six.firstBreachedMonth).toBe("2026-07");
    expect(six.viable).toBe(false);
    // Attribution names the plan's cumulative effect as the breach
    // driver: two installments paid by July.
    expect(six.months[1]?.attributions).toEqual([
      {
        source: "installment",
        key: "laptop",
        label: "laptop",
        deltaMinor: -80_000n,
      },
    ]);

    // 12 installments alone still breaks the floor — one month later.
    const twelve = evaluateScenario({
      ...shared,
      plans: [
        plan({ amountMinor: 240_000n, installments: 12, startMonth: "2026-06" }),
      ],
      cuts: [],
    });
    expect(twelve.firstBreachedMonth).toBe("2026-08"); // 900.00 < 1000.00
    expect(twelve.viable).toBe(false);

    // "12 IS viable if restaurants −25% for 4 months".
    const viable = evaluateScenario({
      ...shared,
      plans: [
        plan({ amountMinor: 240_000n, installments: 12, startMonth: "2026-06" }),
      ],
      cuts: [
        cut({ durationMonths: 4, typicalMonthMinor: 40_000n, cutCeilingMinor: 15_000n }),
      ],
    });
    // Aug: 1500.00 − 3×200.00 + 3×100.00 = 1200.00 — comfortably
    // above the floor.
    expect(viable.months[2]?.balanceMinor).toBe(120_000n);
    expect(viable.viable).toBe(true);
    expect(viable.firstBreachedMonth).toBeNull();
    expect(viable.months[2]?.attributions).toEqual([
      {
        source: "installment",
        key: "laptop",
        label: "laptop",
        deltaMinor: -60_000n,
      },
      {
        source: "cut",
        key: "restaurants",
        label: "Restaurantes",
        deltaMinor: 30_000n,
      },
    ]);
    // The 12-installment schedule honestly reports months past the horizon.
    expect(
      viable.plans[0]?.payments.filter((payment) => !payment.inHorizon),
    ).toHaveLength(9);
  });

  it("throws on contract violations (caller-side misuse, never a user error)", () => {
    expect(() =>
      evaluateScenario(base({ horizonMonths: 0 })),
    ).toThrowError(/horizonMonths/);
    expect(() =>
      evaluateScenario(base({ startMonth: "2026-13" })),
    ).toThrowError(/startMonth/);
    expect(() =>
      evaluateScenario(base({ plans: [plan({ installments: 0 })] })),
    ).toThrowError(/installments/);
    expect(() =>
      evaluateScenario(base({ plans: [plan({ amountMinor: 0n })] })),
    ).toThrowError(/amountMinor/);
    expect(() =>
      evaluateScenario(base({ cuts: [cut({ durationMonths: 0 })] })),
    ).toThrowError(/durationMonths/);
    expect(() =>
      evaluateScenario(base({ cuts: [cut({ percentUnits: 10_001 })] })),
    ).toThrowError(/percentUnits/);
  });
});
