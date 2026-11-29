// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  fetchDiagnosisAnomalies,
  fetchDiagnosisAvoidableExpenses,
  fetchDiagnosisBalance,
  fetchDiagnosisBudgetSummary,
  fetchDiagnosisCashFlowReport,
  fetchDiagnosisExpensesByCategory,
  fetchDiagnosisForecast,
  fetchDiagnosisGoals,
  fetchDiagnosisMonthlyBalanceChange,
  fetchDiagnosisMonthlySavings,
  fetchDiagnosisOptimization,
  fetchDiagnosisRecurringFlows,
  fetchDiagnosisSavingsSummary,
  fetchDiagnosisWeeklyCashFlow,
} from "./api";
import { useDiagnosisViewModel } from "./use-diagnosis-view-model";

/**
 * financial-diagnosis T3–T7 integration (S13–S15): the TanStack Query
 * composition must fetch the existing typed endpoint clients scoped to
 * exactly one currency, re-fetch only that currency on switch, never
 * consolidate currencies and derive the view model through
 * `deriveDiagnosisViewModel` — honestly surfacing loading/error/empty.
 */
vi.mock("./api", () => ({
  fetchDiagnosisMonthlySavings: vi.fn(),
  fetchDiagnosisExpensesByCategory: vi.fn(),
  fetchDiagnosisCashFlowReport: vi.fn(),
  fetchDiagnosisAvoidableExpenses: vi.fn(),
  fetchDiagnosisBalance: vi.fn(),
  fetchDiagnosisSavingsSummary: vi.fn(),
  fetchDiagnosisGoals: vi.fn(),
  fetchDiagnosisForecast: vi.fn(),
  fetchDiagnosisRecurringFlows: vi.fn(),
  fetchDiagnosisAnomalies: vi.fn(),
  fetchDiagnosisOptimization: vi.fn(),
  fetchDiagnosisWeeklyCashFlow: vi.fn(),
  fetchDiagnosisMonthlyBalanceChange: vi.fn(),
  fetchDiagnosisBudgetSummary: vi.fn(),
}));

const mocked = {
  monthlySavings: vi.mocked(fetchDiagnosisMonthlySavings),
  expensesByCategory: vi.mocked(fetchDiagnosisExpensesByCategory),
  cashFlow: vi.mocked(fetchDiagnosisCashFlowReport),
  avoidableExpenses: vi.mocked(fetchDiagnosisAvoidableExpenses),
  balance: vi.mocked(fetchDiagnosisBalance),
  savingsSummary: vi.mocked(fetchDiagnosisSavingsSummary),
  goals: vi.mocked(fetchDiagnosisGoals),
  forecast: vi.mocked(fetchDiagnosisForecast),
  recurringFlows: vi.mocked(fetchDiagnosisRecurringFlows),
  anomalies: vi.mocked(fetchDiagnosisAnomalies),
  optimization: vi.mocked(fetchDiagnosisOptimization),
  weeklyCashFlow: vi.mocked(fetchDiagnosisWeeklyCashFlow),
  monthlyBalanceChange: vi.mocked(fetchDiagnosisMonthlyBalanceChange),
  budgetSummary: vi.mocked(fetchDiagnosisBudgetSummary),
};

function period(currency: string) {
  return {
    from: "2026-11-01",
    to: "2026-11-30",
    currency,
    periodStatus: "provisional" as const,
  };
}

function monthlySavingsPositive(currency: string) {
  return {
    period: period(currency),
    income: "5000.00",
    expense: "3600.00",
    saved: "1400.00",
    observedRate: "28.00",
    note: null,
    deficit: null,
  };
}

