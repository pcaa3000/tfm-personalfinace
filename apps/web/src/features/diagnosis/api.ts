import { fetchBalance, request } from "../ledger/api";
import type { BalanceItemView } from "../ledger/types";
import {
  fetchBudgetSummary,
  type BudgetSummaryView,
} from "../budgets/api";
import {
  fetchForecast,
  type ForecastDayView,
  type ForecastQuery,
  type ForecastView,
  type RecurringFlowGroupView,
} from "../insights/api";
import {
  fetchAvoidableExpenses,
  fetchCashFlowReport,
  fetchExpensesByCategory,
  fetchMonthlySavings,
  type AvoidableExpensesView,
  type CashFlowReportView,
  type ExpensesByCategoryView,
  type MonthlySavingsView,
  type ReportPeriod,
  type ReportPeriodQuery,
} from "../reports/api";
import {
  fetchGoals,
  fetchSavingsSummary,
  type GoalView,
  type SavingsSummaryView,
} from "../savings/api";

/**
 * Diagnosis API client surface (financial-diagnosis T2, S13). Every
 * function targets an endpoint that already exists; no diagnosis-
 * specific backend route is introduced. Existing feature clients and
 * response types are reused where the web app already exports them;
 * the insight reads absent from `features/insights/api.ts` mirror the
 * verified backend response shapes one-to-one. Money stays a decimal
 * string on the wire (INV-DIN-03).
 */

// --- Existing report reads ----------------------------------------------

export function fetchDiagnosisMonthlySavings(
  query: ReportPeriodQuery,
): Promise<MonthlySavingsView> {
  return fetchMonthlySavings(query);
}

export function fetchDiagnosisExpensesByCategory(
  query: ReportPeriodQuery,
): Promise<ExpensesByCategoryView> {
  return fetchExpensesByCategory(query);
}

export function fetchDiagnosisCashFlowReport(
  query: ReportPeriodQuery,
): Promise<CashFlowReportView> {
  return fetchCashFlowReport(query);
}

export function fetchDiagnosisAvoidableExpenses(
  query: ReportPeriodQuery,
): Promise<AvoidableExpensesView> {
  return fetchAvoidableExpenses(query);
}

// --- Existing ledger/savings reads ---------------------------------------

/** `GET /api/v1/balance` — per-currency rows; callers select exactly one. */
export function fetchDiagnosisBalance(): Promise<BalanceItemView[]> {
  return fetchBalance();
}

export function fetchDiagnosisSavingsSummary(): Promise<SavingsSummaryView> {
  return fetchSavingsSummary();
}

/**
 * `GET /api/v1/budgets/summary` — cross-currency normalized budget
 * totals behind the budget-discipline indicator (financial-diagnosis
 * T21, S27). Reused verbatim from the budgets feature client: no
 * diagnosis-specific backend route, one fetch for every currency —
 * the pure model selects exactly the scoped currency group, never a
 * combined or converted scope (INV-DIN-02/06).
 */
export function fetchDiagnosisBudgetSummary(): Promise<BudgetSummaryView> {
  return fetchBudgetSummary();
}

export function fetchDiagnosisGoals(): Promise<GoalView[]> {
  return fetchGoals();
}

// --- Existing forecast read ------------------------------------------------

/**
 * Machine-readable first-zero evidence of the central projection
 * (financial-diagnosis T17, S24, decision L61), mirroring the backend
 * contract one-to-one: the first horizon day where p50 reaches zero or
 * below. `daysAhead` is 0 when the start balance is already at or
 * below zero (date is the snapshot date itself); null overall when the
 * central projection never reaches zero inside the horizon — a
 * crossing past the horizon end is never extrapolated. It is projection
 * evidence, never a claim that the real balance hit zero.
 */
export interface DiagnosisForecastZeroCrossingView {
  readonly band: "p50";
  readonly currency: string;
  readonly date: string;
  readonly daysAhead: number;
}

/**
 * Cumulative income/expense percentile bands of one simulated horizon
 * day (financial-diagnosis T21, S28), mirroring the additive backend
 * contract one-to-one: non-negative decimal strings projected from the
 * simulation start up to and including the day, computed across the
 * Monte Carlo trajectories — statistical projection bands, never
 * certainties (S16).
 */
export interface DiagnosisForecastFlowBandsView {
  readonly p20: string;
  readonly p50: string;
  readonly p90: string;
}

/** One simulated horizon day: balance bands plus the additive
 * cumulative income/expense bands (T21, S28). */
export interface DiagnosisForecastDayView extends ForecastDayView {
  readonly income: DiagnosisForecastFlowBandsView;
  readonly expense: DiagnosisForecastFlowBandsView;
}

/** Forecast view plus the additive zero-crossing evidence (T17) and
 * the additive per-day income/expense bands (T21, S28). */
