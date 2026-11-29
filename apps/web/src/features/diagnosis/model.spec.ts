import { describe, expect, it } from "vitest";

import {
  deriveDiagnosisViewModel,
  DIAGNOSIS_SCORE_BANDS,
  DIAGNOSIS_SCORE_WEIGHTS,
  DEBT_CRITICAL_LIMIT_PERCENT,
  DEBT_PRUDENT_LIMIT_PERCENT,
  LIQUIDITY_TARGET_MONTHS,
  SAVINGS_RATE_TARGET_PERCENT,
  VARIABLE_EXPENSE_HEALTHY_SHARE_PERCENT,
  VARIABLE_EXPENSE_HIGH_SHARE_PERCENT,
  ready,
  type DiagnosisDerivationInput,
} from "./model";

const period = {
  from: "2026-11-01",
  to: "2026-11-30",
  currency: "PEN",
  periodStatus: "provisional" as const,
};

function monthlySavingsPositive() {
  return {
    period,
    income: "5000.00",
    expense: "3600.00",
    saved: "1400.00",
    observedRate: "28.00",
    note: null,
    deficit: null,
  };
}

function optimizationPositive() {
  return {
    currency: "PEN",
    state: "optimized" as const,
    inputs: {
      recoverableAmount: "250.00",
      period,
      emergencyFloor: {
        target: "1500.00",
        savingsBalance: "2700.00",
        need: "0.00",
      },
      debts: [
        {
          id: "debt-1",
          name: "Préstamo",
          kind: "personal",
          currency: "PEN",
          balance: "5000.00",
          annualRatePercent: "24.00",
          minInstallment: "1100.00",
          headroom: "3900.00",
        },
      ],
      goals: [],
    },
    reserve: { amount: "0.00" },
    debtAllocations: [
      {
        debtId: "debt-1",
        name: "Préstamo",
        amount: "200.00",
        annualRatePercent: "24.00",
        remainingBalance: "4800.00",
        monthlyInterestAvoided: "4.00",
      },
    ],
    goalAllocations: [],
    unallocated: "50.00",
    monthlyInterestAvoided: "4.00",
  };
}

function expensesPositive() {
  return {
    period,
    totalExpenses: "3600.00",
    natureTotals: {
      essential: "2500.00",
      discretionary: "900.00",
      obligation: "200.00",
    },
    categories: [
      {
        categoryId: "cat-home",
        key: "home",
        label: "Hogar",
        nature: "essential",
        total: "1800.00",
        percentOfExpenses: 50,
        transactionCount: 4,
      },
      {
        categoryId: "cat-fun",
        key: "leisure",
        label: "Ocio",
        nature: "discretionary",
        total: "900.00",
        percentOfExpenses: 25,
        transactionCount: 6,
      },
    ],
  };
}

function forecastPositive() {
  return {
    cached: false,
    forecast: {
      currency: "PEN",
      snapshotDate: "2026-11-15",
      horizonDays: 30,
      seed: 7,
      trajectories: 1000,
      lastTxHash: "hash",
      window: { from: "2026-11-16", to: "2026-12-15" },
      lookbackMonths: 12,
      startBalance: "4200.00",
      groups: [],
      fixedProjections: [],
      variableGroups: [],
      days: [
        {
          date: "2026-11-16",
          p20: "4100.00",
          p50: "4200.00",
          p90: "4300.00",
          income: { p20: "90.00", p50: "120.00", p90: "150.00" },
          expense: { p20: "40.00", p50: "60.00", p90: "80.00" },
        },
        {
          date: "2026-11-30",
          p20: "3950.00",
          p50: "4100.00",
          p90: "4400.00",
          income: { p20: "1900.00", p50: "2300.00", p90: "2700.00" },
          expense: { p20: "1400.00", p50: "1700.00", p90: "2000.00" },
        },
        {
          date: "2026-12-15",
          p20: "3800.00",
          p50: "4100.00",
          p90: "4500.00",
          income: { p20: "4000.00", p50: "4800.00", p90: "5600.00" },
          expense: { p20: "3000.00", p50: "3600.00", p90: "4200.00" },
        },
      ],
      negativeTrajectories: 100,
      probabilityBelowZero: "0.1000",
      zeroCrossing: null,
    },
  };
}

function weeklyCashFlowPositive() {
  return {
    period,
    weeks: [
      {
        from: "2026-11-01",
        to: "2026-11-01",
        income: "300.00",
        expense: "100.00",
        netFlow: "200.00",
        isPartial: true,
      },
      {
        from: "2026-11-02",
        to: "2026-11-08",
        income: "1200.00",
        expense: "800.00",
        netFlow: "400.00",
        isPartial: false,
      },
      {
        from: "2026-11-09",
        to: "2026-11-15",
        income: "0.00",
        expense: "650.00",
        netFlow: "-650.00",
        isPartial: false,
      },
      {
        from: "2026-11-16",
        to: "2026-11-22",
        income: "1300.00",
        expense: "700.00",
        netFlow: "600.00",
        isPartial: false,
      },
      {
        from: "2026-11-23",
        to: "2026-11-29",
        income: "1250.00",
        expense: "750.00",
        netFlow: "500.00",
        isPartial: false,
      },
      {
        from: "2026-11-30",
        to: "2026-11-30",
        income: "950.00",
        expense: "500.00",
        netFlow: "450.00",
        isPartial: true,
      },
    ],
  };
}

function budgetSummaryPositive() {
  return {
    currencies: [
      {
        currency: "PEN",
        totals: {
          income: { monthly: "5200.00", annual: "62400.00" },
          expense: { monthly: "4000.00", annual: "48000.00" },
          saving: { monthly: "500.00", annual: "6000.00" },
          debt: { monthly: "1100.00", annual: "13200.00" },
        },
      },
      {
        currency: "USD",
        totals: {
          income: { monthly: "1000.00", annual: "12000.00" },
          expense: { monthly: "900.00", annual: "10800.00" },
          saving: { monthly: "0.00", annual: "0.00" },
          debt: { monthly: "0.00", annual: "0.00" },
        },
      },
    ],
  };
}

function positiveInput(): DiagnosisDerivationInput {
  return {
    currency: "PEN",
    monthlySavings: ready(monthlySavingsPositive()),
    budgetSummary: ready(budgetSummaryPositive()),
    weeklyCashFlow: ready(weeklyCashFlowPositive()),
    cashFlow: ready({
      period,
      accounts: [
        {
          accountId: "acc-1",
          name: "BCP",
          kind: "bank",
          income: "5000.00",
          expense: "3600.00",
          transfersIn: "0.00",
          transfersOut: "0.00",
          netFlow: "1400.00",
          closingBalance: "2400.00",
        },
      ],
    }),
    balance: ready([
      {
        currency: "PEN",
        initialBalance: "1000.00",
        income: "9000.00",
        expenses: "5800.00",
        net: "3200.00",
        balance: "4200.00",
      },
      {
        currency: "USD",
        initialBalance: "999.00",
        income: "0.00",
        expenses: "0.00",
        net: "0.00",
        balance: "999.00",
      },
    ]),
    expensesByCategory: ready(expensesPositive()),
    forecast: ready(forecastPositive()),
    optimization: ready(optimizationPositive()),
    avoidableExpenses: ready({
      period,
      totalDiscretionary: "900.00",
      potentialSavings: "250.00",
      groups: [
        {
          detectors: ["ant" as const],
          groupKind: "merchant" as const,
          key: "cafe",
          label: "Café",
          operationCount: 8,
          total: "250.00",
          average: "31.25",
          percentOfDiscretionary: 27.78,
          confidence: "high" as const,
          transactionIds: ["tx-1", "tx-2"],
        },
      ],
    }),
    savingsSummary: ready({
      currency: "PEN",
      targetPercent: 20,
      accounts: [],
      excludedAccounts: [],
      recommendation: {
        recommendedPercent: 20,
        recommendedMinor: "100000",
        basis: "reference" as const,
        monthsWithData: 4,
      },
    }),
    goals: ready([
      {
        id: "goal-pen",
        name: "Fondo",
        accountId: "acc-save",
        accountName: "Ahorros",
        currency: "PEN",
        target: "4500.00",
        deadline: null,
        progress: "2700.00",
        remaining: "1800.00",
        progressPercent: 60,
        reached: false,
      },
      {
        id: "goal-usd",
        name: "USD goal",
        accountId: "acc-usd",
        accountName: "Dólares",
        currency: "USD",
        target: "100.00",
        deadline: null,
        progress: "20.00",
        remaining: "80.00",
        progressPercent: 20,
        reached: false,
      },
    ]),
    recurringFlows: ready({
      currency: "PEN",
      window: { from: "2025-12-01", to: "2026-11-30" },
      lookbackMonths: 12,
      groups: [],
    }),
    anomalies: ready({
      currency: "PEN",
      window: { from: "2025-12-01", to: "2026-11-30" },
      lookbackMonths: 12,
      anomalies: [
        {
          type: "duplicate_charge" as const,
          groupKind: "merchant" as const,
          key: "cafe",
          label: "Café",
          severity: "high" as const,
          amount: "25.00",
          occurrences: 2,
          firstTransactionId: "tx-1",
          firstDate: "2026-11-03",
          secondTransactionId: "tx-2",
          secondDate: "2026-11-03",
          lastTransactionId: "tx-2",
          lastDate: "2026-11-03",
          daysApart: 0,
          categoryId: "cat-food",
          categoryLabel: "Alimentación",
          transactionIds: ["tx-1", "tx-2"],
        },
      ],
    }),
  };
}

describe("diagnosis score constants (financial-diagnosis T2, S14)", () => {
  it("sums the six transparent weights to exactly 100 and keeps the dominant factors at 75", () => {
    const values = Object.values(DIAGNOSIS_SCORE_WEIGHTS);
    expect(values).toHaveLength(6);
    expect(values.reduce((sum, weight) => sum + weight, 0)).toBe(100);
    expect(
      DIAGNOSIS_SCORE_WEIGHTS.liquidity +
        DIAGNOSIS_SCORE_WEIGHTS.debt +
        DIAGNOSIS_SCORE_WEIGHTS.savingsRate +
        DIAGNOSIS_SCORE_WEIGHTS.budgetDiscipline,
    ).toBe(75);
    expect(DIAGNOSIS_SCORE_WEIGHTS).toEqual({
      netFlow: 15,
      liquidity: 20,
      variableExpenses: 10,
      debt: 20,
      savingsRate: 20,
      budgetDiscipline: 15,
    });
  });

  it("documents the qualitative bands and policy thresholds used by the weighted model", () => {
    expect(DIAGNOSIS_SCORE_BANDS).toEqual([
      { key: "risk", min: 0, max: 49 },
      { key: "fragile", min: 50, max: 69 },
      { key: "good", min: 70, max: 84 },
      { key: "solid", min: 85, max: 100 },
    ]);
    expect(LIQUIDITY_TARGET_MONTHS).toBe(3);
    expect(DEBT_PRUDENT_LIMIT_PERCENT).toBe(30);
    expect(DEBT_CRITICAL_LIMIT_PERCENT).toBe(60);
    expect(SAVINGS_RATE_TARGET_PERCENT).toBe(20);
    expect(VARIABLE_EXPENSE_HEALTHY_SHARE_PERCENT).toBe(30);
    expect(VARIABLE_EXPENSE_HIGH_SHARE_PERCENT).toBe(60);
  });
});

