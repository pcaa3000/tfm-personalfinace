import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { useMemo } from "react";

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
import {
  deriveDiagnosisViewModel,
  type DiagnosisSource,
  type DiagnosisViewModel,
} from "./model";

/**
 * financial-diagnosis T3–T7 integration (S13, S15): TanStack Query
 * composition for the health dashboard. Every currency-parametrized
 * query is scoped to exactly the selected currency — a currency switch
 * changes the query keys, so only that currency is re-fetched and the
 * view model is re-derived for it alone. Currencies are never
 * consolidated (INV-DIN-06): cross-currency endpoints (balance rows,
 * savings summary, goals) are fetched once and the pure model filters
 * their rows per currency. Query keys deliberately match the keys the
 * reports/savings/insights pages already use, so the caches are shared
 * instead of duplicated.
 */

/**
 * The artboard projection horizon rendered by the chart: exactly 30
 * days (S5). The forecast request horizon is longer — 90 days — so
 * the zero-crossing evidence covers the full low-balance attention
 * band (financial-diagnosis T17, S24, decision L61: attention when
 * the central projection reaches zero within <=90 days); the pure
 * model slices the scenario series back to exactly 30 days, so the
 * rendered projection never changes length.
 */
export const DIAGNOSIS_FORECAST_HORIZON_DAYS = 30;
export const DIAGNOSIS_FORECAST_QUERY_HORIZON_DAYS = 90;

/**
 * Maps a TanStack Query result onto the model's explicit source states.
 * A disabled query (no currency yet) is pending, so it reads as
 * loading — honest, since the data genuinely has not arrived.
 */
function toSource<T>(query: UseQueryResult<T>): DiagnosisSource<T> {
  if (query.isError) return { status: "error" };
  if (query.isPending) return { status: "loading" };
  return { status: "ready", value: query.data };
}

export interface DiagnosisHeroFacts {
  readonly income: string | null;
  readonly essential: string | null;
  readonly variable: string | null;
}

export interface DiagnosisViewModelResult {
  readonly viewModel: DiagnosisViewModel;
  /**
   * Monthly context facts for the hero, read directly from the real
   * endpoint rows of the scoped currency — never derived arithmetic,
   * never fabricated. Null when the endpoint does not carry them.
   */
  readonly heroFacts: DiagnosisHeroFacts;
}

/**
 * Current year/month on the workspace timezone's calendar — the
 * diagnosis evaluates the in-progress month, consistent with the
 * reports page rule. Falls back to the local clock while the workspace
 * is loading or the timezone is unparseable.
 */
export function diagnosisPeriod(
  timezone: string | undefined,
  now: Date,
): { readonly year: number; readonly month: number } {
  if (timezone) {
    try {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: timezone,
        year: "numeric",
        month: "2-digit",
      }).formatToParts(now);
      const value = (type: string) =>
        Number(parts.find((part) => part.type === type)?.value);
      const year = value("year");
      const month = value("month");
      if (Number.isFinite(year) && Number.isFinite(month)) {
        return { year, month };
      }
    } catch {
      // Unparseable timezone — fall through to the local clock.
    }
  }
  return { year: now.getFullYear(), month: now.getMonth() + 1 };
}