export interface DiagnosisForecastView extends Omit<ForecastView, "days"> {
  readonly zeroCrossing: DiagnosisForecastZeroCrossingView | null;
  readonly days: readonly DiagnosisForecastDayView[];
}

/** Response envelope with the additive zero-crossing contract. */
export interface DiagnosisForecastResponse {
  readonly cached: boolean;
  readonly forecast: DiagnosisForecastView;
}

/**
 * `GET /api/v1/insights/forecast?currency&horizonDays`. The backend
 * horizon supports 30/60/90 days; the zero-crossing evidence rides the
 * same additive payload. The wire type is a verified superset of the
 * base insights client, so the cast only narrows the additive field.
 */
export function fetchDiagnosisForecast(
  query: ForecastQuery,
): Promise<DiagnosisForecastResponse> {
  return fetchForecast(query) as Promise<DiagnosisForecastResponse>;
}

// --- GET /reports/monthly-balance-change (financial-diagnosis T17, S24) -------

/**
 * Balance-change evidence of the previous complete calendar month,
 * mirroring the backend view one-to-one: the opening balance at the
 * start of the month, the closing balance at its inclusive end and the
 * signed difference `closing − opening` — a strictly negative
 * difference means the month closed worse than it started. One
 * currency per request, never consolidated (INV-DIN-02/06); amounts
 * are decimal strings (INV-DIN-03). A currency without accounts or
 * movements reports exact zeros — the arithmetic truth of an empty
 * ledger, never a fabricated figure.
 */
export interface DiagnosisMonthlyBalanceChangeView {
  readonly period: ReportPeriod;
  readonly openingBalance: string;
  readonly closingBalance: string;
  readonly difference: string; // closing − opening, signed
}

/**
 * `GET /api/v1/reports/monthly-balance-change?currency` — the backend
 * resolves the previous complete calendar month itself, so the query
 * carries exactly one currency and no year/month.
 */
export function fetchDiagnosisMonthlyBalanceChange(query: {
  readonly currency: string;
}): Promise<DiagnosisMonthlyBalanceChangeView> {
  const params = new URLSearchParams({ currency: query.currency });
  return request<DiagnosisMonthlyBalanceChangeView>(
    `/reports/monthly-balance-change?${params.toString()}`,
  );
}

// --- GET /reports/weekly-cash-flow (financial-diagnosis T12, S18) ------------

/**
 * One Monday–Sunday bucket of the weekly cash-flow report, mirroring
 * the backend view one-to-one. `from`/`to` are the inclusive bucket
 * bounds intersected with the report period — ISO calendar dates,
 * never localized labels: week labels are formatted in frontend with
 * `Intl` (S19). `isPartial` marks buckets clipped by the period bounds
 * (the in-progress current week included). Amounts are decimal strings
 * (INV-DIN-03); weeks without movements arrive explicitly zero-filled.
 */
export interface DiagnosisWeeklyCashFlowWeekView {
  readonly from: string; // YYYY-MM-DD inclusive, intersected with period
  readonly to: string; // YYYY-MM-DD inclusive, intersected with period
  readonly income: string;
  readonly expense: string;
  readonly netFlow: string;
  readonly isPartial: boolean;
}

export interface DiagnosisWeeklyCashFlowView {
  readonly period: ReportPeriod;
  readonly weeks: DiagnosisWeeklyCashFlowWeekView[];
}

/**
 * `GET /api/v1/reports/weekly-cash-flow?currency&year&month` — one
 * currency per call, never consolidated (INV-DIN-02/06). A rolling
 * 30-day period yields 5 or 6 buckets depending on weekday alignment;
 * callers must never assume a fixed count.
 */
export function fetchDiagnosisWeeklyCashFlow(
  query: ReportPeriodQuery,
): Promise<DiagnosisWeeklyCashFlowView> {
  const params = new URLSearchParams({
    currency: query.currency,
    year: String(query.year),
    month: String(query.month),
  });
  return request<DiagnosisWeeklyCashFlowView>(
    `/reports/weekly-cash-flow?${params.toString()}`,
  );
}

// --- GET /insights/recurring-flows ------------------------------------------

export interface DiagnosisLookbackQuery {
  readonly currency: string;
  readonly lookbackMonths?: number;
}

export interface DiagnosisRecurringFlowsView {
  readonly currency: string;
  readonly window: { readonly from: string; readonly to: string };
  readonly lookbackMonths: number;
  readonly groups: RecurringFlowGroupView[];
}

function lookbackQueryString(query: DiagnosisLookbackQuery): string {
  const params = new URLSearchParams({ currency: query.currency });
  if (query.lookbackMonths !== undefined) {
    params.set("lookbackMonths", String(query.lookbackMonths));
  }
  return params.toString();
}