describe("deriveDiagnosisViewModel positive derivation (financial-diagnosis T2, S13-S15-S17)", () => {
  it("derives the currency-scoped indicators, complete weighted score, scenarios, alerts and actions from real endpoint shapes", () => {
    const model = deriveDiagnosisViewModel(positiveInput());

    expect(model.lifecycle).toBe("ready");
    expect(model.currency).toBe("PEN");
    expect(model.balance).toEqual({
      availability: "available",
      amount: "4200.00",
      source: "balance",
    });

    expect(model.indicators.netFlow).toMatchObject({
      availability: "available",
      value: "1400.00",
      unit: "currency",
      score: 100,
      weight: 15,
    });
    expect(model.indicators.liquidity).toMatchObject({
      availability: "available",
      value: "1.80",
      unit: "months",
      score: 60,
      weight: 20,
    });
    expect(model.indicators.variableExpenses).toMatchObject({
      availability: "available",
      value: "25.00",
      unit: "percent",
      score: 100,
      weight: 10,
    });
    expect(model.indicators.debt).toMatchObject({
      availability: "available",
      value: "22.00",
      unit: "percent",
      score: 78,
      weight: 20,
    });
    expect(model.indicators.savingsRate).toMatchObject({
      availability: "available",
      value: "28.00",
      unit: "percent",
      score: 100,
      weight: 20,
    });
    // financial-diagnosis T21 (S27): the budget-discipline indicator is
    // derived from the real budgets summary vs the real confirmed expense
    // of the evaluated period — 3600.00 actual vs 4000.00 budgeted is
    // exactly 90.00% consumed, at or under budget, so the score is 100.
    expect(model.indicators.budgetDiscipline).toMatchObject({
      availability: "available",
      value: "90.00",
      unit: "percent",
      score: 100,
      weight: 15,
    });
    expect(model.indicators.budgetDiscipline.evidence).toEqual({
      budgetedMonthlyExpense: "4000.00",
      actualExpense: "3600.00",
      percentConsumed: "90.00",
    });

    expect(model.score).toEqual({
      value: 88,
      band: "solid",
      availability: "complete",
      coveredWeight: 100,
      missingIndicators: [],
    });
    expect(model.sufficiency).toBe("complete");

    expect(model.scenarios.availability).toBe("available");
    expect(model.distribution).toMatchObject({
      availability: "available",
      totalExpenses: "3600.00",
    });
    expect(model.cashFlowDrivers).toEqual({
      availability: "available",
      reason: null,
      income: weeklyCashFlowPositive().weeks.map((week) => ({
        from: week.from,
        to: week.to,
        isPartial: week.isPartial,
        amount: week.income,
      })),
      expense: weeklyCashFlowPositive().weeks.map((week) => ({
        from: week.from,
        to: week.to,
        isPartial: week.isPartial,
        amount: week.expense,
      })),
    });

    expect(model.alerts).toEqual([
      expect.objectContaining({
        source: "anomaly",
        type: "duplicate_charge",
        severity: "critical",
        amount: "25.00",
      }),
    ]);
    expect(model.actions.map((action) => action.id)).toEqual([
      "avoidable-expense:merchant:cafe",
      "debt-interest:debt-1",
    ]);
    expect(model.actions[0]).toMatchObject({
      kind: "avoidable_expense",
      objectKind: "merchant",
      objectLabel: "Café",
      horizon: "this_month",
      monthlySavings: "250.00",
    });
    expect(model.actions[1]).toMatchObject({
      kind: "debt_interest",
      objectKind: "debt",
      objectLabel: "Préstamo",
      horizon: "this_month",
      monthlySavings: "4.00",
    });
  });

  it("keeps PEN scoped and never consolidates or converts USD inputs", () => {
    const model = deriveDiagnosisViewModel(positiveInput());

    expect(model.balance.amount).toBe("4200.00");
    expect(model.balance.amount).not.toBe("5199.00");
    expect(model.savings.goals.map((goal) => goal.id)).toEqual(["goal-pen"]);
    expect(model.currencyMismatches).toEqual([]);
  });
});

describe("deriveDiagnosisViewModel insufficient and unavailable inputs (S15)", () => {
  it("marks savings and debt ratios insufficient when income is missing instead of dividing or fabricating", () => {
    const input: DiagnosisDerivationInput = {
      ...positiveInput(),
      monthlySavings: ready({
        ...monthlySavingsPositive(),
        income: "0.00",
        expense: "100.00",
        saved: "-100.00",
        observedRate: null,
        note: "no_income",
        deficit: "100.00",
      }),
    };

    const model = deriveDiagnosisViewModel(input);

    expect(model.indicators.netFlow).toMatchObject({
      availability: "available",
      value: "-100.00",
      score: 0,
    });
    expect(model.indicators.savingsRate).toMatchObject({
      availability: "insufficient",
      reason: "no_income",
      value: null,
      score: null,
    });
    expect(model.indicators.debt).toMatchObject({
      availability: "insufficient",
      reason: "no_income",
      value: null,
      score: null,
    });
    // T21 (S27): with the budget discipline evidence-backed the covered
    // weight reaches 60 even without income, so the score is honestly
    // partial over exactly the covered indicators — never a fabricated
    // zero for the missing ones.
    expect(model.score).toMatchObject({
      value: 62,
      band: "fragile",
      availability: "partial",
      coveredWeight: 60,
    });
  });

  it("marks liquidity/debt and scenarios unavailable when optimization or forecast are missing", () => {
    const {
      optimization: _optimization,
      forecast: _forecast,
      ...input
    } = positiveInput();

    const model = deriveDiagnosisViewModel(input);

    expect(model.indicators.liquidity).toMatchObject({
      availability: "insufficient",
      reason: "missing_optimization",
    });
    expect(model.indicators.debt).toMatchObject({
      availability: "insufficient",
      reason: "missing_optimization",
    });
    expect(model.scenarios).toMatchObject({
      availability: "insufficient",
      reason: "missing_forecast",
      items: [],
    });
    // T21 (S27): with the budget discipline evidence-backed the covered
    // weight reaches 60, so the score is honestly partial instead of
    // insufficient — every covered indicator scores 100 here.
    expect(model.score).toMatchObject({
      value: 100,
      availability: "partial",
      coveredWeight: 60,
    });
  });

  it("rejects mismatched-currency endpoint payloads instead of mixing them", () => {
    const input: DiagnosisDerivationInput = {
      ...positiveInput(),
      monthlySavings: ready({
        ...monthlySavingsPositive(),
        period: { ...period, currency: "USD" },
      }),
      forecast: ready({
        ...forecastPositive(),
        forecast: { ...forecastPositive().forecast, currency: "USD" },
      }),
      savingsSummary: ready({
        currency: "USD",
        targetPercent: 20,
        accounts: [],
        excludedAccounts: [],
        recommendation: {
          recommendedPercent: 20,
          recommendedMinor: "100000",
          basis: "reference" as const,
          monthsWithData: 4,
        },
      }),
    };

    const model = deriveDiagnosisViewModel(input);

    expect(model.currencyMismatches).toEqual([
      "monthlySavings",
      "forecast",
      "savingsSummary",
    ]);
    expect(model.indicators.netFlow.availability).toBe("insufficient");
    expect(model.scenarios).toMatchObject({
      availability: "insufficient",
      reason: "currency_mismatch",
    });
    expect(model.savings.availability).toBe("insufficient");
  });

  it("keeps distribution empty/insufficient explicit when the category report has no usable rows", () => {
    const input: DiagnosisDerivationInput = {
      ...positiveInput(),
      expensesByCategory: ready({
        period,
        totalExpenses: "0.00",
        natureTotals: {
          essential: "0.00",
          discretionary: "0.00",
          obligation: "0.00",
        },
        categories: [],
      }),
    };

    const model = deriveDiagnosisViewModel(input);

    expect(model.distribution).toEqual({
      availability: "empty",
      totalExpenses: "0.00",
      categories: [],
    });
    expect(model.indicators.variableExpenses).toMatchObject({
      availability: "insufficient",
      reason: "no_expenses",
    });
  });
});

describe("deriveDiagnosisViewModel scenario bands (S15/S16)", () => {
  it("maps optimal=p90, medium=p50 and bad=p20 day by day without reversing or inventing bands", () => {
    const model = deriveDiagnosisViewModel(positiveInput());

    expect(model.scenarios.items.map((scenario) => [scenario.key, scenario.sourceBand])).toEqual([
      ["optimal", "p90"],
      ["medium", "p50"],
      ["bad", "p20"],
    ]);
    expect(model.scenarios.items[0]).toMatchObject({
      finalBalance: "4500.00",
      points: [
        { date: "2026-11-16", balance: "4300.00" },
        { date: "2026-11-30", balance: "4400.00" },
        { date: "2026-12-15", balance: "4500.00" },
      ],
    });
    expect(model.scenarios.items[1]?.finalBalance).toBe("4100.00");
    expect(model.scenarios.items[2]?.finalBalance).toBe("3800.00");
  });

  it("derives the 30-day scenario income/expense projections from the additive percentile bands (financial-diagnosis T21, S28)", () => {
    const model = deriveDiagnosisViewModel(positiveInput());

    if (model.scenarios.availability !== "available") {
      throw new Error("scenarios should be available");
    }
    // optimal = income p90 / expense p20 at the final sliced 30-day point;
    // medium = p50/p50; bad = income p20 / expense p90 — marginal bands,
    // never reversed, never fabricated.
    const projections = model.scenarios.items.map((scenario) => [
      scenario.key,
      scenario.projectedIncome,
      scenario.projectedExpense,
      scenario.cashFlowProjectionAvailability,
    ]);
    expect(projections).toEqual([
      ["optimal", "5600.00", "3000.00", "available"],
      ["medium", "4800.00", "3600.00", "available"],
      ["bad", "4000.00", "4200.00", "available"],
    ]);
  });

  it("marks scenarios insufficient when the forecast has no days", () => {
    const input: DiagnosisDerivationInput = {
      ...positiveInput(),
      forecast: ready({
        ...forecastPositive(),
        forecast: { ...forecastPositive().forecast, days: [] },
      }),
    };

    const model = deriveDiagnosisViewModel(input);

    expect(model.scenarios).toEqual({
      availability: "insufficient",
      reason: "empty_forecast",
      items: [],
    });
  });
});

describe("deriveDiagnosisViewModel scenario cash-flow projections (financial-diagnosis T21, S15/S28)", () => {
  it("keeps the balance scenarios available but marks the per-scenario cash-flow projection insufficient when the additive income/expense bands are absent", () => {
    const base = forecastPositive();
    const daysWithoutBands = base.forecast.days.map((day) => {
      const { income: _income, expense: _expense, ...balanceOnly } = day;
      return balanceOnly;
    });
    const model = deriveDiagnosisViewModel({
      ...positiveInput(),
      forecast: ready({
        ...base,
        // The wire payload is untrusted: a backend without the additive
        // contract must degrade honestly even when the static type
        // claims the bands (mirrors the weekly-series pattern).
        forecast: { ...base.forecast, days: daysWithoutBands } as never,
      }),
    });

    if (model.scenarios.availability !== "available") {
      throw new Error("balance scenarios should stay available");
    }
    for (const scenario of model.scenarios.items) {
      expect(scenario.cashFlowProjectionAvailability).toBe("insufficient");
      expect(scenario.cashFlowProjectionReason).toBe(
        "missing_projection_bands",
      );
      expect(scenario.projectedIncome).toBeNull();
      expect(scenario.projectedExpense).toBeNull();
    }
    // The balance lines themselves are unaffected.
    expect(model.scenarios.items[0]?.finalBalance).toBe("4500.00");
  });

  it("invalidates only the scenario whose own needed percentile is negative or unparseable, never the others", () => {
    const base = forecastPositive();
    const days = base.forecast.days.map((day, index) =>
      index === base.forecast.days.length - 1
        ? {
            ...day,
            income: { ...day.income, p90: "-5.00" },
            expense: { ...day.expense, p50: "not-a-decimal" },
          }
        : day,
    );
    const model = deriveDiagnosisViewModel({
      ...positiveInput(),
      forecast: ready({
        ...base,
        forecast: { ...base.forecast, days },
      }),
    });

    if (model.scenarios.availability !== "available") {
      throw new Error("scenarios should be available");
    }
    // optimal needs income.p90 (negative → invalid); medium needs
    // expense.p50 (unparseable → invalid); bad needs income.p20 and
    // expense.p90, both valid — it stays available.
    const byKey = Object.fromEntries(
      model.scenarios.items.map((scenario) => [scenario.key, scenario]),
    );
    expect(byKey["optimal"]).toMatchObject({
      cashFlowProjectionAvailability: "insufficient",
      cashFlowProjectionReason: "invalid_projection_bands",
      projectedIncome: null,
      projectedExpense: null,
    });
    expect(byKey["medium"]).toMatchObject({
      cashFlowProjectionAvailability: "insufficient",
      cashFlowProjectionReason: "invalid_projection_bands",
    });
    expect(byKey["bad"]).toMatchObject({
      cashFlowProjectionAvailability: "available",
      cashFlowProjectionReason: null,
      projectedIncome: "4000.00",
      projectedExpense: "4200.00",
    });
  });

  it("validates band values only at the final sliced 30-day point, never at intermediate days", () => {
    const base = forecastPositive();
    const days = base.forecast.days.map((day, index) =>
      index === 0
        ? {
            ...day,
            income: { p20: "garbage", p50: "garbage", p90: "garbage" },
            expense: { p20: "garbage", p50: "garbage", p90: "garbage" },
          }
        : day,
    );
    const model = deriveDiagnosisViewModel({
      ...positiveInput(),
      forecast: ready({
        ...base,
        forecast: { ...base.forecast, days },
      }),
    });

    if (model.scenarios.availability !== "available") {
      throw new Error("scenarios should be available");
    }
    for (const scenario of model.scenarios.items) {
      expect(scenario.cashFlowProjectionAvailability).toBe("available");
    }
  });
});