export function useDiagnosisViewModel(args: {
  readonly currency: string;
  readonly year: number;
  readonly month: number;
}): DiagnosisViewModelResult {
  const { currency, year, month } = args;
  const enabled = currency !== "";
  const periodQuery = useMemo(
    () => ({ currency, year, month }),
    [currency, year, month],
  );

  const monthlySavingsQuery = useQuery({
    queryKey: ["reports", "monthly-savings", periodQuery],
    queryFn: () => fetchDiagnosisMonthlySavings(periodQuery),
    enabled,
  });
  const cashFlowQuery = useQuery({
    queryKey: ["reports", "cash-flow", periodQuery],
    queryFn: () => fetchDiagnosisCashFlowReport(periodQuery),
    enabled,
  });
  const balanceQuery = useQuery({
    queryKey: ["balance"],
    queryFn: fetchDiagnosisBalance,
    enabled,
  });
  const expensesByCategoryQuery = useQuery({
    queryKey: ["reports", "expenses-by-category", periodQuery],
    queryFn: () => fetchDiagnosisExpensesByCategory(periodQuery),
    enabled,
  });
  const forecastQuery = useQuery({
    queryKey: [
      "insights",
      "forecast",
      currency,
      DIAGNOSIS_FORECAST_QUERY_HORIZON_DAYS,
    ],
    queryFn: () =>
      fetchDiagnosisForecast({
        currency,
        horizonDays: DIAGNOSIS_FORECAST_QUERY_HORIZON_DAYS,
      }),
    enabled,
  });
  const optimizationQuery = useQuery({
    queryKey: ["insights", "optimize", currency],
    queryFn: () => fetchDiagnosisOptimization({ currency }),
    enabled,
  });
  const avoidableExpensesQuery = useQuery({
    queryKey: ["reports", "avoidable-expenses", periodQuery],
    queryFn: () => fetchDiagnosisAvoidableExpenses(periodQuery),
    enabled,
  });
  const savingsSummaryQuery = useQuery({
    queryKey: ["savings", "summary"],
    queryFn: fetchDiagnosisSavingsSummary,
    enabled,
  });
  const goalsQuery = useQuery({
    queryKey: ["savings", "goals"],
    queryFn: fetchDiagnosisGoals,
    enabled,
  });
  const recurringFlowsQuery = useQuery({
    queryKey: ["insights", "recurring-flows", currency],
    queryFn: () => fetchDiagnosisRecurringFlows({ currency }),
    enabled,
  });
  const anomaliesQuery = useQuery({
    queryKey: ["insights", "anomalies", currency],
    queryFn: () => fetchDiagnosisAnomalies({ currency }),
    enabled,
  });
  // financial-diagnosis T12 (S18/S19): the real weekly income/expense
  // series behind the projection bars. Scoped to exactly the selected
  // currency/period like every other report read — a currency switch
  // re-fetches only the new currency, never a consolidated scope.
  const weeklyCashFlowQuery = useQuery({
    queryKey: ["reports", "weekly-cash-flow", periodQuery],
    queryFn: () => fetchDiagnosisWeeklyCashFlow(periodQuery),
    enabled,
  });
  // financial-diagnosis T17 (S24): the previous complete calendar
  // month balance change behind the month-closed-worse alert. The
  // backend resolves the period itself, so the query carries exactly
  // the selected currency — a currency switch re-fetches only the new
  // currency, never a consolidated scope (INV-DIN-02/06).
  const monthlyBalanceChangeQuery = useQuery({
    queryKey: ["reports", "monthly-balance-change", currency],
    queryFn: () => fetchDiagnosisMonthlyBalanceChange({ currency }),
    enabled,
  });
  // financial-diagnosis T21 (S27): the cross-currency budgets summary
  // behind the budget-discipline indicator. Like the balance/savings
  // reads it carries every currency in one response, so it is fetched
  // once and the pure model selects the scoped currency group — a
  // currency switch never re-fetches it (INV-DIN-02/06). The query key
  // matches the budgets page key exactly, so the cache is shared
  // instead of duplicated.
  const budgetSummaryQuery = useQuery({
    queryKey: ["budgets", "summary"],
    queryFn: fetchDiagnosisBudgetSummary,
    enabled,
  });

  // The derivation is pure arithmetic over small immutable inputs, so
  // it runs inline: correctness never depends on memo identity, and
  // every render always reflects the exact current query states.
  const viewModel = deriveDiagnosisViewModel({
    currency,
    monthlySavings: toSource(monthlySavingsQuery),
    cashFlow: toSource(cashFlowQuery),
    balance: toSource(balanceQuery),
    expensesByCategory: toSource(expensesByCategoryQuery),
    forecast: toSource(forecastQuery),
    optimization: toSource(optimizationQuery),
    avoidableExpenses: toSource(avoidableExpensesQuery),
    savingsSummary: toSource(savingsSummaryQuery),
    goals: toSource(goalsQuery),
    recurringFlows: toSource(recurringFlowsQuery),
    anomalies: toSource(anomaliesQuery),
    weeklyCashFlow: toSource(weeklyCashFlowQuery),
    monthlyBalanceChange: toSource(monthlyBalanceChangeQuery),
    budgetSummary: toSource(budgetSummaryQuery),
  });

  const expenses = expensesByCategoryQuery.data;
  const scopedExpenses =
    expenses !== undefined && expenses.period.currency === currency
      ? expenses
      : null;
  const heroFacts: DiagnosisHeroFacts = {
    income:
      viewModel.monthly.availability === "available"
        ? viewModel.monthly.income
        : null,
    essential: scopedExpenses?.natureTotals["essential"] ?? null,
    variable: scopedExpenses?.natureTotals["discretionary"] ?? null,
  };

  return { viewModel, heroFacts };
}