/** `GET /api/v1/insights/recurring-flows?currency&lookbackMonths`. */
export function fetchDiagnosisRecurringFlows(
  query: DiagnosisLookbackQuery,
): Promise<DiagnosisRecurringFlowsView> {
  return request<DiagnosisRecurringFlowsView>(
    `/insights/recurring-flows?${lookbackQueryString(query)}`,
  );
}

// --- GET /insights/anomalies -------------------------------------------------

export type DiagnosisAnomalySeverity = "low" | "medium" | "high";

/**
 * Machine-readable classification of a flagged price increase
 * (financial-diagnosis T15, S22), mirroring the backend contract
 * one-to-one. The wire type name `subscription_price_increase` never
 * justifies subscription copy by itself: category-grouped or unstable/
 * weekly-cadence recurring spend is classified honestly so the UI can
 * name it as a recurring charge or recurring category spend instead.
 */
export type DiagnosisPriceIncreaseClassification =
  | "subscription"
  | "recurring_charge"
  | "recurring_category_spend";

export interface DiagnosisSubscriptionPriceIncreaseAnomalyView {
  readonly type: "subscription_price_increase";
  readonly groupKind: "merchant" | "category";
  readonly key: string;
  readonly label: string;
  readonly severity: DiagnosisAnomalySeverity;
  /** What the cadence/stability evidence supports — never copy input alone. */
  readonly classification: DiagnosisPriceIncreaseClassification;
  /** Modal category of the group's charges, null when all uncategorized. */
  readonly categoryId: string | null;
  readonly categoryLabel: string | null;
  readonly baselineMedian: string;
  readonly baselineOccurrences: number;
  readonly latestAmount: string;
  readonly latestDate: string;
  readonly latestTransactionId: string;
  readonly deltaPercent: string;
  readonly transactionIds: string[];
}

export interface DiagnosisDuplicateChargeAnomalyView {
  readonly type: "duplicate_charge";
  readonly groupKind: "merchant" | "category";
  readonly key: string;
  readonly label: string;
  readonly severity: DiagnosisAnomalySeverity;
  readonly amount: string;
  /** Charges consolidated in this cluster — always >= 2 (S21). */
  readonly occurrences: number;
  readonly firstTransactionId: string;
  readonly firstDate: string;
  readonly secondTransactionId: string;
  readonly secondDate: string;
  /** Most recent charge of the cluster — the cluster end date. */
  readonly lastTransactionId: string;
  readonly lastDate: string;
  readonly daysApart: number;
  /** Modal category of the cluster charges, null when all uncategorized. */
  readonly categoryId: string | null;
  readonly categoryLabel: string | null;
  readonly transactionIds: string[];
}

export interface DiagnosisSpendingSpikeAnomalyView {
  readonly type: "spending_spike";
  readonly groupKind: "merchant" | "category";
  readonly key: string;
  readonly label: string;
  readonly severity: DiagnosisAnomalySeverity;
  /** Modal category of the group's charges, null when all uncategorized. */
  readonly categoryId: string | null;
  readonly categoryLabel: string | null;
  readonly amount: string;
  readonly date: string;
  readonly transactionId: string;
  readonly baselineMedian: string;
  readonly q1: string;
  readonly q3: string;
  readonly iqr: string;
  readonly upperFence: string;
  readonly occurrences: number;
  readonly transactionIds: string[];
}

/**
 * One category half of the restaurants+delivery burden evidence
 * (financial-diagnosis T16, S23), mirroring the backend contract
 * one-to-one. Present only for keys with real spend in the window —
 * an absent half is honestly missing, never zero-filled into the list.
 */
export interface DiagnosisRestaurantDeliveryCategoryEvidenceView {
  readonly key: string;
  readonly categoryId: string | null;
  readonly categoryLabel: string | null;
  readonly total: string;
  readonly occurrences: number;
  readonly transactionIds: string[];
}

/**
 * Restaurants+delivery income-ratio burden alert (T16, S23): the
 * combined spend of both taxonomy keys over the lookback window
 * strictly above 10% of the same-window, same-currency income.
 * Delivery is its own taxonomy key — never proxied inside restaurants
 * (decision L61) — and the per-category evidence names exactly the
 * halves with real spend.
 */
export interface DiagnosisRestaurantDeliveryIncomeRatioAnomalyView {
  readonly type: "restaurant_delivery_income_ratio";
  readonly key: string;
  /** Category labels joined with " + " — real catalog data. */
  readonly label: string;
  readonly severity: DiagnosisAnomalySeverity;
  readonly currency: string;
  readonly period: { readonly from: string; readonly to: string };
  /** The strict trigger threshold — "10.00". */
  readonly thresholdPercent: string;
  readonly income: string;
  readonly restaurantTotal: string;
  readonly deliveryTotal: string;
  readonly combinedTotal: string;
  /** combined/income as a percent with 2 decimals — display rounding. */
  readonly ratioPercent: string;
  readonly categories: readonly DiagnosisRestaurantDeliveryCategoryEvidenceView[];
  readonly transactionIds: string[];
}