describe("deriveDiagnosisViewModel budget discipline (financial-diagnosis T21, S27)", () => {
  function inputWithBudget(args: {
    readonly budgetedMonthly?: string;
    readonly actualExpense?: string;
    readonly summaryCurrencies?: readonly {
      readonly currency: string;
      readonly expenseMonthly: string;
    }[];
  }): DiagnosisDerivationInput {
    const currencies =
      args.summaryCurrencies ??
      (args.budgetedMonthly === undefined
        ? []
        : [{ currency: "PEN", expenseMonthly: args.budgetedMonthly }]);
    return {
      ...positiveInput(),
      budgetSummary: ready({
        currencies: currencies.map((entry) => ({
          currency: entry.currency,
          totals: {
            income: { monthly: "0.00", annual: "0.00" },
            expense: {
              monthly: entry.expenseMonthly,
              annual: "0.00",
            },
            saving: { monthly: "0.00", annual: "0.00" },
            debt: { monthly: "0.00", annual: "0.00" },
          },
        })),
      }),
      expensesByCategory: ready({
        ...expensesPositive(),
        totalExpenses: args.actualExpense ?? "3600.00",
      }),
    };
  }

  it("scores 100 when the real expense is exactly the budgeted monthly total", () => {
    const model = deriveDiagnosisViewModel(
      inputWithBudget({ budgetedMonthly: "3600.00", actualExpense: "3600.00" }),
    );

    expect(model.indicators.budgetDiscipline).toMatchObject({
      availability: "available",
      score: 100,
      state: "ok",
      value: "100.00",
      unit: "percent",
    });
    expect(model.indicators.budgetDiscipline.evidence).toEqual({
      budgetedMonthlyExpense: "3600.00",
      actualExpense: "3600.00",
      percentConsumed: "100.00",
    });
  });

  it("decreases the score linearly to 0 at exactly double the budget, with exact decimal arithmetic", () => {
    // 150% consumed → exactly half-way between budget and double → 50.
    const halfway = deriveDiagnosisViewModel(
      inputWithBudget({ budgetedMonthly: "2400.00", actualExpense: "3600.00" }),
    );
    expect(halfway.indicators.budgetDiscipline).toMatchObject({
      score: 50,
      state: "warn",
      value: "150.00",
    });

    // Exactly double → 0.
    const double = deriveDiagnosisViewModel(
      inputWithBudget({ budgetedMonthly: "1800.00", actualExpense: "3600.00" }),
    );
    expect(double.indicators.budgetDiscipline).toMatchObject({
      score: 0,
      state: "bad",
      value: "200.00",
    });

    // Beyond double stays 0 — never negative.
    const beyond = deriveDiagnosisViewModel(
      inputWithBudget({ budgetedMonthly: "1500.00", actualExpense: "3600.00" }),
    );
    expect(beyond.indicators.budgetDiscipline).toMatchObject({
      score: 0,
      state: "bad",
      value: "240.00",
    });
  });

  it("keeps score 100 for any expense at or under budget, including zero expense", () => {
    const model = deriveDiagnosisViewModel(
      inputWithBudget({ budgetedMonthly: "4000.00", actualExpense: "0.00" }),
    );

    expect(model.indicators.budgetDiscipline).toMatchObject({
      availability: "available",
      score: 100,
      value: "0.00",
    });
  });

  it("marks the indicator insufficient with an honest reason when the summary source is missing, loading or in error", () => {
    const { budgetSummary: _budgetSummary, ...withoutBudget } = positiveInput();
    const missing = deriveDiagnosisViewModel(withoutBudget);
    expect(missing.indicators.budgetDiscipline).toMatchObject({
      availability: "insufficient",
      reason: "missing_budget_summary",
      value: null,
      score: null,
    });
    expect(missing.score.missingIndicators).toContain("budgetDiscipline");

    for (const status of ["loading", "error"] as const) {
      const model = deriveDiagnosisViewModel({
        ...positiveInput(),
        budgetSummary: { status },
      });
      expect(model.indicators.budgetDiscipline).toMatchObject({
        availability: "insufficient",
        reason: "source_unavailable",
      });
    }
  });

  it("marks the indicator insufficient with no_budget when the currency has no budgeted expense above zero", () => {
    const noGroup = deriveDiagnosisViewModel(
      inputWithBudget({ summaryCurrencies: [] }),
    );
    expect(noGroup.indicators.budgetDiscipline).toMatchObject({
      availability: "insufficient",
      reason: "no_budget",
    });

    const onlyUsd = deriveDiagnosisViewModel(
      inputWithBudget({
        summaryCurrencies: [{ currency: "USD", expenseMonthly: "900.00" }],
      }),
    );
    expect(onlyUsd.indicators.budgetDiscipline).toMatchObject({
      availability: "insufficient",
      reason: "no_budget",
    });

    const zeroBudgeted = deriveDiagnosisViewModel(
      inputWithBudget({ budgetedMonthly: "0.00" }),
    );
    expect(zeroBudgeted.indicators.budgetDiscipline).toMatchObject({
      availability: "insufficient",
      reason: "no_budget",
    });
  });

  it("marks the indicator insufficient when the real expense of the period is not computable", () => {
    const { expensesByCategory: _expenses, ...withoutExpenses } =
      positiveInput();
    const missing = deriveDiagnosisViewModel(withoutExpenses);
    expect(missing.indicators.budgetDiscipline).toMatchObject({
      availability: "insufficient",
      reason: "missing_expenses_by_category",
    });

    const invalid = deriveDiagnosisViewModel({
      ...positiveInput(),
      expensesByCategory: ready({
        ...expensesPositive(),
        totalExpenses: "not-a-decimal",
      }),
    });
    expect(invalid.indicators.budgetDiscipline).toMatchObject({
      availability: "insufficient",
      reason: "invalid_amount",
    });
  });

  it("marks the indicator insufficient on a malformed budgeted monthly amount instead of fabricating a ratio", () => {
    const model = deriveDiagnosisViewModel(
      inputWithBudget({ budgetedMonthly: "garbage" }),
    );

    expect(model.indicators.budgetDiscipline).toMatchObject({
      availability: "insufficient",
      reason: "invalid_amount",
    });
  });
});

describe("deriveDiagnosisViewModel weekly cash-flow drivers (financial-diagnosis T12, S4/S15/S18/S19)", () => {
  it("pairs income and expense series one-to-one from the same endpoint weeks, preserving zero-filled buckets and partial flags", () => {
    const model = deriveDiagnosisViewModel(positiveInput());

    const drivers = model.cashFlowDrivers;
    expect(drivers.availability).toBe("available");
    if (drivers.availability !== "available") return;
    // A November-2026-aligned period yields six Monday-Sunday buckets;
    // the model never assumes a fixed count.
    expect(drivers.income).toHaveLength(6);
    expect(drivers.expense).toHaveLength(6);
    for (const [index, income] of drivers.income.entries()) {
      const expense = drivers.expense[index]!;
      expect(income.from).toBe(expense.from);
      expect(income.to).toBe(expense.to);
      expect(income.isPartial).toBe(expense.isPartial);
    }
    // Backend zero-filled buckets pass through as explicit zeros —
    // never stripped, never invented.
    expect(drivers.income[2]).toEqual({
      from: "2026-11-09",
      to: "2026-11-15",
      isPartial: false,
      amount: "0.00",
    });
    expect(drivers.income[0]?.isPartial).toBe(true);
    expect(drivers.income[5]?.isPartial).toBe(true);
    expect(drivers.income[1]?.isPartial).toBe(false);
  });

  it("supports a five-bucket window exactly as the endpoint carries it", () => {
    const input: DiagnosisDerivationInput = {
      ...positiveInput(),
      weeklyCashFlow: ready({
        period: {
          from: "2026-01-01",
          to: "2026-01-31",
          currency: "PEN",
          periodStatus: "provisional" as const,
        },
        weeks: [
          { from: "2026-01-01", to: "2026-01-04", income: "10.00", expense: "5.00", netFlow: "5.00", isPartial: true },
          { from: "2026-01-05", to: "2026-01-11", income: "10.00", expense: "5.00", netFlow: "5.00", isPartial: false },
          { from: "2026-01-12", to: "2026-01-18", income: "10.00", expense: "5.00", netFlow: "5.00", isPartial: false },
          { from: "2026-01-19", to: "2026-01-25", income: "10.00", expense: "5.00", netFlow: "5.00", isPartial: false },
          { from: "2026-01-26", to: "2026-01-31", income: "10.00", expense: "5.00", netFlow: "5.00", isPartial: true },
        ],
      }),
    };

    const model = deriveDiagnosisViewModel(input);

    expect(model.cashFlowDrivers.availability).toBe("available");
    if (model.cashFlowDrivers.availability === "available") {
      expect(model.cashFlowDrivers.income).toHaveLength(5);
      expect(model.cashFlowDrivers.expense).toHaveLength(5);
    }
  });

  it("keeps drivers honestly insufficient when the source is missing, loading or in error", () => {
    const {
      weeklyCashFlow: _weeklyCashFlow,
      ...withoutWeekly
    } = positiveInput();

    const missing = deriveDiagnosisViewModel(withoutWeekly);
    expect(missing.cashFlowDrivers).toEqual({
      availability: "insufficient",
      reason: "missing_weekly_cash_flow",
      income: [],
      expense: [],
    });

    for (const status of ["loading", "error"] as const) {
      const model = deriveDiagnosisViewModel({
        ...positiveInput(),
        weeklyCashFlow: { status },
      });
      expect(model.cashFlowDrivers).toEqual({
        availability: "insufficient",
        reason: "source_unavailable",
        income: [],
        expense: [],
      });
    }
  });

  it("rejects a mismatched-currency weekly payload instead of mixing it", () => {
    const model = deriveDiagnosisViewModel({
      ...positiveInput(),
      weeklyCashFlow: ready({
        ...weeklyCashFlowPositive(),
        period: { ...period, currency: "USD" },
      }),
    });

    expect(model.cashFlowDrivers).toEqual({
      availability: "insufficient",
      reason: "currency_mismatch",
      income: [],
      expense: [],
    });
    expect(model.currencyMismatches).toContain("weeklyCashFlow");
  });

  it("marks an empty weeks array as honestly empty rather than rendering nothing silently", () => {
    const model = deriveDiagnosisViewModel({
      ...positiveInput(),
      weeklyCashFlow: ready({
        period,
        weeks: [],
      }),
    });

    expect(model.cashFlowDrivers).toEqual({
      availability: "insufficient",
      reason: "empty_weekly_series",
      income: [],
      expense: [],
    });
  });

  it.each([
    [
      "a non-decimal income amount",
      { income: "abc" },
    ],
    [
      "a non-decimal expense amount",
      { expense: "1,200.00" },
    ],
    [
      "a non-decimal netFlow amount",
      { netFlow: "x" },
    ],
    [
      "an impossible calendar date",
      { from: "2026-02-30" },
    ],
    [
      "a malformed ISO bound",
      { to: "11/15/2026" },
    ],
    [
      "from after to",
      { from: "2026-11-08", to: "2026-11-02" },
    ],
    [
      "a non-boolean partial flag",
      { isPartial: "yes" },
    ],
  ])("rejects malformed weekly payloads honestly: %s", (_label, corrupt) => {
    const weeks = weeklyCashFlowPositive().weeks.map((week, index) =>
      index === 1 ? { ...week, ...corrupt } : week,
    );

    const model = deriveDiagnosisViewModel({
      ...positiveInput(),
      // The wire payload is untrusted: the model must validate the
      // shape honestly even when the static type claims otherwise.
      weeklyCashFlow: ready({ period, weeks } as never),
    });

    expect(model.cashFlowDrivers).toEqual({
      availability: "insufficient",
      reason: "invalid_weekly_series",
      income: [],
      expense: [],
    });
  });
});

describe("diagnosis explicit lifecycle states (S15)", () => {
  it("exposes loading and error states from core sources", () => {
    expect(
      deriveDiagnosisViewModel({
        currency: "PEN",
        monthlySavings: { status: "loading" },
      }).lifecycle,
    ).toBe("loading");
    expect(
      deriveDiagnosisViewModel({
        currency: "PEN",
        monthlySavings: { status: "error" },
      }).lifecycle,
    ).toBe("error");
  });

  it("uses an explicit empty lifecycle when no core source is ready", () => {
    const model = deriveDiagnosisViewModel({ currency: "PEN" });

    expect(model.lifecycle).toBe("empty");
    expect(model.sufficiency).toBe("insufficient");
    expect(model.score.value).toBeNull();
    expect(model.distribution.availability).toBe("insufficient");
    expect(model.scenarios.availability).toBe("insufficient");
  });
});