function optimizationPositive(currency: string) {
  return {
    currency,
    state: "optimized" as const,
    inputs: {
      recoverableAmount: "250.00",
      period: period(currency),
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
          currency,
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

function expensesPositive(currency: string) {
  return {
    period: period(currency),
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
    ],
  };
}

function forecastPositive(currency: string) {
  return {
    cached: false,
    forecast: {
      currency,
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

function monthlyBalanceChangePositive(currency: string) {
  return {
    period: {
      from: "2026-10-01",
      to: "2026-10-31",
      currency,
      periodStatus: "closed" as const,
    },
    openingBalance: "3000.00",
    closingBalance: "3200.00",
    difference: "200.00",
  };
}

function weeklyCashFlowPositive(currency: string) {
  return {
    period: period(currency),
    weeks: [
      { from: "2026-11-01", to: "2026-11-01", income: "300.00", expense: "100.00", netFlow: "200.00", isPartial: true },
      { from: "2026-11-02", to: "2026-11-08", income: "1200.00", expense: "800.00", netFlow: "400.00", isPartial: false },
      { from: "2026-11-09", to: "2026-11-15", income: "0.00", expense: "650.00", netFlow: "-650.00", isPartial: false },
      { from: "2026-11-16", to: "2026-11-22", income: "1300.00", expense: "700.00", netFlow: "600.00", isPartial: false },
      { from: "2026-11-23", to: "2026-11-29", income: "1250.00", expense: "750.00", netFlow: "500.00", isPartial: false },
      { from: "2026-11-30", to: "2026-11-30", income: "950.00", expense: "500.00", netFlow: "450.00", isPartial: true },
    ],
  };
}

/** Positive fixtures for one currency — every endpoint in scope. */
function mockPositive(currency: string) {
  mocked.monthlySavings.mockImplementation(async (query) =>
    monthlySavingsPositive(query.currency),
  );
  mocked.expensesByCategory.mockImplementation(async (query) =>
    expensesPositive(query.currency),
  );
  mocked.cashFlow.mockImplementation(async (query) => ({
    period: period(query.currency),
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
  }));
  mocked.avoidableExpenses.mockImplementation(async (query) => ({
    period: period(query.currency),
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
        transactionIds: ["tx-1"],
      },
    ],
  }));
  mocked.balance.mockImplementation(async () => [
    {
      currency,
      initialBalance: "1000.00",
      income: "9000.00",
      expenses: "5800.00",
      net: "3200.00",
      balance: "4200.00",
    },
  ]);
  mocked.savingsSummary.mockImplementation(async () => ({
    currency,
    targetPercent: 20,
    accounts: [],
    excludedAccounts: [],
    recommendation: {
      recommendedPercent: 20,
      recommendedMinor: "100000",
      basis: "reference" as const,
      monthsWithData: 4,
    },
  }));
  mocked.goals.mockImplementation(async () => []);
  mocked.forecast.mockImplementation(async (query) =>
    forecastPositive(query.currency),
  );
  mocked.recurringFlows.mockImplementation(async (query) => ({
    currency: query.currency,
    window: { from: "2025-12-01", to: "2026-11-30" },
    lookbackMonths: 12,
    groups: [],
  }));
  mocked.anomalies.mockImplementation(async (query) => ({
    currency: query.currency,
    window: { from: "2025-12-01", to: "2026-11-30" },
    lookbackMonths: 12,
    anomalies: [],
  }));
  mocked.optimization.mockImplementation(async (query) =>
    optimizationPositive(query.currency),
  );
  mocked.weeklyCashFlow.mockImplementation(async (query) =>
    weeklyCashFlowPositive(query.currency),
  );
  mocked.monthlyBalanceChange.mockImplementation(async (query) =>
    monthlyBalanceChangePositive(query.currency),
  );
  // financial-diagnosis T21 (S27): the cross-currency budgets summary —
  // fetched once, never re-fetched on currency switch; the pure model
  // selects exactly the scoped currency group.
  mocked.budgetSummary.mockImplementation(async () => ({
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
  }));
}

function createWrapper() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return function Wrapper({ children }: { readonly children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
  };
}

const PERIOD_ARGS = { year: 2026, month: 11 } as const;

beforeEach(() => {
  vi.clearAllMocks();
});

describe("useDiagnosisViewModel query/derivation wiring (financial-diagnosis T3-T7 integration)", () => {
  it("fetches the existing endpoint clients scoped to the selected currency and derives the view model", async () => {
    mockPositive("PEN");
    const { result } = renderHook(
      () => useDiagnosisViewModel({ currency: "PEN", ...PERIOD_ARGS }),
      { wrapper: createWrapper() },
    );

    await waitFor(() => {
      expect(result.current.viewModel.lifecycle).toBe("ready");
    });

    const model = result.current.viewModel;
    expect(model.currency).toBe("PEN");
    expect(model.score.value).toBe(88);
    expect(model.score.availability).toBe("complete");
    expect(model.indicators.netFlow.availability).toBe("available");
    // financial-diagnosis T21 (S27): the budget-discipline indicator is
    // wired end-to-end — 3600.00 real expense vs 4000.00 budgeted is
    // exactly 90.00% consumed.
    expect(mocked.budgetSummary).toHaveBeenCalled();
    expect(model.indicators.budgetDiscipline).toMatchObject({
      availability: "available",
      value: "90.00",
      unit: "percent",
      score: 100,
    });
    expect(model.scenarios.availability).toBe("available");
    // financial-diagnosis T21 (S28): the scenario income/expense
    // projections arrive end-to-end from the additive forecast bands.
    if (model.scenarios.availability === "available") {
      const optimal = model.scenarios.items.find(
        (scenario) => scenario.key === "optimal",
      )!;
      expect(optimal).toMatchObject({
        projectedIncome: "5600.00",
        projectedExpense: "3000.00",
        cashFlowProjectionAvailability: "available",
      });
    }
    expect(model.distribution.availability).toBe("available");
    // T18 (S25): the composed queries feed the evidence-backed action
    // plan end-to-end — specific object, monthly savings estimate and
    // descending monetary priority, never the legacy generic catalog.
    expect(model.actions.map((action) => action.id)).toEqual([
      "avoidable-expense:merchant:cafe",
      "debt-interest:debt-1",
    ]);
    expect(model.actions[0]).toMatchObject({
      objectLabel: "Café",
      monthlySavings: "250.00",
    });

    // Every currency-parametrized client was scoped to PEN only.
    for (const fn of [
      mocked.monthlySavings,
      mocked.expensesByCategory,
      mocked.cashFlow,
      mocked.avoidableExpenses,
    ]) {
      expect(fn).toHaveBeenCalledWith(
        expect.objectContaining({ currency: "PEN", year: 2026, month: 11 }),
      );
    }
    // financial-diagnosis T17 (S24, L61): the horizon is 90 days so a
    // p50 zero crossing inside the <=90 attention band is detectable;
    // the chart projection stays sliced to exactly 30 days in the model.
    expect(mocked.forecast).toHaveBeenCalledWith(
      expect.objectContaining({ currency: "PEN", horizonDays: 90 }),
    );
    expect(mocked.monthlyBalanceChange).toHaveBeenCalledWith({
      currency: "PEN",
    });
    expect(mocked.optimization).toHaveBeenCalledWith({ currency: "PEN" });
    expect(mocked.recurringFlows).toHaveBeenCalledWith(
      expect.objectContaining({ currency: "PEN" }),
    );
    expect(mocked.anomalies).toHaveBeenCalledWith(
      expect.objectContaining({ currency: "PEN" }),
    );
    expect(mocked.weeklyCashFlow).toHaveBeenCalledWith(
      expect.objectContaining({ currency: "PEN", year: 2026, month: 11 }),
    );
  });

  it("exposes available weekly cash-flow drivers paired from the real endpoint series (T12, S4/S19)", async () => {
    mockPositive("PEN");
    const { result } = renderHook(
      () => useDiagnosisViewModel({ currency: "PEN", ...PERIOD_ARGS }),
      { wrapper: createWrapper() },
    );

    await waitFor(() => {
      expect(result.current.viewModel.cashFlowDrivers.availability).toBe(
        "available",
      );
    });

    const drivers = result.current.viewModel.cashFlowDrivers;
    if (drivers.availability !== "available") {
      throw new Error("drivers should be available");
    }
    expect(drivers.income).toHaveLength(6);
    expect(drivers.expense).toHaveLength(6);
    expect(drivers.income[0]).toEqual({
      from: "2026-11-01",
      to: "2026-11-01",
      isPartial: true,
      amount: "300.00",
    });
    expect(drivers.expense[0]?.amount).toBe("100.00");
  });

  it("re-fetches the weekly series for the newly selected currency on switch, never consolidating", async () => {
    mockPositive("PEN");
    const wrapper = createWrapper();
    const { result, rerender } = renderHook(
      ({ currency }: { readonly currency: string }) =>
        useDiagnosisViewModel({ currency, ...PERIOD_ARGS }),
      { wrapper, initialProps: { currency: "PEN" } },
    );

    await waitFor(() => {
      expect(result.current.viewModel.cashFlowDrivers.availability).toBe(
        "available",
      );
    });
    mocked.weeklyCashFlow.mockClear();

    rerender({ currency: "USD" });

    await waitFor(() => {
      expect(mocked.weeklyCashFlow).toHaveBeenCalledWith(
        expect.objectContaining({ currency: "USD", year: 2026, month: 11 }),
      );
    });
    // Every weekly call ever made carried exactly one currency — no
    // combined or currency-less query exists.
    for (const call of mocked.weeklyCashFlow.mock.calls) {
      const query = call[0] as { readonly currency: string };
      expect(query.currency).toBe("USD");
    }
    await waitFor(() => {
      expect(result.current.viewModel.cashFlowDrivers.availability).toBe(
        "available",
      );
    });
  });

  it("keeps the dashboard ready with honestly insufficient drivers when the weekly endpoint fails (S15/S19)", async () => {
    mockPositive("PEN");
    mocked.weeklyCashFlow.mockImplementation(async () => {
      throw new Error("weekly endpoint down");
    });
    const { result } = renderHook(
      () => useDiagnosisViewModel({ currency: "PEN", ...PERIOD_ARGS }),
      { wrapper: createWrapper() },
    );

    await waitFor(() => {
      expect(result.current.viewModel.lifecycle).toBe("ready");
    });
    expect(result.current.viewModel.cashFlowDrivers).toEqual({
      availability: "insufficient",
      reason: "source_unavailable",
      income: [],
      expense: [],
    });
  });

  it("re-fetches only the selected currency on switch and never consolidates", async () => {
    mockPositive("PEN");
    const wrapper = createWrapper();
    const { result, rerender } = renderHook(
      ({ currency }: { readonly currency: string }) =>
        useDiagnosisViewModel({ currency, ...PERIOD_ARGS }),
      { wrapper, initialProps: { currency: "PEN" } },
    );

    await waitFor(() => {
      expect(result.current.viewModel.lifecycle).toBe("ready");
    });
    expect(result.current.viewModel.currency).toBe("PEN");

    const balanceCallsBefore = mocked.balance.mock.calls.length;
    const summaryCallsBefore = mocked.savingsSummary.mock.calls.length;
    const goalsCallsBefore = mocked.goals.mock.calls.length;
    const budgetSummaryCallsBefore = mocked.budgetSummary.mock.calls.length;

    mocked.monthlySavings.mockClear();
    rerender({ currency: "USD" });

    await waitFor(() => {
      expect(mocked.monthlySavings).toHaveBeenCalledWith(
        expect.objectContaining({ currency: "USD" }),
      );
    });
    await waitFor(() => {
      expect(result.current.viewModel.currency).toBe("USD");
      expect(result.current.viewModel.lifecycle).toBe("ready");
    });

    // No fetch ever combined currencies: each call carries exactly one
    // currency, and no call mixes PEN with USD.
    for (const fn of [
      mocked.monthlySavings,
      mocked.expensesByCategory,
      mocked.cashFlow,
      mocked.forecast,
      mocked.optimization,
    ]) {
      for (const call of fn.mock.calls) {
        const query = call[0] as { readonly currency: string };
        expect(["PEN", "USD"]).toContain(query.currency);
      }
    }

    // Cross-currency endpoints (balance, savings summary, goals, budgets
    // summary) are not re-fetched by a currency switch: the model
    // re-filters their rows.
    expect(mocked.balance.mock.calls.length).toBe(balanceCallsBefore);
    expect(mocked.savingsSummary.mock.calls.length).toBe(summaryCallsBefore);
    expect(mocked.goals.mock.calls.length).toBe(goalsCallsBefore);
    expect(mocked.budgetSummary.mock.calls.length).toBe(
      budgetSummaryCallsBefore,
    );
  });

  it("exposes hero facts only from real endpoint data", async () => {
    mockPositive("PEN");
    const { result } = renderHook(
      () => useDiagnosisViewModel({ currency: "PEN", ...PERIOD_ARGS }),
      { wrapper: createWrapper() },
    );

    await waitFor(() => {
      expect(result.current.viewModel.lifecycle).toBe("ready");
    });
    expect(result.current.heroFacts).toEqual({
      income: "5000.00",
      essential: "2500.00",
      variable: "900.00",
    });
  });

  it("keeps hero facts null when the endpoints do not carry them", async () => {
    mockPositive("PEN");
    mocked.monthlySavings.mockImplementation(async (query) => ({
      ...monthlySavingsPositive(query.currency),
      income: "0.00",
      expense: "0.00",
      saved: "0.00",
      observedRate: null,
    }));
    mocked.expensesByCategory.mockImplementation(async (query) => ({
      period: period(query.currency),
      totalExpenses: "0.00",
      natureTotals: {},
      categories: [],
    }));
    const { result } = renderHook(
      () => useDiagnosisViewModel({ currency: "PEN", ...PERIOD_ARGS }),
      { wrapper: createWrapper() },
    );

    await waitFor(() => {
      expect(result.current.viewModel.lifecycle).toBe("ready");
    });
    expect(result.current.heroFacts.essential).toBeNull();
    expect(result.current.heroFacts.variable).toBeNull();
  });

  it("reports the loading lifecycle while core queries are pending", () => {
    for (const fn of Object.values(mocked)) {
      fn.mockImplementation(() => new Promise(() => {}) as never);
    }
    const { result } = renderHook(
      () => useDiagnosisViewModel({ currency: "PEN", ...PERIOD_ARGS }),
      { wrapper: createWrapper() },
    );
    expect(result.current.viewModel.lifecycle).toBe("loading");
  });

  it("reports the error lifecycle when a core query fails", async () => {
    mockPositive("PEN");
    mocked.monthlySavings.mockImplementation(async () => {
      throw new Error("boom");
    });
    const { result } = renderHook(
      () => useDiagnosisViewModel({ currency: "PEN", ...PERIOD_ARGS }),
      { wrapper: createWrapper() },
    );

    await waitFor(() => {
      expect(result.current.viewModel.lifecycle).toBe("error");
    });
  });
});

describe("useDiagnosisViewModel balance-alert wiring (financial-diagnosis T17, S24, L61)", () => {
  it("exposes the month-closed-worse alert when the previous complete month closed worse", async () => {
    mockPositive("PEN");
    mocked.monthlyBalanceChange.mockImplementation(async (query) => ({
      period: {
        from: "2026-10-01",
        to: "2026-10-31",
        currency: query.currency,
        periodStatus: "closed" as const,
      },
      openingBalance: "3000.00",
      closingBalance: "2650.00",
      difference: "-350.00",
    }));
    const { result } = renderHook(
      () => useDiagnosisViewModel({ currency: "PEN", ...PERIOD_ARGS }),
      { wrapper: createWrapper() },
    );

    await waitFor(() => {
      expect(result.current.viewModel.lifecycle).toBe("ready");
    });

    expect(mocked.monthlyBalanceChange).toHaveBeenCalledWith({
      currency: "PEN",
    });
    const alert = result.current.viewModel.alerts.find(
      (candidate) => candidate.type === "month_closed_worse",
    );
    expect(alert).toBeDefined();
    expect(alert!.severity).toBe("attention");
    expect(alert!.evidence).toMatchObject({
      type: "month_closed_worse",
      openingBalance: "3000.00",
      closingBalance: "2650.00",
      difference: "-350.00",
    });
  });

  it("exposes the critical projected zero-balance alert when the forecast p50 crossing is near", async () => {
    mockPositive("PEN");
    const baseForecast = forecastPositive("PEN");
    mocked.forecast.mockImplementation(async (query) => ({
      ...baseForecast,
      forecast: {
        ...baseForecast.forecast,
        currency: query.currency,
        zeroCrossing: {
          band: "p50" as const,
          currency: query.currency,
          date: "2026-11-25",
          daysAhead: 10,
        },
      },
    }));
    const { result } = renderHook(
      () => useDiagnosisViewModel({ currency: "PEN", ...PERIOD_ARGS }),
      { wrapper: createWrapper() },
    );

    await waitFor(() => {
      expect(result.current.viewModel.lifecycle).toBe("ready");
    });

    const alert = result.current.viewModel.alerts.find(
      (candidate) => candidate.type === "projected_zero_balance",
    );
    expect(alert).toBeDefined();
    expect(alert!.severity).toBe("critical");
  });

  it("re-fetches the monthly balance change for the newly selected currency on switch, never consolidating", async () => {
    mockPositive("PEN");
    const wrapper = createWrapper();
    const { result, rerender } = renderHook(
      ({ currency }: { readonly currency: string }) =>
        useDiagnosisViewModel({ currency, ...PERIOD_ARGS }),
      { wrapper, initialProps: { currency: "PEN" } },
    );

    await waitFor(() => {
      expect(result.current.viewModel.lifecycle).toBe("ready");
    });
    mocked.monthlyBalanceChange.mockClear();

    rerender({ currency: "USD" });

    await waitFor(() => {
      expect(mocked.monthlyBalanceChange).toHaveBeenCalledWith({
        currency: "USD",
      });
    });
    // Every call ever made carried exactly one currency — no combined
    // or currency-less query exists.
    for (const call of mocked.monthlyBalanceChange.mock.calls) {
      const query = call[0] as { readonly currency: string };
      expect(query.currency).toBe("USD");
    }
  });
});