/**
 * Vehicle-installment income-ratio burden alert (T16, S23): one alert
 * per declared `auto` debt whose monthly minimum installment exceeds
 * the strict income bands — medium strictly above 15% up to 20%
 * inclusive, high strictly above 20%. The credit-card interest alert
 * is deliberately absent from this contract (decision L61): the real
 * statement input does not exist and the minimum installment is not a
 * valid proxy for it.
 */
export interface DiagnosisVehicleInstallmentIncomeRatioAnomalyView {
  readonly type: "vehicle_installment_income_ratio";
  /** The debt id — stable machine key of the alert. */
  readonly key: string;
  /** The user-declared debt name. */
  readonly label: string;
  readonly severity: DiagnosisAnomalySeverity;
  readonly debtId: string;
  readonly debtName: string;
  readonly currency: string;
  readonly period: { readonly from: string; readonly to: string };
  /** Declared monthly minimum installment as a decimal string. */
  readonly installment: string;
  readonly income: string;
  /**
   * Window depth the installment is scaled by — the exact integer
   * comparison is 100·installment·months vs threshold·income.
   */
  readonly lookbackMonths: number;
  /** installment·months/income as a percent with 2 decimals. */
  readonly ratioPercent: string;
  readonly attentionThresholdPercent: string;
  readonly highThresholdPercent: string;
}

export type DiagnosisAnomalyView =
  | DiagnosisSubscriptionPriceIncreaseAnomalyView
  | DiagnosisDuplicateChargeAnomalyView
  | DiagnosisSpendingSpikeAnomalyView
  | DiagnosisRestaurantDeliveryIncomeRatioAnomalyView
  | DiagnosisVehicleInstallmentIncomeRatioAnomalyView;

export interface DiagnosisAnomaliesView {
  readonly currency: string;
  readonly window: { readonly from: string; readonly to: string };
  readonly lookbackMonths: number;
  readonly anomalies: DiagnosisAnomalyView[];
}

/** `GET /api/v1/insights/anomalies?currency&lookbackMonths`. */
export function fetchDiagnosisAnomalies(
  query: DiagnosisLookbackQuery,
): Promise<DiagnosisAnomaliesView> {
  return request<DiagnosisAnomaliesView>(
    `/insights/anomalies?${lookbackQueryString(query)}`,
  );
}

// --- GET /insights/optimize ----------------------------------------------------

export interface DiagnosisOptimizationDebtInputView {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  readonly currency: string;
  readonly balance: string;
  readonly annualRatePercent: string;
  readonly minInstallment: string;
  readonly headroom: string;
}

export interface DiagnosisOptimizationGoalInputView {
  readonly id: string;
  readonly name: string;
  readonly currency: string;
  readonly target: string;
  readonly progress: string;
  readonly gap: string;
  readonly deadline: string | null;
  readonly daysToDeadline: number | null;
}

export interface DiagnosisOptimizationDebtAllocationView {
  readonly debtId: string;
  readonly name: string;
  readonly amount: string;
  readonly annualRatePercent: string;
  readonly remainingBalance: string;
  readonly monthlyInterestAvoided: string;
}

export interface DiagnosisOptimizationGoalAllocationView {
  readonly goalId: string;
  readonly name: string;
  readonly amount: string;
  readonly gapAfter: string;
  readonly funded: boolean;
  readonly daysToDeadline: number | null;
}

/** Verified optimizer output plus the exact inputs it consumed. */
export interface DiagnosisOptimizationView {
  readonly currency: string;
  readonly state: "optimized" | "nothing_to_optimize";
  readonly inputs: {
    readonly recoverableAmount: string;
    readonly period: ReportPeriod;
    readonly emergencyFloor: {
      readonly target: string;
      readonly savingsBalance: string;
      readonly need: string;
    };
    readonly debts: readonly DiagnosisOptimizationDebtInputView[];
    readonly goals: readonly DiagnosisOptimizationGoalInputView[];
  };
  readonly reserve: { readonly amount: string };
  readonly debtAllocations: readonly DiagnosisOptimizationDebtAllocationView[];
  readonly goalAllocations: readonly DiagnosisOptimizationGoalAllocationView[];
  readonly unallocated: string;
  readonly monthlyInterestAvoided: string;
}

/** `GET /api/v1/insights/optimize?currency` — one currency, never combined. */
export function fetchDiagnosisOptimization(query: {
  readonly currency: string;
}): Promise<DiagnosisOptimizationView> {
  const params = new URLSearchParams({ currency: query.currency });
  return request<DiagnosisOptimizationView>(
    `/insights/optimize?${params.toString()}`,
  );
}