describe("deriveDiagnosisViewModel alert priority ordering (financial-diagnosis T14, S9/S20)", () => {
  function duplicateChargeAnomaly(args: {
    readonly key: string;
    readonly severity: "low" | "medium" | "high";
    readonly amount: string;
    readonly firstDate: string;
  }) {
    return {
      type: "duplicate_charge" as const,
      groupKind: "merchant" as const,
      key: args.key,
      label: `Label ${args.key}`,
      severity: args.severity,
      amount: args.amount,
      occurrences: 2,
      firstTransactionId: `tx-${args.key}-1`,
      firstDate: args.firstDate,
      secondTransactionId: `tx-${args.key}-2`,
      secondDate: args.firstDate,
      lastTransactionId: `tx-${args.key}-2`,
      lastDate: args.firstDate,
      daysApart: 0,
      categoryId: null,
      categoryLabel: null,
      transactionIds: [`tx-${args.key}-1`, `tx-${args.key}-2`],
    };
  }

  function spendingSpikeAnomaly(args: {
    readonly key: string;
    readonly severity: "low" | "medium" | "high";
    readonly amount: string;
    readonly date: string;
  }) {
    return {
      type: "spending_spike" as const,
      groupKind: "merchant" as const,
      key: args.key,
      label: `Label ${args.key}`,
      severity: args.severity,
      categoryId: null,
      categoryLabel: null,
      amount: args.amount,
      date: args.date,
      transactionId: `tx-${args.key}`,
      baselineMedian: "10.00",
      q1: "8.00",
      q3: "12.00",
      iqr: "4.00",
      upperFence: "18.00",
      occurrences: 5,
      transactionIds: [`tx-${args.key}`],
    };
  }

  function subscriptionIncreaseAnomaly(args: {
    readonly key: string;
    readonly severity: "low" | "medium" | "high";
    readonly latestAmount: string;
    readonly latestDate: string;
  }) {
    return {
      type: "subscription_price_increase" as const,
      groupKind: "merchant" as const,
      key: args.key,
      label: `Label ${args.key}`,
      severity: args.severity,
      classification: "subscription" as const,
      categoryId: null,
      categoryLabel: null,
      baselineMedian: "30.00",
      baselineOccurrences: 4,
      latestAmount: args.latestAmount,
      latestDate: args.latestDate,
      latestTransactionId: `tx-${args.key}`,
      deltaPercent: "50.00",
      transactionIds: [`tx-${args.key}`],
    };
  }

  type AnyAnomaly =
    | ReturnType<typeof duplicateChargeAnomaly>
    | ReturnType<typeof spendingSpikeAnomaly>
    | ReturnType<typeof subscriptionIncreaseAnomaly>;

  function inputWithAnomalies(anomalies: readonly AnyAnomaly[]): DiagnosisDerivationInput {
    return {
      ...positiveInput(),
      anomalies: ready({
        currency: "PEN",
        window: { from: "2025-12-01", to: "2026-11-30" },
        lookbackMonths: 12,
        anomalies: anomalies as never,
      }),
    };
  }

  /**
   * Deficit month + low liquidity: the model derives the critical
   * `net_flow_deficit` indicator alert (amount -600.00) and the
   * attention `liquidity_below_safe_floor` indicator alert (no amount,
   * no date) on top of whatever anomalies the test injects.
   */
  function deficitLowLiquidityInput(
    anomalies: readonly AnyAnomaly[],
  ): DiagnosisDerivationInput {
    const base = inputWithAnomalies(anomalies);
    const optimization = optimizationPositive();
    return {
      ...base,
      monthlySavings: ready({
        ...monthlySavingsPositive(),
        income: "3000.00",
        expense: "3600.00",
        saved: "-600.00",
        observedRate: null,
        note: "deficit" as const,
        deficit: "600.00",
      }),
      optimization: ready({
        ...optimization,
        inputs: {
          ...optimization.inputs,
          emergencyFloor: {
            target: "1500.00",
            savingsBalance: "300.00",
            need: "1200.00",
          },
        },
      }),
    };
  }

  function alertTypes(model: ReturnType<typeof deriveDiagnosisViewModel>) {
    return model.alerts.map((alert) => alert.type);
  }

  it("orders alerts critical → attention → opportunity regardless of endpoint order", () => {
    const model = deriveDiagnosisViewModel(
      deficitLowLiquidityInput([
        // Endpoint order is deliberately scrambled: opportunity first.
        subscriptionIncreaseAnomaly({
          key: "netflix",
          severity: "low",
          latestAmount: "45.90",
          latestDate: "2026-11-03",
        }),
        duplicateChargeAnomaly({
          key: "cafe",
          severity: "high",
          amount: "25.00",
          firstDate: "2026-11-03",
        }),
        spendingSpikeAnomaly({
          key: "ocio",
          severity: "medium",
          amount: "286.00",
          date: "2026-11-12",
        }),
      ]),
    );

    // Critical group first (deficit 600.00 abs impact beats duplicate
    // 25.00), then attention (the liquidity indicator keeps its stable
    // position before the spike — neither amounts nor dates are
    // comparable), opportunity last.
    expect(alertTypes(model)).toEqual([
      "net_flow_deficit",
      "duplicate_charge",
      "liquidity_below_safe_floor",
      "spending_spike",
      "subscription_price_increase",
    ]);
    expect(model.alerts.map((alert) => alert.severity)).toEqual([
      "critical",
      "critical",
      "attention",
      "attention",
      "opportunity",
    ]);
  });

  it("orders same-severity alerts by higher absolute monetary impact first", () => {
    const model = deriveDiagnosisViewModel(
      inputWithAnomalies([
        duplicateChargeAnomaly({
          key: "small",
          severity: "high",
          amount: "25.00",
          firstDate: "2026-11-03",
        }),
        spendingSpikeAnomaly({
          key: "big",
          severity: "high",
          amount: "900.00",
          date: "2026-11-02",
        }),
      ]),
    );

    expect(alertTypes(model)).toEqual(["spending_spike", "duplicate_charge"]);
    expect(model.alerts.map((alert) => alert.amount)).toEqual([
      "900.00",
      "25.00",
    ]);
  });

  it("compares negative amounts by absolute impact, never by signed value", () => {
    const model = deriveDiagnosisViewModel(
      inputWithAnomalies([
        duplicateChargeAnomaly({
          key: "positive-nine-hundred",
          severity: "high",
          amount: "900.00",
          firstDate: "2026-11-03",
        }),
        spendingSpikeAnomaly({
          key: "negative-nine-fifty",
          severity: "high",
          amount: "-950.00",
          date: "2026-11-02",
        }),
      ]),
    );

    // |-950.00| = 950.00 beats 900.00 even though the signed value is lower.
    expect(alertTypes(model)).toEqual(["spending_spike", "duplicate_charge"]);
  });

  it("breaks same-severity amount ties by more recent date first", () => {
    const model = deriveDiagnosisViewModel(
      inputWithAnomalies([
        spendingSpikeAnomaly({
          key: "older",
          severity: "medium",
          amount: "100.00",
          date: "2026-11-02",
        }),
        duplicateChargeAnomaly({
          key: "recent",
          severity: "medium",
          amount: "100.00",
          firstDate: "2026-11-15",
        }),
      ]),
    );

    expect(alertTypes(model)).toEqual(["duplicate_charge", "spending_spike"]);
    expect(model.alerts.map((alert) => alert.date)).toEqual([
      "2026-11-15",
      "2026-11-02",
    ]);
  });

  it("preserves the original stable order when severity, amount and date all tie", () => {
    const model = deriveDiagnosisViewModel(
      inputWithAnomalies([
        spendingSpikeAnomaly({
          key: "alpha",
          severity: "medium",
          amount: "100.00",
          date: "2026-11-10",
        }),
        duplicateChargeAnomaly({
          key: "beta",
          severity: "medium",
          amount: "100.00",
          firstDate: "2026-11-10",
        }),
      ]),
    );

    // Full tie: the endpoint order survives untouched.
    expect(alertTypes(model)).toEqual(["spending_spike", "duplicate_charge"]);
    expect(model.alerts.map((alert) => alert.id)).toEqual([
      "anomaly-spending_spike-alpha-0",
      "anomaly-duplicate_charge-beta-1",
    ]);
  });

  it("falls back to recency and stable order when amounts are not comparable", () => {
    const model = deriveDiagnosisViewModel(
      deficitLowLiquidityInput([
        spendingSpikeAnomaly({
          key: "ocio",
          severity: "medium",
          amount: "286.00",
          date: "2026-11-12",
        }),
      ]),
    );

    const types = alertTypes(model);
    // The liquidity indicator alert carries neither amount nor date, so
    // neither tie-break can compare it against the spike: the original
    // derivation order (indicators before anomalies) is preserved.
    expect(types.indexOf("liquidity_below_safe_floor")).toBeLessThan(
      types.indexOf("spending_spike"),
    );
    // The critical deficit still leads the whole list.
    expect(types[0]).toBe("net_flow_deficit");
  });
});

