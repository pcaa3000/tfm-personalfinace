import { afterEach, describe, expect, it, vi } from "vitest";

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

const fetchMock = vi.fn<typeof fetch>(
  async () =>
    new Response(JSON.stringify({}), {
      status: 200,
      headers: { "content-type": "application/json" },
    }),
);

vi.stubGlobal("fetch", fetchMock);

afterEach(() => {
  fetchMock.mockClear();
});

function calledUrl(index = 0): string {
  const call = fetchMock.mock.calls[index];
  if (!call) throw new Error("fetch was not called");
  return String(call[0]);
}

describe("diagnosis report clients (financial-diagnosis T2, S13)", () => {
  it("fetches monthly savings with the exact currency/year/month query", async () => {
    await fetchDiagnosisMonthlySavings({ currency: "PEN", year: 2026, month: 11 });

    expect(calledUrl()).toBe(
      "/api/v1/reports/monthly-savings?currency=PEN&year=2026&month=11",
    );
  });

  it("fetches expenses by category with the exact period query", async () => {
    await fetchDiagnosisExpensesByCategory({ currency: "USD", year: 2026, month: 10 });

    expect(calledUrl()).toBe(
      "/api/v1/reports/expenses-by-category?currency=USD&year=2026&month=10",
    );
  });

  it("fetches cash flow and avoidable expenses through the existing report endpoints", async () => {
    await fetchDiagnosisCashFlowReport({ currency: "PEN", year: 2026, month: 11 });
    await fetchDiagnosisAvoidableExpenses({ currency: "PEN", year: 2026, month: 11 });

    expect(calledUrl(0)).toBe(
      "/api/v1/reports/cash-flow?currency=PEN&year=2026&month=11",
    );
    expect(calledUrl(1)).toBe(
      "/api/v1/reports/avoidable-expenses?currency=PEN&year=2026&month=11",
    );
  });

  it("fetches the per-currency balance and savings reads without creating diagnosis-specific backend endpoints", async () => {
    await fetchDiagnosisBalance();
    await fetchDiagnosisSavingsSummary();
    await fetchDiagnosisGoals();

    expect(calledUrl(0)).toBe("/api/v1/balance");
    expect(calledUrl(1)).toBe("/api/v1/savings/summary");
    expect(calledUrl(2)).toBe("/api/v1/savings/goals");
  });

  it("fetches the existing budgets summary endpoint for the budget-discipline indicator (financial-diagnosis T21, S27)", async () => {
    await fetchDiagnosisBudgetSummary();

    expect(calledUrl()).toBe("/api/v1/budgets/summary");
  });
});