describe("deriveDiagnosisViewModel alert evidence preservation (financial-diagnosis T15, S21/S22)", () => {
  function duplicateClusterAnomaly() {
    return {
      type: "duplicate_charge" as const,
      groupKind: "merchant" as const,
      key: "taxi",
      label: "Taxi",
      severity: "high" as const,
      amount: "18.00",
      occurrences: 3,
      firstTransactionId: "tx-dup-1",
      firstDate: "2026-11-03",
      secondTransactionId: "tx-dup-2",
      secondDate: "2026-11-04",
      lastTransactionId: "tx-dup-3",
      lastDate: "2026-11-06",
      daysApart: 1,
      categoryId: "cat-transport",
      categoryLabel: "Transporte",
      transactionIds: ["tx-dup-1", "tx-dup-2", "tx-dup-3"],
    };
  }

  function priceIncreaseAnomaly(
    classification: "subscription" | "recurring_charge" | "recurring_category_spend",
  ) {
    return {
      type: "subscription_price_increase" as const,
      groupKind: "merchant" as const,
      key: "streamflix",
      label: "Streamflix",
      severity: "medium" as const,
      classification,
      categoryId: "cat-leisure",
      categoryLabel: "Ocio",
      baselineMedian: "30.00",
      baselineOccurrences: 4,
      latestAmount: "45.90",
      latestDate: "2026-11-03",
      latestTransactionId: "tx-sub-latest",
      deltaPercent: "53.00",
      transactionIds: ["tx-sub-1", "tx-sub-2", "tx-sub-latest"],
    };
  }

  function spikeWithCategory() {
    return {
      type: "spending_spike" as const,
      groupKind: "merchant" as const,
      key: "restaurante",
      label: "Restaurante Norte",
      severity: "high" as const,
      categoryId: "cat-food",
      categoryLabel: "Alimentación",
      amount: "286.00",
      date: "2026-11-12",
      transactionId: "tx-spike",
      baselineMedian: "40.00",
      q1: "30.00",
      q3: "50.00",
      iqr: "20.00",
      upperFence: "80.00",
      occurrences: 6,
      transactionIds: ["tx-spike"],
    };
  }

  function inputWithAnomaly(anomaly: unknown): DiagnosisDerivationInput {
    return {
      ...positiveInput(),
      anomalies: ready({
        currency: "PEN",
        window: { from: "2025-12-01", to: "2026-11-30" },
        lookbackMonths: 12,
        anomalies: [anomaly] as never,
      }),
    };
  }

  it("preserves the duplicate cluster occurrences, first/last dates, category and full transaction ids in the alert evidence", () => {
    const model = deriveDiagnosisViewModel(inputWithAnomaly(duplicateClusterAnomaly()));

    expect(model.alerts).toHaveLength(1);
    const alert = model.alerts[0]!;
    expect(alert.type).toBe("duplicate_charge");
    // The whole cluster survives: count, both boundary dates and every id.
    // T19 (S26): the evidence also carries the per-cluster breakdown —
    // one entry for a single-cluster concept, never blended.
    expect(alert.evidence).toEqual({
      type: "duplicate_charge",
      occurrences: 3,
      firstDate: "2026-11-03",
      lastDate: "2026-11-06",
      categoryId: "cat-transport",
      categoryLabel: "Transporte",
      clusters: [
        {
          amount: "18.00",
          occurrences: 3,
          firstDate: "2026-11-03",
          lastDate: "2026-11-06",
          transactionIds: ["tx-dup-1", "tx-dup-2", "tx-dup-3"],
        },
      ],
    });
    expect(alert.transactionIds).toEqual(["tx-dup-1", "tx-dup-2", "tx-dup-3"]);
  });

  it.each([
    "subscription",
    "recurring_charge",
    "recurring_category_spend",
  ] as const)(
    "preserves the price-increase classification %s verbatim with baseline, delta and category evidence",
    (classification) => {
      const model = deriveDiagnosisViewModel(
        inputWithAnomaly(priceIncreaseAnomaly(classification)),
      );

      expect(model.alerts).toHaveLength(1);
      expect(model.alerts[0]!.evidence).toEqual({
        type: "subscription_price_increase",
        classification,
        categoryId: "cat-leisure",
        categoryLabel: "Ocio",
        baselineMedian: "30.00",
        latestAmount: "45.90",
        latestDate: "2026-11-03",
        deltaPercent: "53.00",
      });
    },
  );

  it("preserves the spike category and baseline evidence in the alert", () => {
    const model = deriveDiagnosisViewModel(inputWithAnomaly(spikeWithCategory()));

    expect(model.alerts).toHaveLength(1);
    expect(model.alerts[0]!.evidence).toEqual({
      type: "spending_spike",
      categoryId: "cat-food",
      categoryLabel: "Alimentación",
      amount: "286.00",
      baselineMedian: "40.00",
      date: "2026-11-12",
    });
  });

  it("never fabricates a category when the backend carries none", () => {
    const cluster = {
      ...duplicateClusterAnomaly(),
      categoryId: null,
      categoryLabel: null,
    };
    const model = deriveDiagnosisViewModel(inputWithAnomaly(cluster));

    expect(model.alerts[0]!.evidence).toMatchObject({
      categoryId: null,
      categoryLabel: null,
    });
  });

  it("carries no anomaly evidence on indicator-sourced alerts", () => {
    const model = deriveDiagnosisViewModel({
      ...positiveInput(),
      monthlySavings: ready({
        ...monthlySavingsPositive(),
        income: "3000.00",
        expense: "3600.00",
        saved: "-600.00",
        observedRate: null,
        note: "deficit" as const,
        deficit: "600.00",
      }),
    });

    const deficit = model.alerts.find(
      (alert) => alert.type === "net_flow_deficit",
    );
    expect(deficit).toBeDefined();
    expect(deficit!.evidence).toBeNull();
  });

  it("keeps the T14 severity/impact/recency ordering intact with evidence-rich anomalies", () => {
    const model = deriveDiagnosisViewModel({
      ...positiveInput(),
      anomalies: ready({
        currency: "PEN",
        window: { from: "2025-12-01", to: "2026-11-30" },
        lookbackMonths: 12,
        // Endpoint order scrambled on purpose: small critical first,
        // big critical second — impact must win inside the severity.
        anomalies: [duplicateClusterAnomaly(), spikeWithCategory()] as never,
      }),
    });

    expect(model.alerts.map((alert) => alert.type)).toEqual([
      "spending_spike",
      "duplicate_charge",
    ]);
    expect(
      model.alerts.every((alert) => alert.severity === "critical"),
    ).toBe(true);
    // Evidence rides along the reordering — never dropped or swapped.
    expect(model.alerts[0]!.evidence).toMatchObject({
      type: "spending_spike",
      categoryLabel: "Alimentación",
    });
    expect(model.alerts[1]!.evidence).toMatchObject({
      type: "duplicate_charge",
      occurrences: 3,
    });
  });
});

describe("deriveDiagnosisViewModel income-ratio burden alerts (financial-diagnosis T16, S23, L61)", () => {
  function restaurantDeliveryAnomaly(
    overrides: Record<string, unknown> = {},
  ) {
    return {
      type: "restaurant_delivery_income_ratio" as const,
      key: "restaurants+delivery",
      label: "Restaurantes + Delivery",
      severity: "medium" as const,
      currency: "PEN",
      period: { from: "2025-12-01", to: "2026-11-30" },
      thresholdPercent: "10.00",
      income: "60000.00",
      restaurantTotal: "5200.00",
      deliveryTotal: "1800.00",
      combinedTotal: "7000.00",
      ratioPercent: "11.67",
      categories: [
        {
          key: "restaurants",
          categoryId: "cat-restaurants",
          categoryLabel: "Restaurantes",
          total: "5200.00",
          occurrences: 26,
          transactionIds: ["tx-r-1", "tx-r-2"],
        },
        {
          key: "delivery",
          categoryId: "cat-delivery",
          categoryLabel: "Delivery",
          total: "1800.00",
          occurrences: 12,
          transactionIds: ["tx-d-1"],
        },
      ],
      transactionIds: ["tx-r-1", "tx-d-1", "tx-r-2"],
      ...overrides,
    };
  }

  function vehicleInstallmentAnomaly(
    severity: "medium" | "high",
    overrides: Record<string, unknown> = {},
  ) {
    return {
      type: "vehicle_installment_income_ratio" as const,
      key: "debt-auto-1",
      label: "Crédito vehicular",
      severity,
      debtId: "debt-auto-1",
      debtName: "Crédito vehicular",
      currency: "PEN",
      period: { from: "2025-12-01", to: "2026-11-30" },
      installment: "950.00",
      income: "60000.00",
      lookbackMonths: 12,
      ratioPercent: "19.00",
      attentionThresholdPercent: "15.00",
      highThresholdPercent: "20.00",
      ...overrides,
    };
  }

  function inputWithAnomalies(anomalies: readonly unknown[]): DiagnosisDerivationInput {
    return {
      ...positiveInput(),
      anomalies: ready({
        currency: "PEN",
        window: { from: "2025-12-01", to: "2026-11-30" },
        lookbackMonths: 12,
        anomalies: anomalies as never,
      }),
    };
  }

  it("preserves the restaurant/delivery evidence verbatim with combined total, income, ratio, period and per-category breakdown", () => {
    const model = deriveDiagnosisViewModel(
      inputWithAnomalies([restaurantDeliveryAnomaly()]),
    );

    const alert = model.alerts.find(
      (candidate) => candidate.type === "restaurant_delivery_income_ratio",
    );
    expect(alert).toBeDefined();
    // Backend medium severity maps to attention; the alert impact amount
    // is the combined burden total and the recency date the period end.
    expect(alert!.severity).toBe("attention");
    expect(alert!.amount).toBe("7000.00");
    expect(alert!.date).toBe("2026-11-30");
    expect(alert!.transactionIds).toEqual(["tx-r-1", "tx-d-1", "tx-r-2"]);
    expect(alert!.evidence).toEqual({
      type: "restaurant_delivery_income_ratio",
      currency: "PEN",
      period: { from: "2025-12-01", to: "2026-11-30" },
      thresholdPercent: "10.00",
      income: "60000.00",
      restaurantTotal: "5200.00",
      deliveryTotal: "1800.00",
      combinedTotal: "7000.00",
      ratioPercent: "11.67",
      categories: [
        {
          key: "restaurants",
          categoryId: "cat-restaurants",
          categoryLabel: "Restaurantes",
          total: "5200.00",
          occurrences: 26,
          transactionIds: ["tx-r-1", "tx-r-2"],
        },
        {
          key: "delivery",
          categoryId: "cat-delivery",
          categoryLabel: "Delivery",
          total: "1800.00",
          occurrences: 12,
          transactionIds: ["tx-d-1"],
        },
      ],
    });
  });

  it("preserves a restaurant-only breakdown honestly without inventing a delivery half", () => {
    const model = deriveDiagnosisViewModel(
      inputWithAnomalies([
        restaurantDeliveryAnomaly({
          label: "Restaurantes",
          deliveryTotal: "0.00",
          combinedTotal: "7000.00",
          restaurantTotal: "7000.00",
          categories: [
            {
              key: "restaurants",
              categoryId: "cat-restaurants",
              categoryLabel: "Restaurantes",
              total: "7000.00",
              occurrences: 30,
              transactionIds: ["tx-r-1"],
            },
          ],
        }),
      ]),
    );

    const alert = model.alerts.find(
      (candidate) => candidate.type === "restaurant_delivery_income_ratio",
    );
    expect(alert!.evidence).toMatchObject({
      type: "restaurant_delivery_income_ratio",
      deliveryTotal: "0.00",
    });
    const categories =
      alert!.evidence?.type === "restaurant_delivery_income_ratio"
        ? alert!.evidence.categories
        : [];
    // Exactly one half — the absent delivery key is never zero-filled in.
    expect(categories).toHaveLength(1);
    expect(categories[0]).toMatchObject({ key: "restaurants" });
  });

  it("preserves the vehicle installment evidence verbatim with debt, installment, income, ratio and thresholds", () => {
    const model = deriveDiagnosisViewModel(
      inputWithAnomalies([vehicleInstallmentAnomaly("medium")]),
    );

    const alert = model.alerts.find(
      (candidate) => candidate.type === "vehicle_installment_income_ratio",
    );
    expect(alert).toBeDefined();
    expect(alert!.severity).toBe("attention");
    // The alert impact amount is the monthly installment; recency the
    // period end. The debt alert carries no transaction ids — it
    // evaluates a declared debt, not a charge cluster.
    expect(alert!.amount).toBe("950.00");
    expect(alert!.date).toBe("2026-11-30");
    expect(alert!.transactionIds).toEqual([]);
    expect(alert!.evidence).toEqual({
      type: "vehicle_installment_income_ratio",
      debtId: "debt-auto-1",
      debtName: "Crédito vehicular",
      currency: "PEN",
      period: { from: "2025-12-01", to: "2026-11-30" },
      installment: "950.00",
      income: "60000.00",
      lookbackMonths: 12,
      ratioPercent: "19.00",
      attentionThresholdPercent: "15.00",
      highThresholdPercent: "20.00",
    });
  });

  it("maps the vehicle high band to a critical alert and the medium band to attention", () => {
    const model = deriveDiagnosisViewModel(
      inputWithAnomalies([
        vehicleInstallmentAnomaly("medium", { key: "debt-auto-medium", debtId: "debt-auto-medium" }),
        vehicleInstallmentAnomaly("high", { key: "debt-auto-high", debtId: "debt-auto-high" }),
      ]),
    );

    const vehicle = model.alerts.filter(
      (alert) => alert.type === "vehicle_installment_income_ratio",
    );
    expect(vehicle).toHaveLength(2);
    const byId = new Map(vehicle.map((alert) => [alert.id, alert.severity]));
    const entries = [...byId.entries()];
    const high = entries.find(([id]) => id.includes("debt-auto-high"));
    const medium = entries.find(([id]) => id.includes("debt-auto-medium"));
    expect(high?.[1]).toBe("critical");
    expect(medium?.[1]).toBe("attention");
  });

  it("keeps the T14 severity/impact ordering working across the new burden types without duplication", () => {
    const model = deriveDiagnosisViewModel(
      inputWithAnomalies([
        // Endpoint order scrambled on purpose: the attention restaurant
        // burden (7000.00 combined) arrives before the critical vehicle
        // burden — severity must win over endpoint order.
        restaurantDeliveryAnomaly(),
        vehicleInstallmentAnomaly("high", { installment: "1200.00" }),
      ]),
    );

    const types = model.alerts.map((alert) => alert.type);
    expect(types.indexOf("vehicle_installment_income_ratio")).toBeLessThan(
      types.indexOf("restaurant_delivery_income_ratio"),
    );
    // Exactly one alert per burden signal — the detectors never duplicate
    // spike/duplicate/price-increase semantics.
    expect(
      types.filter((type) => type === "restaurant_delivery_income_ratio"),
    ).toHaveLength(1);
    expect(
      types.filter((type) => type === "vehicle_installment_income_ratio"),
    ).toHaveLength(1);
  });

  it("derives a safe alert without breaking the model when a future unknown anomaly type arrives", () => {
    const futureAnomaly = {
      type: "future_unknown_anomaly",
      key: "future-1",
      label: "Señal futura",
      severity: "high",
    };
    const model = deriveDiagnosisViewModel(inputWithAnomalies([futureAnomaly]));

    const alert = model.alerts.find(
      (candidate) => candidate.type === "future_unknown_anomaly",
    );
    expect(alert).toBeDefined();
    // Unknown types never break derivation: no fabricated amount, date,
    // evidence or transaction ids — the panel must render it through the
    // honest generic fallback.
    expect(alert!.amount).toBeNull();
    expect(alert!.date).toBeNull();
    expect(alert!.evidence).toBeNull();
    expect(alert!.transactionIds).toEqual([]);
    expect(alert!.severity).toBe("critical");
  });
});

describe("deriveDiagnosisViewModel balance alerts (financial-diagnosis T17, S24, decision L61)", () => {
  function monthlyBalanceChangeView(overrides: Record<string, unknown> = {}) {
    return {
      period: {
        from: "2026-10-01",
        to: "2026-10-31",
        currency: "PEN",
        periodStatus: "closed" as const,
      },
      openingBalance: "3000.00",
      closingBalance: "2650.00",
      difference: "-350.00",
      ...overrides,
    };
  }

  function inputWithMonthlyBalanceChange(
    view: unknown,
  ): DiagnosisDerivationInput {
    return {
      ...positiveInput(),
      monthlyBalanceChange: ready(view as never),
    };
  }

  function forecastWithZeroCrossing(zeroCrossing: unknown) {
    const base = forecastPositive();
    return {
      ...base,
      forecast: { ...base.forecast, zeroCrossing },
    };
  }

  function inputWithZeroCrossing(zeroCrossing: unknown): DiagnosisDerivationInput {
    return {
      ...positiveInput(),
      forecast: ready(forecastWithZeroCrossing(zeroCrossing) as never),
    };
  }

  it("derives the month_closed_worse attention alert with the period, opening, closing and signed difference evidence when the difference is strictly negative", () => {
    const model = deriveDiagnosisViewModel(
      inputWithMonthlyBalanceChange(monthlyBalanceChangeView()),
    );

    const alert = model.alerts.find(
      (candidate) => candidate.type === "month_closed_worse",
    );
    expect(alert).toBeDefined();
    expect(alert!.source).toBe("indicator");
    expect(alert!.severity).toBe("attention");
    expect(alert!.amount).toBe("-350.00");
    expect(alert!.date).toBe("2026-10-31");
    expect(alert!.transactionIds).toEqual([]);
    expect(alert!.evidence).toEqual({
      type: "month_closed_worse",
      period: { from: "2026-10-01", to: "2026-10-31" },
      openingBalance: "3000.00",
      closingBalance: "2650.00",
      difference: "-350.00",
    });
  });

  it.each(["0.00", "120.00"])(
    "derives no month_closed_worse alert when the difference is not strictly negative (%s)",
    (difference) => {
      const model = deriveDiagnosisViewModel(
        inputWithMonthlyBalanceChange(
          monthlyBalanceChangeView({ difference }),
        ),
      );

      expect(
        model.alerts.find((candidate) => candidate.type === "month_closed_worse"),
      ).toBeUndefined();
    },
  );

  it("rejects a mismatched-currency monthly balance change payload instead of mixing it", () => {
    const mismatched = monthlyBalanceChangeView({
      period: {
        from: "2026-10-01",
        to: "2026-10-31",
        currency: "USD",
        periodStatus: "closed",
      },
    });
    const model = deriveDiagnosisViewModel(
      inputWithMonthlyBalanceChange(mismatched),
    );

    expect(
      model.alerts.find((candidate) => candidate.type === "month_closed_worse"),
    ).toBeUndefined();
    expect(model.currencyMismatches).toContain("monthlyBalanceChange");
    expect(model.sources.monthlyBalanceChange).toBe("currency_mismatch");
  });

  it("derives no month_closed_worse alert when the source is missing or carries malformed decimals", () => {
    const missing = deriveDiagnosisViewModel(positiveInput());
    expect(
      missing.alerts.find((candidate) => candidate.type === "month_closed_worse"),
    ).toBeUndefined();
    expect(missing.sources.monthlyBalanceChange).toBe("missing");

    const malformed = deriveDiagnosisViewModel(
      inputWithMonthlyBalanceChange(
        monthlyBalanceChangeView({ difference: "not-a-decimal" }),
      ),
    );
    expect(
      malformed.alerts.find((candidate) => candidate.type === "month_closed_worse"),
    ).toBeUndefined();
  });

  it("keeps the net-flow deficit alert alongside month_closed_worse — distinct concepts, neither suppressed", () => {
    const input: DiagnosisDerivationInput = {
      ...inputWithMonthlyBalanceChange(monthlyBalanceChangeView()),
      monthlySavings: ready({
        period,
        income: "3000.00",
        expense: "3600.00",
        saved: "-600.00",
        observedRate: null,
        note: "deficit" as const,
        deficit: "600.00",
      }),
    };
    const model = deriveDiagnosisViewModel(input);

    const types = model.alerts.map((alert) => alert.type);
    expect(types).toContain("net_flow_deficit");
    expect(types).toContain("month_closed_worse");
  });

  it.each([0, 29])(
    "marks the projected zero-balance alert critical when the p50 projection reaches zero in less than 30 days (daysAhead %i)",
    (daysAhead) => {
      const model = deriveDiagnosisViewModel(
        inputWithZeroCrossing({
          band: "p50",
          currency: "PEN",
          date: "2026-12-01",
          daysAhead,
        }),
      );

      const alert = model.alerts.find(
        (candidate) => candidate.type === "projected_zero_balance",
      );
      expect(alert).toBeDefined();
      expect(alert!.severity).toBe("critical");
    },
  );

  it.each([30, 90])(
    "marks the projected zero-balance alert attention when the p50 projection reaches zero within 30 to 90 days (daysAhead %i) — exactly 30 is not critical, exactly 90 is attention",
    (daysAhead) => {
      const model = deriveDiagnosisViewModel(
        inputWithZeroCrossing({
          band: "p50",
          currency: "PEN",
          date: "2026-12-01",
          daysAhead,
        }),
      );

      const alert = model.alerts.find(
        (candidate) => candidate.type === "projected_zero_balance",
      );
      expect(alert).toBeDefined();
      expect(alert!.severity).toBe("attention");
    },
  );

  it("derives no projected zero-balance alert when zeroCrossing is null or beyond the 90-day horizon", () => {
    const nullCrossing = deriveDiagnosisViewModel(inputWithZeroCrossing(null));
    expect(
      nullCrossing.alerts.find(
        (candidate) => candidate.type === "projected_zero_balance",
      ),
    ).toBeUndefined();

    const beyond = deriveDiagnosisViewModel(
      inputWithZeroCrossing({
        band: "p50",
        currency: "PEN",
        date: "2027-03-01",
        daysAhead: 91,
      }),
    );
    expect(
      beyond.alerts.find(
        (candidate) => candidate.type === "projected_zero_balance",
      ),
    ).toBeUndefined();
  });

  it("preserves the zero-crossing evidence verbatim with the p50 basis, the projected date and the days ahead — never an actual-zero claim", () => {
    const model = deriveDiagnosisViewModel(
      inputWithZeroCrossing({
        band: "p50",
        currency: "PEN",
        date: "2026-12-01",
        daysAhead: 16,
      }),
    );

    const alert = model.alerts.find(
      (candidate) => candidate.type === "projected_zero_balance",
    );
    expect(alert).toBeDefined();
    expect(alert!.source).toBe("indicator");
    expect(alert!.amount).toBeNull();
    expect(alert!.date).toBe("2026-12-01");
    expect(alert!.transactionIds).toEqual([]);
    expect(alert!.evidence).toEqual({
      type: "projected_zero_balance",
      band: "p50",
      date: "2026-12-01",
      daysAhead: 16,
    });
  });

  it("derives no projected zero-balance alert when the crossing currency mismatches the scope", () => {
    const model = deriveDiagnosisViewModel(
      inputWithZeroCrossing({
        band: "p50",
        currency: "USD",
        date: "2026-12-01",
        daysAhead: 10,
      }),
    );

    expect(
      model.alerts.find(
        (candidate) => candidate.type === "projected_zero_balance",
      ),
    ).toBeUndefined();
  });

  it.each([
    [{ band: "p20", currency: "PEN", date: "2026-12-01", daysAhead: 10 }],
    [{ band: "p50", currency: "PEN", date: "2026-12-01", daysAhead: 10.5 }],
    [{ band: "p50", currency: "PEN", date: "not-a-date", daysAhead: 10 }],
    [{ band: "p50", currency: "PEN", date: "2026-12-01", daysAhead: -1 }],
  ])(
    "derives no projected zero-balance alert from malformed zero-crossing evidence %#",
    (zeroCrossing) => {
      const model = deriveDiagnosisViewModel(inputWithZeroCrossing(zeroCrossing));

      expect(
        model.alerts.find(
          (candidate) => candidate.type === "projected_zero_balance",
        ),
      ).toBeUndefined();
    },
  );

  it("integrates both balance alerts into the T14 severity/impact ordering without duplication", () => {
    const restaurant = {
      type: "restaurant_delivery_income_ratio" as const,
      key: "restaurants+delivery",
      label: "Restaurantes + Delivery",
      severity: "medium" as const,
      currency: "PEN",
      period: { from: "2025-12-01", to: "2026-11-30" },
      thresholdPercent: "10.00",
      income: "60000.00",
      restaurantTotal: "100.00",
      deliveryTotal: "0.00",
      combinedTotal: "100.00",
      ratioPercent: "11.67",
      categories: [],
      transactionIds: ["tx-r-1"],
    };
    const input: DiagnosisDerivationInput = {
      ...positiveInput(),
      anomalies: ready({
        currency: "PEN",
        window: { from: "2025-12-01", to: "2026-11-30" },
        lookbackMonths: 12,
        anomalies: [restaurant as never],
      }),
      monthlyBalanceChange: ready(
        monthlyBalanceChangeView({
          openingBalance: "3000.00",
          closingBalance: "2050.00",
          difference: "-950.00",
        }) as never,
      ),
      forecast: ready(
        forecastWithZeroCrossing({
          band: "p50",
          currency: "PEN",
          date: "2026-11-20",
          daysAhead: 5,
        }) as never,
      ),
    };
    const model = deriveDiagnosisViewModel(input);

    const types = model.alerts.map((alert) => alert.type);
    // The critical zero-crossing leads; within attention, the larger
    // absolute impact (950 vs 100) orders month_closed_worse first.
    expect(types.indexOf("projected_zero_balance")).toBe(0);
    expect(types.indexOf("month_closed_worse")).toBeLessThan(
      types.indexOf("restaurant_delivery_income_ratio"),
    );
    expect(
      types.filter((type) => type === "projected_zero_balance"),
    ).toHaveLength(1);
    expect(
      types.filter((type) => type === "month_closed_worse"),
    ).toHaveLength(1);
  });

  it("slices the scenario projection to exactly 30 days when the forecast horizon is longer, keeping the day-30 final balance", () => {
    const base = forecastPositive();
    const days = Array.from({ length: 90 }, (_, index) => {
      const date = new Date(Date.UTC(2026, 10, 16 + index));
      return {
        date: date.toISOString().slice(0, 10),
        p20: `${(3900 - index).toFixed(2)}`,
        p50: `${(4100 - index).toFixed(2)}`,
        p90: `${(4300 - index).toFixed(2)}`,
        income: {
          p20: `${(100 + index).toFixed(2)}`,
          p50: `${(120 + index).toFixed(2)}`,
          p90: `${(140 + index).toFixed(2)}`,
        },
        expense: {
          p20: `${(80 + index).toFixed(2)}`,
          p50: `${(100 + index).toFixed(2)}`,
          p90: `${(120 + index).toFixed(2)}`,
        },
      };
    });
    const model = deriveDiagnosisViewModel({
      ...positiveInput(),
      forecast: ready({
        ...base,
        forecast: { ...base.forecast, horizonDays: 90, days },
      }),
    });

    if (model.scenarios.availability !== "available") {
      throw new Error("scenarios should be available");
    }
    for (const scenario of model.scenarios.items) {
      expect(scenario.points).toHaveLength(30);
      expect(scenario.points[29]?.date).toBe(days[29]?.date);
      const band = scenario.sourceBand;
      expect(scenario.finalBalance).toBe(days[29]?.[band]);
    }
    // T21 (S28): the income/expense projections read the bands at the
    // final SLICED day-30 point, never at the 90-day horizon end.
    const optimal = model.scenarios.items.find(
      (scenario) => scenario.key === "optimal",
    )!;
    expect(optimal.cashFlowProjectionAvailability).toBe("available");
    expect(optimal.projectedIncome).toBe(days[29]?.income.p90);
    expect(optimal.projectedExpense).toBe(days[29]?.expense.p20);
  });
});