describe("diagnosis insights clients (financial-diagnosis T2, S13)", () => {
  it("fetches forecast bands for one currency and the requested horizon", async () => {
    await fetchDiagnosisForecast({ currency: "PEN", horizonDays: 30 });

    expect(calledUrl()).toBe(
      "/api/v1/insights/forecast?currency=PEN&horizonDays=30",
    );
  });

  it("fetches optimization inputs for exactly one currency", async () => {
    await fetchDiagnosisOptimization({ currency: "USD" });

    expect(calledUrl()).toBe("/api/v1/insights/optimize?currency=USD");
  });

  it("passes recurring-flows lookbackMonths only when supplied", async () => {
    await fetchDiagnosisRecurringFlows({ currency: "PEN", lookbackMonths: 6 });
    await fetchDiagnosisRecurringFlows({ currency: "PEN" });

    expect(calledUrl(0)).toBe(
      "/api/v1/insights/recurring-flows?currency=PEN&lookbackMonths=6",
    );
    expect(calledUrl(1)).toBe("/api/v1/insights/recurring-flows?currency=PEN");
  });

  it("fetches anomalies for one currency with the requested lookback", async () => {
    await fetchDiagnosisAnomalies({ currency: "USD", lookbackMonths: 12 });

    expect(calledUrl()).toBe(
      "/api/v1/insights/anomalies?currency=USD&lookbackMonths=12",
    );
  });

  it("fetches weekly cash flow with the exact currency/year/month query", async () => {
    await fetchDiagnosisWeeklyCashFlow({ currency: "PEN", year: 2026, month: 11 });

    expect(calledUrl()).toBe(
      "/api/v1/reports/weekly-cash-flow?currency=PEN&year=2026&month=11",
    );
  });

  it("returns the typed weekly payload with decimal strings, ISO week bounds and partial flags", async () => {
    fetchMock.mockImplementationOnce(
      async () =>
        new Response(
          JSON.stringify({
            period: {
              from: "2026-11-01",
              to: "2026-11-30",
              currency: "PEN",
              periodStatus: "provisional",
            },
            weeks: [
              {
                from: "2026-11-01",
                to: "2026-11-01",
                income: "100.00",
                expense: "40.00",
                netFlow: "60.00",
                isPartial: true,
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    );

    const view = await fetchDiagnosisWeeklyCashFlow({
      currency: "PEN",
      year: 2026,
      month: 11,
    });

    expect(view.period.currency).toBe("PEN");
    expect(view.weeks).toEqual([
      {
        from: "2026-11-01",
        to: "2026-11-01",
        income: "100.00",
        expense: "40.00",
        netFlow: "60.00",
        isPartial: true,
      },
    ]);
  });

  it("carries the additive zero-crossing evidence of the forecast contract (financial-diagnosis T17, S24)", async () => {
    fetchMock.mockImplementationOnce(
      async () =>
        new Response(
          JSON.stringify({
            cached: false,
            forecast: {
              currency: "PEN",
              zeroCrossing: {
                band: "p50",
                currency: "PEN",
                date: "2026-12-01",
                daysAhead: 16,
              },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    );

    const view = await fetchDiagnosisForecast({ currency: "PEN", horizonDays: 90 });

    expect(view.forecast.zeroCrossing).toEqual({
      band: "p50",
      currency: "PEN",
      date: "2026-12-01",
      daysAhead: 16,
    });
  });

  it("uses the shared request auth path", async () => {
    const { setAccessTokenProvider } = await import("../ledger/api");
    setAccessTokenProvider(async () => "token-abc");
    try {
      await fetchDiagnosisOptimization({ currency: "PEN" });

      const headers = new Headers(fetchMock.mock.calls[0]?.[1]?.headers);
      expect(headers.get("authorization")).toBe("Bearer token-abc");
    } finally {
      setAccessTokenProvider(null);
    }
  });
});

describe("diagnosis monthly-balance-change client (financial-diagnosis T17, S24)", () => {
  it("fetches the previous complete month balance change scoped to exactly one currency, without a year/month query — the backend resolves the period", async () => {
    await fetchDiagnosisMonthlyBalanceChange({ currency: "USD" });

    expect(calledUrl()).toBe(
      "/api/v1/reports/monthly-balance-change?currency=USD",
    );
  });

  it("returns the typed payload with decimal strings, the signed difference and the resolved closed period", async () => {
    fetchMock.mockImplementationOnce(
      async () =>
        new Response(
          JSON.stringify({
            period: {
              from: "2026-10-01",
              to: "2026-10-31",
              currency: "PEN",
              periodStatus: "closed",
            },
            openingBalance: "3000.00",
            closingBalance: "2650.00",
            difference: "-350.00",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    );

    const view = await fetchDiagnosisMonthlyBalanceChange({ currency: "PEN" });

    expect(view.period).toEqual({
      from: "2026-10-01",
      to: "2026-10-31",
      currency: "PEN",
      periodStatus: "closed",
    });
    expect(view.openingBalance).toBe("3000.00");
    expect(view.closingBalance).toBe("2650.00");
    expect(view.difference).toBe("-350.00");
  });
});