describe("deriveDiagnosisViewModel evidence-backed action plan (financial-diagnosis T18, S25)", () => {
  function avoidableGroup(args: {
    readonly key: string;
    readonly label?: string;
    readonly total: string;
    readonly detectors: readonly (
      | "ant"
      | "recurring_charge"
      | "monthly_recurring"
      | "concentration"
      | "growth"
    )[];
    readonly groupKind?: "merchant" | "category";
  }) {
    return {
      detectors: [...args.detectors] as (
        | "ant"
        | "recurring_charge"
        | "monthly_recurring"
        | "concentration"
        | "growth"
      )[],
      groupKind: args.groupKind ?? ("merchant" as const),
      key: args.key,
      label: args.label ?? args.key,
      operationCount: 4,
      total: args.total,
      average: args.total,
      percentOfDiscretionary: 20,
      confidence: "high" as const,
      transactionIds: [`tx-${args.key}`],
    };
  }

  function avoidableInput(
    groups: readonly ReturnType<typeof avoidableGroup>[],
  ): NonNullable<DiagnosisDerivationInput["avoidableExpenses"]> {
    return ready({
      period,
      totalDiscretionary: "1000.00",
      potentialSavings: groups
        .reduce((sum, group) => sum + Number(group.total), 0)
        .toFixed(2),
      groups: [...groups],
    });
  }

  function recurringGroup(args: {
    readonly key: string;
    readonly label?: string;
    readonly cadence: "weekly" | "biweekly" | "monthly" | "quarterly" | "irregular";
    readonly typicalAmount: string;
    readonly classification?: "fixed" | "variable";
    readonly kind?: "income" | "expense";
    readonly groupKind?: "merchant" | "category";
  }) {
    return {
      groupKind: args.groupKind ?? ("merchant" as const),
      key: args.key,
      label: args.label ?? args.key,
      kind: args.kind ?? ("expense" as const),
      classification: args.classification ?? ("fixed" as const),
      cadence: args.cadence,
      typicalAmount: args.typicalAmount,
      occurrences: 6,
      transactionIds: [`tx-${args.key}`],
    };
  }

  function recurringInput(
    groups: readonly ReturnType<typeof recurringGroup>[],
  ): NonNullable<DiagnosisDerivationInput["recurringFlows"]> {
    return ready({
      currency: "PEN",
      window: { from: "2025-12-01", to: "2026-11-30" },
      lookbackMonths: 12,
      groups: [...groups],
    });
  }

  function restaurantRatioAnomaly(overrides: Record<string, unknown> = {}) {
    return {
      type: "restaurant_delivery_income_ratio" as const,
      key: "restaurant_delivery",
      label: "Restaurantes + Delivery",
      severity: "medium" as const,
      currency: "PEN",
      period: { from: "2025-12-01", to: "2026-11-30" },
      thresholdPercent: "10.00",
      income: "50000.00",
      restaurantTotal: "5200.00",
      deliveryTotal: "1800.00",
      combinedTotal: "7000.00",
      ratioPercent: "14.00",
      categories: [
        {
          key: "restaurants",
          categoryId: "cat-restaurants",
          categoryLabel: "Restaurantes",
          total: "5200.00",
          occurrences: 26,
          transactionIds: ["tx-r-1"],
        },
      ],
      transactionIds: ["tx-r-1"],
      ...overrides,
    };
  }

  function anomaliesInput(
    anomalies: readonly unknown[],
    lookbackMonths = 12,
  ): NonNullable<DiagnosisDerivationInput["anomalies"]> {
    return ready({
      currency: "PEN",
      window: { from: "2025-12-01", to: "2026-11-30" },
      lookbackMonths,
      anomalies: anomalies as never,
    });
  }

  function optimizationWithAllocations(
    allocations: readonly {
      readonly debtId: string;
      readonly name: string;
      readonly amount: string;
      readonly annualRatePercent?: string;
      readonly monthlyInterestAvoided: string;
    }[],
  ): NonNullable<DiagnosisDerivationInput["optimization"]> {
    const base = optimizationPositive();
    return ready({
      ...base,
      debtAllocations: allocations.map((allocation) => ({
        debtId: allocation.debtId,
        name: allocation.name,
        amount: allocation.amount,
        annualRatePercent: allocation.annualRatePercent ?? "24.00",
        remainingBalance: "4800.00",
        monthlyInterestAvoided: allocation.monthlyInterestAvoided,
      })),
      monthlyInterestAvoided: allocations[0]?.monthlyInterestAvoided ?? "0.00",
    });
  }

  function inputWithEvidence(
    overrides: Partial<DiagnosisDerivationInput>,
  ): DiagnosisDerivationInput {
    return {
      ...positiveInput(),
      anomalies: anomaliesInput([]),
      recurringFlows: recurringInput([]),
      ...overrides,
    };
  }

  it("returns zero actions when evidence is insufficient, even when legacy liquidity/savings/debt signals are unfavorable", () => {
    const model = deriveDiagnosisViewModel(
      inputWithEvidence({
        monthlySavings: ready({
          ...monthlySavingsPositive(),
          observedRate: "10.00",
        }),
        optimization: optimizationWithAllocations([]),
        avoidableExpenses: avoidableInput([
          avoidableGroup({
            key: "one-off",
            total: "500.00",
            detectors: ["concentration"],
          }),
        ]),
      }),
    );

    expect(model.actions).toEqual([]);
    expect(model.actions.map((action) => action.id)).not.toContain("protect-liquidity");
    expect(model.actions.map((action) => action.id)).not.toContain("increase-savings");
  });

  it("derives a debt candidate from monthlyInterestAvoided with the exact debt object and payment evidence", () => {
    const model = deriveDiagnosisViewModel(
      inputWithEvidence({
        optimization: optimizationWithAllocations([
          {
            debtId: "debt-1",
            name: "Préstamo personal",
            amount: "200.00",
            annualRatePercent: "24.00",
            monthlyInterestAvoided: "4.00",
          },
        ]),
        avoidableExpenses: avoidableInput([]),
      }),
    );

    expect(model.actions).toEqual([
      expect.objectContaining({
        id: "debt-interest:debt-1",
        kind: "debt_interest",
        objectKind: "debt",
        objectLabel: "Préstamo personal",
        monthlySavings: "4.00",
        referenceId: "debt-1",
        evidence: expect.objectContaining({
          type: "debt_interest",
          paymentAmount: "200.00",
          annualRatePercent: "24.00",
          monthlyInterestAvoided: "4.00",
        }),
      }),
    ]);
  });

  it("sorts debt, avoidable and ratio candidates strictly by estimated monthly savings descending", () => {
    const model = deriveDiagnosisViewModel(
      inputWithEvidence({
        optimization: optimizationWithAllocations([
          {
            debtId: "debt-low",
            name: "Deuda baja",
            amount: "500.00",
            monthlyInterestAvoided: "50.00",
          },
        ]),
        avoidableExpenses: avoidableInput([
          avoidableGroup({ key: "cafe", label: "Café", total: "250.00", detectors: ["ant"] }),
        ]),
        anomalies: anomaliesInput([restaurantRatioAnomaly()]),
      }),
    );

    expect(model.actions.map((action) => [action.kind, action.monthlySavings])).toEqual([
      ["avoidable_expense", "250.00"],
      ["restaurant_delivery_ratio", "166.67"],
      ["debt_interest", "50.00"],
    ]);
  });

  it("computes the restaurant+delivery monthly reduction exactly from the threshold excess over the evidence lookback months", () => {
    const model = deriveDiagnosisViewModel(
      inputWithEvidence({
        optimization: optimizationWithAllocations([]),
        avoidableExpenses: avoidableInput([]),
        anomalies: anomaliesInput([restaurantRatioAnomaly()]),
      }),
    );

    expect(model.actions).toEqual([
      expect.objectContaining({
        kind: "restaurant_delivery_ratio",
        objectKind: "concept",
        objectLabel: "Restaurantes + Delivery",
        monthlySavings: "166.67",
        evidence: expect.objectContaining({
          type: "restaurant_delivery_ratio",
          thresholdPercent: "10.00",
          income: "50000.00",
          combinedTotal: "7000.00",
          ratioPercent: "14.00",
          lookbackMonths: 12,
        }),
      }),
    ]);
  });

  it("truncates more than five candidates to the five largest monthly savings amounts", () => {
    const groups = ["600.00", "500.00", "400.00", "300.00", "200.00", "100.00"].map(
      (total, index) =>
        avoidableGroup({
          key: `merchant-${index}`,
          label: `Merchant ${index}`,
          total,
          detectors: ["ant"],
        }),
    );
    const model = deriveDiagnosisViewModel(
      inputWithEvidence({
        optimization: optimizationWithAllocations([
          {
            debtId: "debt-small",
            name: "Deuda pequeña",
            amount: "100.00",
            monthlyInterestAvoided: "4.00",
          },
        ]),
        avoidableExpenses: avoidableInput(groups),
      }),
    );

    expect(model.actions).toHaveLength(5);
    expect(model.actions.map((action) => action.monthlySavings)).toEqual([
      "600.00",
      "500.00",
      "400.00",
      "300.00",
      "200.00",
    ]);
    expect(model.actions.some((action) => action.monthlySavings === "100.00")).toBe(false);
  });

  it("keeps exact monetary ties stable in evidence-source order without inventing a secondary tie-break", () => {
    const model = deriveDiagnosisViewModel(
      inputWithEvidence({
        optimization: optimizationWithAllocations([
          {
            debtId: "debt-tie",
            name: "Deuda empate",
            amount: "1000.00",
            monthlyInterestAvoided: "100.00",
          },
        ]),
        avoidableExpenses: avoidableInput([
          avoidableGroup({ key: "tie-merchant", label: "Comercio empate", total: "100.00", detectors: ["ant"] }),
        ]),
        anomalies: anomaliesInput([
          restaurantRatioAnomaly({
            income: "50000.00",
            combinedTotal: "6200.00",
            ratioPercent: "12.40",
          }),
        ]),
      }),
    );

    expect(model.actions.map((action) => action.kind)).toEqual([
      "debt_interest",
      "avoidable_expense",
      "restaurant_delivery_ratio",
    ]);
    expect(model.actions.map((action) => action.monthlySavings)).toEqual([
      "100.00",
      "100.00",
      "100.00",
    ]);
  });

  it("omits candidates whose amount, object label or arithmetic evidence is missing or malformed", () => {
    const model = deriveDiagnosisViewModel(
      inputWithEvidence({
        optimization: optimizationWithAllocations([
          {
            debtId: "debt-invalid",
            name: "Deuda inválida",
            amount: "200.00",
            monthlyInterestAvoided: "not-a-decimal",
          },
          {
            debtId: "debt-zero",
            name: "Deuda cero",
            amount: "200.00",
            monthlyInterestAvoided: "0.00",
          },
          {
            debtId: "debt-empty-name",
            name: "",
            amount: "200.00",
            monthlyInterestAvoided: "5.00",
          },
        ]),
        avoidableExpenses: avoidableInput([
          avoidableGroup({ key: "bad-total", total: "abc", detectors: ["ant"] }),
          avoidableGroup({ key: "zero-total", total: "0.00", detectors: ["ant"] }),
          avoidableGroup({ key: "empty-label", label: "", total: "50.00", detectors: ["ant"] }),
        ]),
        anomalies: anomaliesInput([
          restaurantRatioAnomaly({ income: "not-a-decimal" }),
        ]),
      }),
    );

    expect(model.actions).toEqual([]);
  });

  it("uses avoidable groups only when ant, recurring-charge or monthly-recurring evidence supports a monthly estimate", () => {
    const model = deriveDiagnosisViewModel(
      inputWithEvidence({
        optimization: optimizationWithAllocations([]),
        avoidableExpenses: avoidableInput([
          avoidableGroup({ key: "ant", total: "30.00", detectors: ["ant"] }),
          avoidableGroup({ key: "charge", total: "40.00", detectors: ["recurring_charge"] }),
          avoidableGroup({ key: "cat-subscriptions", label: "Suscripciones", total: "50.00", detectors: ["monthly_recurring"], groupKind: "category" }),
          avoidableGroup({ key: "growth", total: "500.00", detectors: ["growth"] }),
          avoidableGroup({ key: "concentration", total: "400.00", detectors: ["concentration"] }),
        ]),
      }),
    );

    expect(model.actions.map((action) => action.referenceId)).toEqual([
      "cat-subscriptions",
      "charge",
      "ant",
    ]);
    expect(model.actions[0]).toMatchObject({
      objectKind: "category",
      objectLabel: "Suscripciones",
    });
    expect(model.actions.every((action) => action.kind === "avoidable_expense")).toBe(true);
  });

  it("normalizes fixed recurring charges by cadence when the avoidable report proves they are discretionary", () => {
    const model = deriveDiagnosisViewModel(
      inputWithEvidence({
        optimization: optimizationWithAllocations([]),
        avoidableExpenses: avoidableInput([
          avoidableGroup({ key: "gym", label: "Gimnasio", total: "40.00", detectors: ["concentration"] }),
          avoidableGroup({ key: "disney", label: "Disney+", total: "107.70", detectors: ["concentration"] }),
        ]),
        recurringFlows: recurringInput([
          recurringGroup({ key: "gym", label: "Gimnasio", cadence: "weekly", typicalAmount: "10.00" }),
          recurringGroup({ key: "disney", label: "Disney+", cadence: "quarterly", typicalAmount: "35.90" }),
        ]),
      }),
    );

    expect(model.actions.map((action) => [action.objectLabel, action.kind, action.monthlySavings])).toEqual([
      ["Gimnasio", "recurring_fixed_charge", "43.33"],
      ["Disney+", "recurring_fixed_charge", "11.97"],
    ]);
    expect(model.actions[1]?.evidence).toEqual(
      expect.objectContaining({
        type: "recurring_fixed_charge",
        cadence: "quarterly",
        typicalAmount: "35.90",
        avoidableTotal: "107.70",
      }),
    );
  });

  it("omits recurring fixed charges without discretionary/cancelable evidence or with variable/irregular cadence evidence", () => {
    const model = deriveDiagnosisViewModel(
      inputWithEvidence({
        optimization: optimizationWithAllocations([]),
        avoidableExpenses: avoidableInput([
          avoidableGroup({ key: "irregular", label: "Cargo irregular", total: "80.00", detectors: ["concentration"] }),
        ]),
        recurringFlows: recurringInput([
          recurringGroup({ key: "rent", label: "Renta", cadence: "monthly", typicalAmount: "900.00" }),
          recurringGroup({ key: "irregular", label: "Cargo irregular", cadence: "irregular", typicalAmount: "80.00" }),
          recurringGroup({ key: "variable", label: "Variable", cadence: "monthly", typicalAmount: "20.00", classification: "variable" }),
        ]),
      }),
    );

    expect(model.actions).toEqual([]);
  });
});

describe("deriveDiagnosisViewModel duplicate charge consolidation by concept (financial-diagnosis T19, S21/S26)", () => {
  function combiCluster(args: {
    readonly amount: string;
    readonly occurrences: number;
    readonly firstDate: string;
    readonly lastDate: string;
    readonly severity: "low" | "medium" | "high";
    readonly idPrefix: string;
    readonly conceptKey?: string;
    readonly conceptLabel?: string;
    readonly groupKind?: "merchant" | "category";
    readonly categoryId?: string | null;
    readonly categoryLabel?: string | null;
  }) {
    const ids = Array.from(
      { length: args.occurrences },
      (_, index) => `${args.idPrefix}-${index + 1}`,
    );
    return {
      type: "duplicate_charge" as const,
      groupKind: args.groupKind ?? ("merchant" as const),
      key: args.conceptKey ?? "combi",
      label: args.conceptLabel ?? "Combi",
      severity: args.severity,
      amount: args.amount,
      occurrences: args.occurrences,
      firstTransactionId: ids[0]!,
      firstDate: args.firstDate,
      secondTransactionId: ids[1] ?? ids[0]!,
      secondDate: args.firstDate,
      lastTransactionId: ids[ids.length - 1]!,
      lastDate: args.lastDate,
      daysApart: 1,
      categoryId: args.categoryId === undefined ? "cat-transport" : args.categoryId,
      categoryLabel:
        args.categoryLabel === undefined ? "Transporte" : args.categoryLabel,
      transactionIds: ids,
    };
  }

  /**
   * The reproduced L79 defect shape: `combi` surfaces as three distinct
   * duplicate_charge clusters — different amounts and time windows —
   * 5.00 (low), 19.00 (high) and 16.50 (medium).
   */
  function combiThreeClusters() {
    return [
      combiCluster({
        amount: "5.00",
        occurrences: 2,
        firstDate: "2026-10-02",
        lastDate: "2026-10-05",
        severity: "low",
        idPrefix: "tx-c5",
      }),
      combiCluster({
        amount: "19.00",
        occurrences: 3,
        firstDate: "2026-11-01",
        lastDate: "2026-11-10",
        severity: "high",
        idPrefix: "tx-c19",
      }),
      combiCluster({
        amount: "16.50",
        occurrences: 2,
        firstDate: "2026-09-14",
        lastDate: "2026-09-16",
        severity: "medium",
        idPrefix: "tx-c16",
      }),
    ];
  }

  function inputWithAnomalies(anomalies: readonly unknown[]): DiagnosisDerivationInput {
    return {
      ...positiveInput(),
      anomalies: ready({
        currency: "PEN",
        window: { from: "2025-12-01", to: "2026-11-30" },
        lookbackMonths: 12,
        anomalies: anomalies as never,
      }),
    };
  }

  it("consolidates the three combi-like clusters into exactly one visible duplicate alert for the concept", () => {
    const model = deriveDiagnosisViewModel(
      inputWithAnomalies(combiThreeClusters()),
    );

    const duplicates = model.alerts.filter(
      (alert) => alert.type === "duplicate_charge",
    );
    expect(duplicates).toHaveLength(1);
    // One alert total — no second or third combi card survives.
    expect(model.alerts).toHaveLength(1);
    expect(duplicates[0]!.label).toBe("Combi");
  });

  it("keeps distinct concepts as separate visible alerts", () => {
    const model = deriveDiagnosisViewModel(
      inputWithAnomalies([
        ...combiThreeClusters(),
        combiCluster({
          amount: "8.00",
          occurrences: 2,
          firstDate: "2026-11-02",
          lastDate: "2026-11-03",
          severity: "low",
          idPrefix: "tx-taxi",
          conceptKey: "taxi",
          conceptLabel: "Taxi",
        }),
      ]),
    );

    const duplicates = model.alerts.filter(
      (alert) => alert.type === "duplicate_charge",
    );
    expect(duplicates).toHaveLength(2);
    expect(duplicates.map((alert) => alert.label).sort()).toEqual([
      "Combi",
      "Taxi",
    ]);
  });

  it("never merges non-duplicate types nor different group identities of the same key", () => {
    const spike = {
      type: "spending_spike" as const,
      groupKind: "merchant" as const,
      key: "combi",
      label: "Combi",
      severity: "high" as const,
      categoryId: "cat-transport",
      categoryLabel: "Transporte",
      amount: "90.00",
      date: "2026-11-12",
      transactionId: "tx-spike-combi",
      baselineMedian: "10.00",
      q1: "8.00",
      q3: "12.00",
      iqr: "4.00",
      upperFence: "18.00",
      occurrences: 5,
      transactionIds: ["tx-spike-combi"],
    };
    const categoryCluster = combiCluster({
      amount: "5.00",
      occurrences: 2,
      firstDate: "2026-10-02",
      lastDate: "2026-10-05",
      severity: "low",
      idPrefix: "tx-catdup",
      groupKind: "category",
    });
    const model = deriveDiagnosisViewModel(
      inputWithAnomalies([...combiThreeClusters(), spike, categoryCluster]),
    );

    // merchant:combi consolidated (1) + category:combi separate identity
    // (1) + the spike (1) — the spike is never merged into duplicates.
    expect(model.alerts).toHaveLength(3);
    expect(
      model.alerts.filter((alert) => alert.type === "duplicate_charge"),
    ).toHaveLength(2);
    expect(
      model.alerts.filter((alert) => alert.type === "spending_spike"),
    ).toHaveLength(1);
  });

  it("takes the highest underlying severity as the consolidated severity", () => {
    const model = deriveDiagnosisViewModel(
      inputWithAnomalies(combiThreeClusters()),
    );

    // low + high + medium → critical (the high cluster dominates).
    expect(model.alerts[0]!.severity).toBe("critical");
  });

  it("uses the most recent cluster end date as the consolidated recency", () => {
    const model = deriveDiagnosisViewModel(
      inputWithAnomalies(combiThreeClusters()),
    );

    expect(model.alerts[0]!.date).toBe("2026-11-10");
  });

  it("carries every underlying transaction id in cluster order", () => {
    const model = deriveDiagnosisViewModel(
      inputWithAnomalies(combiThreeClusters()),
    );

    expect(model.alerts[0]!.transactionIds).toEqual([
      "tx-c5-1",
      "tx-c5-2",
      "tx-c19-1",
      "tx-c19-2",
      "tx-c19-3",
      "tx-c16-1",
      "tx-c16-2",
    ]);
  });

  it("leaves the aggregate amount null for multi-cluster concepts instead of inventing a sum", () => {
    const model = deriveDiagnosisViewModel(
      inputWithAnomalies(combiThreeClusters()),
    );

    // 5.00 + 19.00 + 16.50 clusters have no unambiguous aggregate
    // semantics — the per-cluster amounts live in the detail breakdown.
    expect(model.alerts[0]!.amount).toBeNull();
  });

  it("preserves the per-cluster evidence breakdown by amount, window and occurrences without blending", () => {
    const model = deriveDiagnosisViewModel(
      inputWithAnomalies(combiThreeClusters()),
    );

    const alert = model.alerts[0]!;
    expect(alert.evidence).toEqual({
      type: "duplicate_charge",
      // Totals across the concept: 2 + 3 + 2 occurrences, earliest
      // first date and latest cluster end.
      occurrences: 7,
      firstDate: "2026-09-14",
      lastDate: "2026-11-10",
      categoryId: "cat-transport",
      categoryLabel: "Transporte",
      clusters: [
        {
          amount: "5.00",
          occurrences: 2,
          firstDate: "2026-10-02",
          lastDate: "2026-10-05",
          transactionIds: ["tx-c5-1", "tx-c5-2"],
        },
        {
          amount: "19.00",
          occurrences: 3,
          firstDate: "2026-11-01",
          lastDate: "2026-11-10",
          transactionIds: ["tx-c19-1", "tx-c19-2", "tx-c19-3"],
        },
        {
          amount: "16.50",
          occurrences: 2,
          firstDate: "2026-09-14",
          lastDate: "2026-09-16",
          transactionIds: ["tx-c16-1", "tx-c16-2"],
        },
      ],
    });
  });

  it("keeps the single-cluster behavior: exact amount preserved and a one-entry breakdown", () => {
    const model = deriveDiagnosisViewModel(
      inputWithAnomalies([
        combiCluster({
          amount: "18.00",
          occurrences: 3,
          firstDate: "2026-11-03",
          lastDate: "2026-11-06",
          severity: "high",
          idPrefix: "tx-dup",
        }),
      ]),
    );

    const alert = model.alerts[0]!;
    // One cluster is its own unambiguous impact amount — preserved.
    expect(alert.amount).toBe("18.00");
    // Recency is the cluster end date, not the first charge.
    expect(alert.date).toBe("2026-11-06");
    expect(alert.evidence).toMatchObject({
      type: "duplicate_charge",
      occurrences: 3,
      clusters: [
        {
          amount: "18.00",
          occurrences: 3,
          firstDate: "2026-11-03",
          lastDate: "2026-11-06",
          transactionIds: ["tx-dup-1", "tx-dup-2", "tx-dup-3"],
        },
      ],
    });
  });

  it("feeds the T14 priority ordering with the consolidated severity, impact and recency", () => {
    const spike = {
      type: "spending_spike" as const,
      groupKind: "merchant" as const,
      key: "ocio",
      label: "Gasto inusual en ocio",
      severity: "medium" as const,
      categoryId: null,
      categoryLabel: null,
      amount: "100.00",
      date: "2026-11-12",
      transactionId: "tx-spike",
      baselineMedian: "40.00",
      q1: "30.00",
      q3: "50.00",
      iqr: "20.00",
      upperFence: "80.00",
      occurrences: 6,
      transactionIds: ["tx-spike"],
    };
    const model = deriveDiagnosisViewModel(
      inputWithAnomalies([spike, ...combiThreeClusters()]),
    );

    // The consolidated combi alert is critical (high cluster); the
    // medium spike is attention — severity ordering still leads.
    expect(model.alerts.map((alert) => alert.type)).toEqual([
      "duplicate_charge",
      "spending_spike",
    ]);
    expect(model.alerts.map((alert) => alert.severity)).toEqual([
      "critical",
      "attention",
    ]);
  });

  it("never fabricates a category for the consolidated alert when every cluster lacks one", () => {
    const model = deriveDiagnosisViewModel(
      inputWithAnomalies(
        combiThreeClusters().map((cluster) => ({
          ...cluster,
          categoryId: null,
          categoryLabel: null,
        })),
      ),
    );

    expect(model.alerts[0]!.evidence).toMatchObject({
      categoryId: null,
      categoryLabel: null,
    });
  });
});
