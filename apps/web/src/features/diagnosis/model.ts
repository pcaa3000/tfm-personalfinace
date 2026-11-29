import type { BudgetSummaryView } from "../budgets/api";
import type { BalanceItemView } from "../ledger/types";
import type {
  AvoidableExpensesView,
  CashFlowReportView,
  ExpenseCategoryView,
  ExpensesByCategoryView,
  MonthlySavingsView,
} from "../reports/api";
import type { GoalView, SavingsSummaryView } from "../savings/api";
import type {
  DiagnosisAnomaliesView,
  DiagnosisAnomalySeverity,
  DiagnosisAnomalyView,
  DiagnosisDuplicateChargeAnomalyView,
  DiagnosisForecastResponse,
  DiagnosisMonthlyBalanceChangeView,
  DiagnosisOptimizationView,
  DiagnosisPriceIncreaseClassification,
  DiagnosisRecurringFlowsView,
  DiagnosisWeeklyCashFlowView,
} from "./api";

/**
 * Pure diagnosis view-model derivation (financial-diagnosis T2,
 * S13–S15/S17). The model is scoped to exactly one currency. It consumes
 * only backend aggregates whose own implementations apply confirmed /
 * non-voided transaction semantics; it never reads or re-aggregates raw
 * transactions. Monetary values remain decimal strings and every local
 * monetary calculation below uses integer-scaled decimal arithmetic —
 * never binary floating point (INV-DIN-02/03). Rows of other currencies
 * are filtered out or rejected, never converted or combined
 * (INV-DIN-06).
 */

// --- Transparent score policy (S14) ----------------------------------------

/**
 * Weight of each indicator in the 0–100 health score. Liquidity, debt,
 * savings rate and budget discipline carry 75 of the 100 points; net flow
 * and variable spending are important but secondary context.
 */
export const DIAGNOSIS_SCORE_WEIGHTS = {
  netFlow: 15,
  liquidity: 20,
  variableExpenses: 10,
  debt: 20,
  savingsRate: 20,
  budgetDiscipline: 15,
} as const;

/** Qualitative bands required by the artboard scale. */
export const DIAGNOSIS_SCORE_BANDS = [
  { key: "risk", min: 0, max: 49 },
  { key: "fragile", min: 50, max: 69 },
  { key: "good", min: 70, max: 84 },
  { key: "solid", min: 85, max: 100 },
] as const;

/** Emergency-liquidity target visible in the artboard: three months. */
export const LIQUIDITY_TARGET_MONTHS = 3;

/** Debt-service policy: 30% of income is the prudent upper boundary. */
export const DEBT_PRUDENT_LIMIT_PERCENT = 30;
/** Debt service at or above 60% of income scores zero. */
export const DEBT_CRITICAL_LIMIT_PERCENT = 60;
/** At the prudent boundary the debt indicator scores 70, not perfect. */
export const DEBT_PRUDENT_LIMIT_SCORE = 70;

/** Benchmark savings rate visible in the artboard. */
export const SAVINGS_RATE_TARGET_PERCENT = 20;

/**
 * Variable-expense policy. The truthful backend measure available today is
 * the discretionary-nature share of confirmed monthly expenses; 30% or
 * less scores 100, 60% or more scores 0, linearly interpolated between.
 */
export const VARIABLE_EXPENSE_HEALTHY_SHARE_PERCENT = 30;
export const VARIABLE_EXPENSE_HIGH_SHARE_PERCENT = 60;

/**
 * A partial score is shown only when at least half of the total weight is
 * evidence-backed. Missing inputs are never replaced by synthetic zeros.
 */
export const SCORE_MINIMUM_COVERED_WEIGHT = 50;

/**
 * The artboard projection depth: exactly 30 days (S5). The forecast
 * query horizon is longer (90 days, T17/S24) so the zero-crossing
 * attention band is fully detectable; the chart series is sliced to
 * this depth, never lengthened.
 */
export const DIAGNOSIS_PROJECTION_HORIZON_DAYS = 30;

export type DiagnosisScoreBandKey =
  (typeof DIAGNOSIS_SCORE_BANDS)[number]["key"];

// --- Explicit async/source states (S15) --------------------------------------

export type DiagnosisSource<T> =
  | { readonly status: "loading" }
  | { readonly status: "error" }
  | { readonly status: "empty" }
  | { readonly status: "ready"; readonly value: T };

/** Small constructor kept for query adapters and tests. */
export function ready<T>(value: T): DiagnosisSource<T> {
  return { status: "ready", value };
}

export const DIAGNOSIS_ENDPOINT_KEYS = [
  "monthlySavings",
  "cashFlow",
  "balance",
  "expensesByCategory",
  "forecast",
  "optimization",
  "avoidableExpenses",
  "savingsSummary",
  "goals",
  "recurringFlows",
  "anomalies",
  "weeklyCashFlow",
  "monthlyBalanceChange",
  "budgetSummary",
] as const;

export type DiagnosisEndpointKey = (typeof DIAGNOSIS_ENDPOINT_KEYS)[number];

export type DiagnosisResolvedSourceStatus =
  | "missing"
  | "loading"
  | "error"
  | "empty"
  | "currency_mismatch"
  | "ready";

export interface DiagnosisDerivationInput {
  readonly currency: string;
  readonly monthlySavings?: DiagnosisSource<MonthlySavingsView>;
  readonly cashFlow?: DiagnosisSource<CashFlowReportView>;
  readonly balance?: DiagnosisSource<readonly BalanceItemView[]>;
  readonly expensesByCategory?: DiagnosisSource<ExpensesByCategoryView>;
  readonly forecast?: DiagnosisSource<DiagnosisForecastResponse>;
  readonly optimization?: DiagnosisSource<DiagnosisOptimizationView>;
  readonly avoidableExpenses?: DiagnosisSource<AvoidableExpensesView>;
  readonly savingsSummary?: DiagnosisSource<SavingsSummaryView>;
  readonly goals?: DiagnosisSource<readonly GoalView[]>;
  readonly recurringFlows?: DiagnosisSource<DiagnosisRecurringFlowsView>;
  readonly anomalies?: DiagnosisSource<DiagnosisAnomaliesView>;
  readonly weeklyCashFlow?: DiagnosisSource<DiagnosisWeeklyCashFlowView>;
  readonly monthlyBalanceChange?: DiagnosisSource<DiagnosisMonthlyBalanceChangeView>;
  /**
   * Cross-currency budgets summary (financial-diagnosis T21, S27).
   * One fetch for every currency — the model selects exactly the
   * scoped currency group, never a combined or converted scope.
   */
  readonly budgetSummary?: DiagnosisSource<BudgetSummaryView>;
}

// --- Output model consumed by T3–T7 -------------------------------------------

export type DiagnosisLifecycle = "loading" | "error" | "empty" | "ready";
export type DiagnosisSufficiency = "complete" | "partial" | "insufficient";
export type DiagnosisIndicatorKey = keyof typeof DIAGNOSIS_SCORE_WEIGHTS;
export type DiagnosisAvailability = "available" | "insufficient";
export type DiagnosisIndicatorState = "ok" | "warn" | "bad" | "unknown";

export interface DiagnosisIndicator {
  readonly key: DiagnosisIndicatorKey;
  readonly weight: number;
  readonly availability: DiagnosisAvailability;
  /** 0–100 integer score; null means unknown, never an assumed zero. */
  readonly score: number | null;
  /** Truthfully derived decimal value; null when insufficient. */
  readonly value: string | null;
  readonly unit: "currency" | "percent" | "months" | "none";
  readonly state: DiagnosisIndicatorState;
  /** Stable machine-readable reason for the insufficient state. */
  readonly reason: string | null;
  readonly evidence: Readonly<Record<string, string | number | null>>;
}

export interface DiagnosisScore {
  readonly value: number | null;
  readonly band: DiagnosisScoreBandKey | null;
  readonly availability: DiagnosisSufficiency;
  readonly coveredWeight: number;
  readonly missingIndicators: readonly DiagnosisIndicatorKey[];
}

export interface DiagnosisBalanceFacts {
  readonly availability: DiagnosisAvailability;
  readonly amount: string | null;
  readonly source: "balance" | "forecast" | null;
  readonly reason?: string;
}

export interface DiagnosisMonthlyFacts {
  readonly availability: DiagnosisAvailability;
  readonly income: string | null;
  readonly expense: string | null;
  readonly netFlow: string | null;
  readonly reason: string | null;
}

/**
 * One weekly driver observation derived exclusively from the
 * `weekly-cash-flow` endpoint (financial-diagnosis T12, S18/S19). It
 * carries the ISO bucket bounds and the partial flag verbatim — week
 * labels are a frontend presentational concern formatted with `Intl`
 * at render time, never serialized by the backend. `amount` is the
 * endpoint's decimal string, including its explicit zero-filled
 * buckets; nothing is fabricated or stripped.
 */
export interface DiagnosisWeeklyDriverObservation {
  readonly from: string; // YYYY-MM-DD inclusive, intersected with period
  readonly to: string; // YYYY-MM-DD inclusive, intersected with period
  readonly isPartial: boolean;
  readonly amount: string;
}

/**
 * Weekly cash-flow drivers. The available variant pairs income and
 * expense one-to-one because both series are projected from the same
 * endpoint weeks; the insufficient variant is the honest S15 fallback
 * when the source is missing, unavailable, mismatched, empty or
 * malformed — the chart must render it instead of synthesizing weeks.
 */
export type DiagnosisCashFlowDrivers =
  | {
      readonly availability: "available";
      readonly reason: null;
      readonly income: readonly DiagnosisWeeklyDriverObservation[];
      readonly expense: readonly DiagnosisWeeklyDriverObservation[];
    }
  | {
      readonly availability: "insufficient";
      readonly reason: string;
      readonly income: readonly never[];
      readonly expense: readonly never[];
    };

export interface DiagnosisScenarioPoint {
  readonly date: string;
  readonly balance: string;
}

export interface DiagnosisScenario {
  readonly key: "optimal" | "medium" | "bad";
  readonly sourceBand: "p90" | "p50" | "p20";
  readonly points: readonly DiagnosisScenarioPoint[];
  readonly finalBalance: string;
  /**
   * Cumulative projected income/expense at the final sliced 30-day
   * point, read from the additive forecast bands (financial-diagnosis
   * T21, S28): optimal = income p90 / expense p20, medium = p50/p50,
   * bad = income p20 / expense p90 — marginal statistical bands,
   * never certainties (S16). Null when the bands are missing or
   * invalid — never a reconstructed or fabricated figure (S15).
   */
  readonly projectedIncome: string | null;
  readonly projectedExpense: string | null;
  readonly cashFlowProjectionAvailability: "available" | "insufficient";
  /** Machine-readable reason of the insufficient state; null when available. */
  readonly cashFlowProjectionReason: string | null;
}

export type DiagnosisScenarioReason =
  | "missing_forecast"
  | "currency_mismatch"
  | "empty_forecast"
  | "invalid_forecast_band"
  | "source_unavailable";

export type DiagnosisScenarios =
  | {
      readonly availability: "available";
      readonly reason: null;
      readonly items: readonly DiagnosisScenario[];
    }
  | {
      readonly availability: "insufficient";
      readonly reason: DiagnosisScenarioReason;
      readonly items: readonly [];
    };

export type DiagnosisDistribution =
  | {
      readonly availability: "available" | "empty";
      readonly totalExpenses: string;
      readonly categories: readonly ExpenseCategoryView[];
    }
  | {
      readonly availability: "insufficient";
      readonly reason: string;
      readonly totalExpenses: null;
      readonly categories: readonly [];
    };

export interface DiagnosisSavingsFacts {
  readonly availability: DiagnosisAvailability;
  readonly reason: string | null;
  readonly targetPercent: number | null;
  readonly observedRate: string | null;
  readonly recommendation: SavingsSummaryView["recommendation"] | null;
  /** Only goals whose own currency equals the scoped currency. */
  readonly goals: readonly GoalView[];
}

export interface DiagnosisRecurringFlowsFacts {
  readonly availability: DiagnosisAvailability;
  readonly reason: string | null;
  readonly groups: DiagnosisRecurringFlowsView["groups"];
}

export type DiagnosisAlertSeverity = "critical" | "attention" | "opportunity";

/**
 * One backend duplicate cluster inside a consolidated concept alert
 * (financial-diagnosis T19, S26): the exact cluster amount, its
 * occurrence count, boundary dates and transaction ids — preserved
 * verbatim, never averaged or blended with sibling clusters.
 */
export interface DiagnosisDuplicateChargeClusterEvidence {
  readonly amount: string;
  readonly occurrences: number;
  readonly firstDate: string;
  readonly lastDate: string;
  readonly transactionIds: readonly string[];
}

/**
 * Duplicate-cluster evidence preserved from the backend contract
 * (financial-diagnosis T15, S21; consolidated per concept in T19, S26).
 * `occurrences`/`firstDate`/`lastDate` are the concept-level totals
 * across every cluster of the same backend group identity; `clusters`
 * carries the per-cluster breakdown by amount/window/occurrences so
 * the detail can expose each pattern without losing or ambiguity-
 * blending evidence. The modal category — null only when every charge
 * is uncategorized — is never invented.
 */
export interface DiagnosisDuplicateChargeEvidence {
  readonly type: "duplicate_charge";
  readonly occurrences: number;
  readonly firstDate: string;
  readonly lastDate: string;
  readonly categoryId: string | null;
  readonly categoryLabel: string | null;
  readonly clusters: readonly DiagnosisDuplicateChargeClusterEvidence[];
}

/**
 * Price-increase evidence preserved verbatim (T15, S22): the
 * machine-readable classification states what the cadence/stability
 * evidence actually supports, so copy can name a recurring charge or
 * recurring category spend honestly instead of calling everything a
 * subscription. Baseline, latest amount and delta let the detail show
 * the financially meaningful reason without redoing arithmetic.
 */
export interface DiagnosisPriceIncreaseEvidence {
  readonly type: "subscription_price_increase";
  readonly classification: DiagnosisPriceIncreaseClassification;
  readonly categoryId: string | null;
  readonly categoryLabel: string | null;
  readonly baselineMedian: string;
  readonly latestAmount: string;
  readonly latestDate: string;
  readonly deltaPercent: string;
}

/** Spike evidence preserved from the backend contract (T15, S21). */
export interface DiagnosisSpendingSpikeEvidence {
  readonly type: "spending_spike";
  readonly categoryId: string | null;
  readonly categoryLabel: string | null;
  readonly amount: string;
  readonly baselineMedian: string;
  readonly date: string;
}

/**
 * Restaurants+delivery burden evidence preserved verbatim from the
 * backend contract (financial-diagnosis T16, S23, decision L61): the
 * combined total, the same-window income, the ratio percent, the
 * strict trigger threshold, the evaluation period/currency and the
 * per-category breakdown. Delivery is its own taxonomy half — the
 * `categories` list carries exactly the keys with real spend, so the
 * UI can never claim delivery exists when only restaurant evidence
 * arrived.
 */
export interface DiagnosisRestaurantDeliveryEvidence {
  readonly type: "restaurant_delivery_income_ratio";
  readonly currency: string;
  readonly period: { readonly from: string; readonly to: string };
  readonly thresholdPercent: string;
  readonly income: string;
  readonly restaurantTotal: string;
  readonly deliveryTotal: string;
  readonly combinedTotal: string;
  readonly ratioPercent: string;
  readonly categories: readonly {
    readonly key: string;
    readonly categoryId: string | null;
    readonly categoryLabel: string | null;
    readonly total: string;
    readonly occurrences: number;
    readonly transactionIds: readonly string[];
  }[];
}

/**
 * Vehicle-installment burden evidence preserved verbatim (T16, S23):
 * the debt identity, the declared monthly installment, the same-window
 * income, the scaled ratio percent and both strict thresholds, so the
 * detail can interpret honestly whether the burden is over 15%
 * (attention) or strictly over 20% (high). The credit-card interest
 * alert is deliberately absent (decision L61) — never fabricated here.
 */
export interface DiagnosisVehicleInstallmentEvidence {
  readonly type: "vehicle_installment_income_ratio";
  readonly debtId: string;
  readonly debtName: string;
  readonly currency: string;
  readonly period: { readonly from: string; readonly to: string };
  readonly installment: string;
  readonly income: string;
  readonly lookbackMonths: number;
  readonly ratioPercent: string;
  readonly attentionThresholdPercent: string;
  readonly highThresholdPercent: string;
}

/**
 * Month-closed-worse evidence preserved verbatim from the
 * monthly-balance-change contract (financial-diagnosis T17, S24): the
 * previous complete calendar month period, the opening/closing
 * balances and the signed difference — present only when the
 * difference is strictly negative, never fabricated when the endpoint
 * is missing or inconclusive.
 */
export interface DiagnosisMonthClosedWorseEvidence {
  readonly type: "month_closed_worse";
  readonly period: { readonly from: string; readonly to: string };
  readonly openingBalance: string;
  readonly closingBalance: string;
  readonly difference: string;
}

/**
 * Projected zero-balance evidence preserved verbatim from the
 * forecast zero-crossing contract (T17, S24, decision L61): the exact
 * projection band the evidence is measured on (always the central
 * p50), the first projected date at zero or below and the days ahead
 * — 0 when the projection already starts at or below zero. It is
 * statistical projection evidence, never a claim that the real
 * balance hit zero.
 */
export interface DiagnosisProjectedZeroBalanceEvidence {
  readonly type: "projected_zero_balance";
  readonly band: "p50";
  readonly date: string;
  readonly daysAhead: number;
}

export type DiagnosisAlertEvidence =
  | DiagnosisDuplicateChargeEvidence
  | DiagnosisPriceIncreaseEvidence
  | DiagnosisSpendingSpikeEvidence
  | DiagnosisRestaurantDeliveryEvidence
  | DiagnosisVehicleInstallmentEvidence
  | DiagnosisMonthClosedWorseEvidence
  | DiagnosisProjectedZeroBalanceEvidence;

export interface DiagnosisAlert {
  readonly id: string;
  readonly source: "anomaly" | "indicator";
  readonly type: string;
  readonly severity: DiagnosisAlertSeverity;
  readonly label: string;
  readonly amount: string | null;
  readonly date: string | null;
  readonly transactionIds: readonly string[];
  /**
   * Anomaly evidence exactly as the backend exposes it — preserved,
   * never fabricated. Null for indicator-sourced alerts, which carry
   * no anomaly evidence by construction.
   */
  readonly evidence: DiagnosisAlertEvidence | null;
}

/**
 * Maximum rendered savings/cost-reduction recommendations (T18, S25).
 * Fewer — including zero — is the honest state when fewer evidence-backed
 * candidates exist; the model never pads the list with generic advice.
 */
export const DIAGNOSIS_ACTION_PLAN_MAX_ACTIONS = 5;

export type DiagnosisActionHorizon = "today" | "this_week" | "this_month";
export type DiagnosisActionKind =
  | "debt_interest"
  | "avoidable_expense"
  | "restaurant_delivery_ratio"
  | "recurring_fixed_charge";
export type DiagnosisActionObjectKind =
  | "debt"
  | "merchant"
  | "category"
  | "concept";
export type DiagnosisActionCadence = Exclude<
  DiagnosisRecurringFlowsView["groups"][number]["cadence"],
  "irregular"
>;
export type DiagnosisAvoidableDetector =
  AvoidableExpensesView["groups"][number]["detectors"][number];

/** Debt cost-avoidance evidence preserved from the optimizer contract. */
export interface DiagnosisDebtInterestActionEvidence {
  readonly type: "debt_interest";
  readonly debtId: string;
  readonly debtName: string;
  /** Extra principal payment recommended by the optimizer this period. */
  readonly paymentAmount: string;
  readonly annualRatePercent: string;
  /** One month of interest avoided by that payment — the action amount. */
  readonly monthlyInterestAvoided: string;
}

/** Avoidable discretionary-spend evidence preserved from the monthly report. */
export interface DiagnosisAvoidableExpenseActionEvidence {
  readonly type: "avoidable_expense";
  readonly groupKind: "merchant" | "category";
  readonly key: string;
  readonly label: string;
  readonly detectors: readonly DiagnosisAvoidableDetector[];
  readonly operationCount: number;
  /** Observed discretionary spend in the report's monthly window. */
  readonly total: string;
  readonly period: { readonly from: string; readonly to: string };
  readonly basis: "monthly_report_window";
}

/**
 * Fixed recurring charge evidence. The recurring-flows contract supplies
 * cadence and typical charge; the avoidable-expenses report independently
 * proves the same merchant/category belongs to discretionary spend. Both
 * are required — cadence alone never establishes cancelability.
 */
export interface DiagnosisRecurringFixedChargeActionEvidence {
  readonly type: "recurring_fixed_charge";
  readonly groupKind: "merchant" | "category";
  readonly key: string;
  readonly label: string;
  readonly cadence: DiagnosisActionCadence;
  readonly typicalAmount: string;
  readonly occurrences: number;
  /** Observed total in the avoidable report's monthly window. */
  readonly avoidableTotal: string;
  readonly avoidableDetectors: readonly DiagnosisAvoidableDetector[];
  readonly basis: "fixed_cadence_monthly_normalization";
}

/** Restaurant+delivery burden evidence used for the threshold reduction. */
export interface DiagnosisRestaurantDeliveryRatioActionEvidence {
  readonly type: "restaurant_delivery_ratio";
  readonly period: { readonly from: string; readonly to: string };
  readonly thresholdPercent: string;
  readonly income: string;
  readonly combinedTotal: string;
  readonly ratioPercent: string;
  readonly lookbackMonths: number;
}

export type DiagnosisActionEvidence =
  | DiagnosisDebtInterestActionEvidence
  | DiagnosisAvoidableExpenseActionEvidence
  | DiagnosisRecurringFixedChargeActionEvidence
  | DiagnosisRestaurantDeliveryRatioActionEvidence;

interface DiagnosisActionBase {
  /** Stable machine id unique within the derived list. */
  readonly id: string;
  readonly horizon: DiagnosisActionHorizon;
  /**
   * Positive estimated monthly savings or monthly cost avoided as an exact
   * decimal string. Candidates without this figure are omitted, so rendered
   * actions never carry a null/fabricated amount (S25).
   */
  readonly monthlySavings: string;
  /** Merchant/category key or debt id behind the action when one exists. */
  readonly referenceId: string | null;
}

export type DiagnosisAction = DiagnosisActionBase &
  (
    | {
        readonly kind: "debt_interest";
        readonly objectKind: "debt";
        readonly objectLabel: string;
        readonly evidence: DiagnosisDebtInterestActionEvidence;
      }
    | {
        readonly kind: "avoidable_expense";
        readonly objectKind: "merchant" | "category";
        readonly objectLabel: string;
        readonly evidence: DiagnosisAvoidableExpenseActionEvidence;
      }
    | {
        readonly kind: "recurring_fixed_charge";
        readonly objectKind: "merchant" | "category";
        readonly objectLabel: string;
        readonly evidence: DiagnosisRecurringFixedChargeActionEvidence;
      }
    | {
        readonly kind: "restaurant_delivery_ratio";
        readonly objectKind: "concept";
        readonly objectLabel: string;
        readonly evidence: DiagnosisRestaurantDeliveryRatioActionEvidence;
      }
  );

export interface DiagnosisViewModel {
  readonly currency: string;
  readonly lifecycle: DiagnosisLifecycle;
  readonly sufficiency: DiagnosisSufficiency;
  readonly sources: Readonly<
    Record<DiagnosisEndpointKey, DiagnosisResolvedSourceStatus>
  >;
  /** Inputs rejected because their own currency differed from the scope. */
  readonly currencyMismatches: readonly DiagnosisEndpointKey[];
  readonly score: DiagnosisScore;
  readonly indicators: Readonly<
    Record<DiagnosisIndicatorKey, DiagnosisIndicator>
  >;
  readonly balance: DiagnosisBalanceFacts;
  readonly monthly: DiagnosisMonthlyFacts;
  readonly cashFlowDrivers: DiagnosisCashFlowDrivers;
  readonly scenarios: DiagnosisScenarios;
  readonly distribution: DiagnosisDistribution;
  readonly savings: DiagnosisSavingsFacts;
  readonly recurringFlows: DiagnosisRecurringFlowsFacts;
  readonly alerts: readonly DiagnosisAlert[];
  readonly actions: readonly DiagnosisAction[];
}

// --- Exact decimal helpers (INV-DIN-02/03) --------------------------------------

interface ExactDecimal {
  /** Signed integer coefficient; value = coefficient / 10^scale. */
  readonly coefficient: bigint;
  readonly scale: number;
}

function pow10(exponent: number): bigint {
  return 10n ** BigInt(exponent);
}

function decimal(value: string): ExactDecimal | null {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value);
  if (!match) return null;
  const negative = match[1] === "-";
  const whole = match[2] ?? "0";
  const fraction = match[3] ?? "";
  const digits = `${whole}${fraction}`.replace(/^0+(?=\d)/, "");
  const coefficient = BigInt(digits || "0");
  return {
    coefficient: negative ? -coefficient : coefficient,
    scale: fraction.length,
  };
}

function decimalOfInteger(value: number): ExactDecimal {
  return { coefficient: BigInt(value), scale: 0 };
}

function align(a: ExactDecimal, b: ExactDecimal): [bigint, bigint, number] {
  const scale = Math.max(a.scale, b.scale);
  return [
    a.coefficient * pow10(scale - a.scale),
    b.coefficient * pow10(scale - b.scale),
    scale,
  ];
}

function addDecimal(a: ExactDecimal, b: ExactDecimal): ExactDecimal {
  const [left, right, scale] = align(a, b);
  return { coefficient: left + right, scale };
}

function subtractDecimal(a: ExactDecimal, b: ExactDecimal): ExactDecimal {
  const [left, right, scale] = align(a, b);
  return { coefficient: left - right, scale };
}

function multiplyDecimalByInteger(
  value: ExactDecimal,
  multiplier: number,
): ExactDecimal {
  return {
    coefficient: value.coefficient * BigInt(multiplier),
    scale: value.scale,
  };
}

function compareDecimal(a: ExactDecimal, b: ExactDecimal): number {
  const [left, right] = align(a, b);
  return left < right ? -1 : left > right ? 1 : 0;
}

function divRoundHalfUp(numerator: bigint, denominator: bigint): bigint {
  const quotient = numerator / denominator;
  const remainder = numerator % denominator;
  const absRemainder = remainder < 0n ? -remainder : remainder;
  const absDenominator = denominator < 0n ? -denominator : denominator;
  if (absRemainder * 2n < absDenominator) return quotient;
  const sameSign = numerator >= 0n === denominator > 0n;
  return quotient + (sameSign ? 1n : -1n);
}

/** numerator/denominator × 10^outputScale, rounded half-up. */
function ratioScaled(
  numerator: ExactDecimal,
  denominator: ExactDecimal,
  outputScale: number,
): bigint | null {
  if (denominator.coefficient === 0n) return null;
  const scaledNumerator =
    numerator.coefficient * pow10(denominator.scale + outputScale);
  const scaledDenominator =
    denominator.coefficient * pow10(numerator.scale);
  return divRoundHalfUp(scaledNumerator, scaledDenominator);
}

/** numerator/denominator × 100 × 10^outputScale, rounded half-up. */
function ratioPercentScaled(
  numerator: ExactDecimal,
  denominator: ExactDecimal,
  outputScale: number,
): bigint | null {
  if (denominator.coefficient === 0n) return null;
  const scaledNumerator =
    numerator.coefficient * pow10(denominator.scale + outputScale + 2);
  const scaledDenominator =
    denominator.coefficient * pow10(numerator.scale);
  return divRoundHalfUp(scaledNumerator, scaledDenominator);
}

function formatScaled(coefficient: bigint, scale: number): string {
  if (coefficient === 0n) {
    if (scale === 0) return "0";
    return `0.${"0".repeat(scale)}`;
  }
  const negative = coefficient < 0n;
  const digits = (negative ? -coefficient : coefficient)
    .toString()
    .padStart(scale + 1, "0");
  if (scale === 0) return `${negative ? "-" : ""}${digits}`;
  const whole = digits.slice(0, -scale);
  const fraction = digits.slice(-scale);
  return `${negative ? "-" : ""}${whole}.${fraction}`;
}

function clampScore(score: bigint): number {
  const rounded = divRoundHalfUp(score, 100n);
  if (rounded < 0n) return 0;
  if (rounded > 100n) return 100;
  return Number(rounded);
}

function stateFromScore(score: number | null): DiagnosisIndicatorState {
  if (score === null) return "unknown";
  if (score >= 85) return "ok";
  if (score >= 50) return "warn";
  return "bad";
}

function unavailableReason(
  key: DiagnosisEndpointKey,
  status: DiagnosisResolvedSourceStatus,
): string {
  if (status === "currency_mismatch") return "currency_mismatch";
  if (status === "loading" || status === "error") return "source_unavailable";
  return `missing_${key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)}`;
}

// --- Source resolution -----------------------------------------------------------

interface Resolved<T> {
  readonly status: DiagnosisResolvedSourceStatus;
  readonly value: T | null;
}

function resolveObjectSource<T>(
  source: DiagnosisSource<T> | undefined,
  currency: string,
  currencyOf: (value: T) => string,
): Resolved<T> {
  if (!source) return { status: "missing", value: null };
  if (source.status !== "ready") {
    return { status: source.status, value: null };
  }
  if (currencyOf(source.value) !== currency) {
    return { status: "currency_mismatch", value: null };
  }
  return { status: "ready", value: source.value };
}

function resolveCurrencyRows<T extends { readonly currency: string }>(
  source: DiagnosisSource<readonly T[]> | undefined,
  currency: string,
): Resolved<readonly T[]> {
  if (!source) return { status: "missing", value: null };
  if (source.status !== "ready") {
    return { status: source.status, value: null };
  }
  if (source.value.length === 0) return { status: "empty", value: [] };
  const scoped = source.value.filter((row) => row.currency === currency);
  if (scoped.length === 0) {
    return { status: "currency_mismatch", value: null };
  }
  return { status: "ready", value: scoped };
}

/**
 * Resolves a cross-currency source that carries no single currency of
 * its own (financial-diagnosis T21, S27 — the budgets summary groups
 * totals per currency). Currency scoping happens when the consumer
 * selects its group; a missing group is an honest empty state of that
 * currency, never a mismatch.
 */
function resolvePlainSource<T>(
  source: DiagnosisSource<T> | undefined,
): Resolved<T> {
  if (!source) return { status: "missing", value: null };
  if (source.status !== "ready") {
    return { status: source.status, value: null };
  }
  return { status: "ready", value: source.value };
}

// --- Indicator builders -----------------------------------------------------------

function insufficientIndicator(
  key: DiagnosisIndicatorKey,
  reason: string,
): DiagnosisIndicator {
  return {
    key,
    weight: DIAGNOSIS_SCORE_WEIGHTS[key],
    availability: "insufficient",
    score: null,
    value: null,
    unit: "none",
    state: "unknown",
    reason,
    evidence: {},
  };
}

function availableIndicator(args: {
  readonly key: DiagnosisIndicatorKey;
  readonly score: number;
  readonly value: string;
  readonly unit: "currency" | "percent" | "months";
  readonly evidence: Readonly<Record<string, string | number | null>>;
}): DiagnosisIndicator {
  return {
    key: args.key,
    weight: DIAGNOSIS_SCORE_WEIGHTS[args.key],
    availability: "available",
    score: args.score,
    value: args.value,
    unit: args.unit,
    state: stateFromScore(args.score),
    reason: null,
    evidence: args.evidence,
  };
}

function buildNetFlowIndicator(
  monthly: Resolved<MonthlySavingsView>,
): DiagnosisIndicator {
  if (monthly.status !== "ready" || !monthly.value) {
    return insufficientIndicator(
      "netFlow",
      unavailableReason("monthlySavings", monthly.status),
    );
  }
  const saved = decimal(monthly.value.saved);
  if (!saved) return insufficientIndicator("netFlow", "invalid_amount");
  const comparison = compareDecimal(saved, decimalOfInteger(0));
  const score = comparison > 0 ? 100 : comparison === 0 ? 50 : 0;
  return availableIndicator({
    key: "netFlow",
    score,
    value: monthly.value.saved,
    unit: "currency",
    evidence: {
      income: monthly.value.income,
      expense: monthly.value.expense,
      saved: monthly.value.saved,
    },
  });
}

function buildLiquidityIndicator(
  optimization: Resolved<DiagnosisOptimizationView>,
): {
  readonly indicator: DiagnosisIndicator;
  readonly threeMonthGap: string | null;
} {
  if (optimization.status !== "ready" || !optimization.value) {
    return {
      indicator: insufficientIndicator(
        "liquidity",
        unavailableReason("optimization", optimization.status),
      ),
      threeMonthGap: null,
    };
  }
  const floor = optimization.value.inputs.emergencyFloor;
  const target = decimal(floor.target);
  const savingsBalance = decimal(floor.savingsBalance);
  if (!target || !savingsBalance) {
    return {
      indicator: insufficientIndicator("liquidity", "invalid_amount"),
      threeMonthGap: null,
    };
  }
  if (compareDecimal(target, decimalOfInteger(0)) <= 0) {
    return {
      indicator: insufficientIndicator("liquidity", "zero_liquidity_target"),
      threeMonthGap: null,
    };
  }
  const monthsHundredths = ratioScaled(savingsBalance, target, 2);
  if (monthsHundredths === null) {
    return {
      indicator: insufficientIndicator("liquidity", "invalid_amount"),
      threeMonthGap: null,
    };
  }
  const scoreHundredths = divRoundHalfUp(
    monthsHundredths * 10_000n,
    BigInt(LIQUIDITY_TARGET_MONTHS * 100),
  );
  const score = clampScore(scoreHundredths);
  const targetThreeMonths = multiplyDecimalByInteger(
    target,
    LIQUIDITY_TARGET_MONTHS,
  );
  const gap = subtractDecimal(targetThreeMonths, savingsBalance);
  const gapIsPositive = compareDecimal(gap, decimalOfInteger(0)) > 0;
  return {
    indicator: availableIndicator({
      key: "liquidity",
      score,
      value: formatScaled(monthsHundredths, 2),
      unit: "months",
      evidence: {
        oneMonthEssentialExpenses: floor.target,
        savingsBalance: floor.savingsBalance,
        targetMonths: LIQUIDITY_TARGET_MONTHS,
      },
    }),
    threeMonthGap: gapIsPositive
      ? formatScaled(gap.coefficient, gap.scale)
      : "0.00",
  };
}

function buildVariableExpensesIndicator(
  expenses: Resolved<ExpensesByCategoryView>,
): DiagnosisIndicator {
  if (expenses.status !== "ready" || !expenses.value) {
    return insufficientIndicator(
      "variableExpenses",
      unavailableReason("expensesByCategory", expenses.status),
    );
  }
  const total = decimal(expenses.value.totalExpenses);
  const discretionaryRaw = expenses.value.natureTotals.discretionary;
  const discretionary =
    discretionaryRaw === undefined ? null : decimal(discretionaryRaw);
  if (!total || !discretionary) {
    return insufficientIndicator("variableExpenses", "invalid_amount");
  }
  if (compareDecimal(total, decimalOfInteger(0)) <= 0) {
    return insufficientIndicator("variableExpenses", "no_expenses");
  }
  const shareHundredths = ratioPercentScaled(discretionary, total, 2);
  if (shareHundredths === null) {
    return insufficientIndicator("variableExpenses", "invalid_amount");
  }
  const healthy = BigInt(VARIABLE_EXPENSE_HEALTHY_SHARE_PERCENT * 100);
  const high = BigInt(VARIABLE_EXPENSE_HIGH_SHARE_PERCENT * 100);
  let scoreHundredths: bigint;
  if (shareHundredths <= healthy) {
    scoreHundredths = 10_000n;
  } else if (shareHundredths >= high) {
    scoreHundredths = 0n;
  } else {
    scoreHundredths = divRoundHalfUp(
      (high - shareHundredths) * 10_000n,
      high - healthy,
    );
  }
  const score = clampScore(scoreHundredths);
  return availableIndicator({
    key: "variableExpenses",
    score,
    value: formatScaled(shareHundredths, 2),
    unit: "percent",
    evidence: {
      discretionaryExpenses: discretionaryRaw ?? null,
      totalExpenses: expenses.value.totalExpenses,
      healthySharePercent: VARIABLE_EXPENSE_HEALTHY_SHARE_PERCENT,
      highSharePercent: VARIABLE_EXPENSE_HIGH_SHARE_PERCENT,
    },
  });
}

function sumDecimals(values: readonly ExactDecimal[]): ExactDecimal {
  return values.reduce<ExactDecimal>(
    (sum, value) => addDecimal(sum, value),
    { coefficient: 0n, scale: 2 },
  );
}

function debtScore(percentHundredths: bigint): number {
  const prudent = BigInt(DEBT_PRUDENT_LIMIT_PERCENT * 100);
  const critical = BigInt(DEBT_CRITICAL_LIMIT_PERCENT * 100);
  if (percentHundredths <= prudent) {
    // 0% → 100, 30% → 70. In hundredths this exact line is 10_000 − p.
    return clampScore(10_000n - percentHundredths);
  }
  if (percentHundredths >= critical) return 0;
  // 30% → 70, 60% → 0: (60−p)×70/30, with p in hundredths.
  return clampScore(
    divRoundHalfUp(
      (critical - percentHundredths) *
        BigInt(DEBT_PRUDENT_LIMIT_SCORE) *
        100n,
      critical - prudent,
    ),
  );
}

function buildDebtIndicator(
  optimization: Resolved<DiagnosisOptimizationView>,
  monthly: Resolved<MonthlySavingsView>,
  currency: string,
): DiagnosisIndicator {
  if (optimization.status !== "ready" || !optimization.value) {
    return insufficientIndicator(
      "debt",
      unavailableReason("optimization", optimization.status),
    );
  }
  if (monthly.status !== "ready" || !monthly.value) {
    return insufficientIndicator(
      "debt",
      unavailableReason("monthlySavings", monthly.status),
    );
  }
  const income = decimal(monthly.value.income);
  if (!income) return insufficientIndicator("debt", "invalid_amount");
  if (compareDecimal(income, decimalOfInteger(0)) <= 0) {
    return insufficientIndicator("debt", "no_income");
  }
  const debts = optimization.value.inputs.debts;
  if (debts.some((debt) => debt.currency !== currency)) {
    return insufficientIndicator("debt", "currency_mismatch");
  }
  const minimums = debts.map((debt) => decimal(debt.minInstallment));
  if (minimums.some((value) => value === null)) {
    return insufficientIndicator("debt", "invalid_amount");
  }
  const minimumSum = sumDecimals(minimums as ExactDecimal[]);
  const percentHundredths = ratioPercentScaled(minimumSum, income, 2);
  if (percentHundredths === null) {
    return insufficientIndicator("debt", "invalid_amount");
  }
  const score = debtScore(percentHundredths);
  return availableIndicator({
    key: "debt",
    score,
    value: formatScaled(percentHundredths, 2),
    unit: "percent",
    evidence: {
      monthlyDebtMinimums: formatScaled(
        minimumSum.coefficient,
        minimumSum.scale,
      ),
      income: monthly.value.income,
      prudentLimitPercent: DEBT_PRUDENT_LIMIT_PERCENT,
      criticalLimitPercent: DEBT_CRITICAL_LIMIT_PERCENT,
    },
  });
}

function buildSavingsRateIndicator(
  monthly: Resolved<MonthlySavingsView>,
): DiagnosisIndicator {
  if (monthly.status !== "ready" || !monthly.value) {
    return insufficientIndicator(
      "savingsRate",
      unavailableReason("monthlySavings", monthly.status),
    );
  }
  if (monthly.value.observedRate === null) {
    return insufficientIndicator("savingsRate", "no_income");
  }
  const observed = decimal(monthly.value.observedRate);
  if (!observed) return insufficientIndicator("savingsRate", "invalid_amount");
  const target = decimalOfInteger(SAVINGS_RATE_TARGET_PERCENT);
  const scoreRatio = ratioScaled(observed, target, 2);
  if (scoreRatio === null) {
    return insufficientIndicator("savingsRate", "invalid_amount");
  }
  // ratioScaled(..., 2) is the ratio with two decimals; ×100 converts it
  // to the non-monetary 0–100 score scale.
  const score = clampScore(scoreRatio * 100n);
  return availableIndicator({
    key: "savingsRate",
    score,
    value: monthly.value.observedRate,
    unit: "percent",
    evidence: {
      observedRate: monthly.value.observedRate,
      targetRatePercent: SAVINGS_RATE_TARGET_PERCENT,
    },
  });
}

/**
 * Budget-discipline indicator (financial-diagnosis T21, S27, decision
 * L85): the real confirmed expense of the evaluated period — the same
 * expenses-by-category report total the variable-expenses indicator
 * and the hero facts already read — compared against the total
 * monthly budgeted expense of the scoped currency from the real
 * budgets summary (expense-type `monthlyAmount` normalization,
 * INV-PRB-02). Score 100 when actual ≤ budgeted, decreasing linearly
 * to 0 at exactly double the budget and beyond — computed with
 * integer-scaled decimal arithmetic, never binary floating point
 * (INV-DIN-03). Without budgets, without budgeted expense > 0 in the
 * currency or without a computable real expense the indicator is
 * honestly insufficient (S15) — never proxied, never fabricated.
 */
function buildBudgetDisciplineIndicator(
  budgetSummary: Resolved<BudgetSummaryView>,
  expenses: Resolved<ExpensesByCategoryView>,
  currency: string,
): DiagnosisIndicator {
  if (budgetSummary.status !== "ready" || !budgetSummary.value) {
    return insufficientIndicator(
      "budgetDiscipline",
      unavailableReason("budgetSummary", budgetSummary.status),
    );
  }
  const group = budgetSummary.value.currencies.find(
    (candidate) => candidate.currency === currency,
  );
  if (!group) return insufficientIndicator("budgetDiscipline", "no_budget");
  const budgeted = decimal(group.totals.expense.monthly);
  if (!budgeted) {
    return insufficientIndicator("budgetDiscipline", "invalid_amount");
  }
  if (compareDecimal(budgeted, decimalOfInteger(0)) <= 0) {
    return insufficientIndicator("budgetDiscipline", "no_budget");
  }
  if (expenses.status !== "ready" || !expenses.value) {
    return insufficientIndicator(
      "budgetDiscipline",
      unavailableReason("expensesByCategory", expenses.status),
    );
  }
  const actual = decimal(expenses.value.totalExpenses);
  if (!actual) {
    return insufficientIndicator("budgetDiscipline", "invalid_amount");
  }
  const percentHundredths = ratioPercentScaled(actual, budgeted, 2);
  if (percentHundredths === null) {
    return insufficientIndicator("budgetDiscipline", "invalid_amount");
  }
  // percentHundredths is the consumed percent with two decimals:
  // 10_000 = exactly the budget, 20_000 = exactly double. Between
  // them the score drops linearly from 100 to 0 — in hundredths the
  // exact line is 20_000 − consumed.
  let scoreHundredths: bigint;
  if (percentHundredths <= 10_000n) {
    scoreHundredths = 10_000n;
  } else if (percentHundredths >= 20_000n) {
    scoreHundredths = 0n;
  } else {
    scoreHundredths = 20_000n - percentHundredths;
  }
  const score = clampScore(scoreHundredths);
  const percentConsumed = formatScaled(percentHundredths, 2);
  return availableIndicator({
    key: "budgetDiscipline",
    score,
    value: percentConsumed,
    unit: "percent",
    evidence: {
      budgetedMonthlyExpense: group.totals.expense.monthly,
      actualExpense: expenses.value.totalExpenses,
      percentConsumed,
    },
  });
}

// --- Sections ------------------------------------------------------------------

function bandOf(score: number): DiagnosisScoreBandKey {
  const band = DIAGNOSIS_SCORE_BANDS.find(
    (candidate) => score >= candidate.min && score <= candidate.max,
  );
  return band?.key ?? "risk";
}

function deriveScore(
  indicators: Readonly<Record<DiagnosisIndicatorKey, DiagnosisIndicator>>,
): DiagnosisScore {
  const keys = Object.keys(DIAGNOSIS_SCORE_WEIGHTS) as DiagnosisIndicatorKey[];
  const available = keys.filter(
    (key) => indicators[key].availability === "available" &&
      indicators[key].score !== null,
  );
  const coveredWeight = available.reduce(
    (sum, key) => sum + DIAGNOSIS_SCORE_WEIGHTS[key],
    0,
  );
  const missingIndicators = keys.filter(
    (key) => indicators[key].availability !== "available",
  );
  if (coveredWeight < SCORE_MINIMUM_COVERED_WEIGHT) {
    return {
      value: null,
      band: null,
      availability: "insufficient",
      coveredWeight,
      missingIndicators,
    };
  }
  const weighted = available.reduce((sum, key) => {
    const score = indicators[key].score ?? 0;
    return sum + BigInt(score * DIAGNOSIS_SCORE_WEIGHTS[key]);
  }, 0n);
  const value = Number(divRoundHalfUp(weighted, BigInt(coveredWeight)));
  return {
    value,
    band: bandOf(value),
    availability: coveredWeight === 100 ? "complete" : "partial",
    coveredWeight,
    missingIndicators,
  };
}

function deriveScenarios(
  forecast: Resolved<DiagnosisForecastResponse>,
): DiagnosisScenarios {
  if (forecast.status !== "ready" || !forecast.value) {
    return {
      availability: "insufficient",
      reason: unavailableReason("forecast", forecast.status) ===
          "currency_mismatch"
        ? "currency_mismatch"
        : forecast.status === "missing" || forecast.status === "empty"
          ? "missing_forecast"
          : "source_unavailable",
      items: [],
    };
  }
  const days = forecast.value.forecast.days;
  if (days.length === 0) {
    return {
      availability: "insufficient",
      reason: "empty_forecast",
      items: [],
    };
  }
  // financial-diagnosis T21 (S28): per-scenario income/expense bands.
  // The balance line of each scenario keeps its sourceBand mapping
  // (optimal=p90, medium=p50, bad=p20); the cash-flow projection reads
  // the marginal bands — optimistic income is p90 while optimistic
  // expense is p20, pessimistic income is p20 while pessimistic
  // expense is p90 — never reversed, never the same percentile for
  // both sides of a scenario.
  const mappings = [
    { key: "optimal", sourceBand: "p90", incomeBand: "p90", expenseBand: "p20" },
    { key: "medium", sourceBand: "p50", incomeBand: "p50", expenseBand: "p50" },
    { key: "bad", sourceBand: "p20", incomeBand: "p20", expenseBand: "p90" },
  ] as const;
  const items: DiagnosisScenario[] = [];
  for (const mapping of mappings) {
    const points: DiagnosisScenarioPoint[] = [];
    for (const day of days) {
      const balance = day[mapping.sourceBand];
      if (!decimal(balance)) {
        return {
          availability: "insufficient",
          reason: "invalid_forecast_band",
          items: [],
        };
      }
      points.push({ date: day.date, balance });
    }
    // financial-diagnosis T17 (S5/S24): the forecast query horizon
    // grew to 90 days so the zero-crossing evidence covers the whole
    // attention band, but the artboard projection stays exactly 30
    // days — the scenario series is sliced, never lengthened.
    const projectedPoints = points.slice(0, DIAGNOSIS_PROJECTION_HORIZON_DAYS);
    const finalPoint = projectedPoints[projectedPoints.length - 1];
    if (!finalPoint) {
      return {
        availability: "insufficient",
        reason: "empty_forecast",
        items: [],
      };
    }
    // The cash-flow projection reads exactly the final sliced 30-day
    // point (T21, S28) — never the unsliced horizon end. The wire is
    // untrusted: absent band objects degrade to the honest missing
    // state, malformed/negative percentile values to invalid — never a
    // fabricated figure (S15). `points` indexes mirror `days` exactly,
    // so the final sliced point is the same index in both.
    const finalDay = days[projectedPoints.length - 1];
    const incomeBands: unknown = finalDay?.income;
    const expenseBands: unknown = finalDay?.expense;
    let projectedIncome: string | null = null;
    let projectedExpense: string | null = null;
    let cashFlowProjectionAvailability: "available" | "insufficient" =
      "insufficient";
    let cashFlowProjectionReason: string | null;
    if (
      incomeBands === undefined ||
      incomeBands === null ||
      expenseBands === undefined ||
      expenseBands === null
    ) {
      cashFlowProjectionReason = "missing_projection_bands";
    } else {
      const income = flowBandPercentile(incomeBands, mapping.incomeBand);
      const expense = flowBandPercentile(expenseBands, mapping.expenseBand);
      if (income === null || expense === null) {
        cashFlowProjectionReason = "invalid_projection_bands";
      } else {
        projectedIncome = income;
        projectedExpense = expense;
        cashFlowProjectionAvailability = "available";
        cashFlowProjectionReason = null;
      }
    }
    items.push({
      key: mapping.key,
      sourceBand: mapping.sourceBand,
      points: projectedPoints,
      finalBalance: finalPoint.balance,
      projectedIncome,
      projectedExpense,
      cashFlowProjectionAvailability,
      cashFlowProjectionReason,
    });
  }
  return { availability: "available", reason: null, items };
}

/**
 * Reads one percentile of an untrusted cumulative income/expense band
 * object (financial-diagnosis T21, S28): the decimal string verbatim
 * when it parses as a valid non-negative decimal — cumulative
 * projections can never be negative — null otherwise. Never coerces,
 * never fabricates.
 */
function flowBandPercentile(
  bands: unknown,
  percentile: "p20" | "p50" | "p90",
): string | null {
  if (typeof bands !== "object" || bands === null) return null;
  const value = (bands as Record<string, unknown>)[percentile];
  if (typeof value !== "string") return null;
  const parsed = decimal(value);
  if (!parsed || parsed.coefficient < 0n) return null;
  return value;
}

function deriveDistribution(
  expenses: Resolved<ExpensesByCategoryView>,
): DiagnosisDistribution {
  if (expenses.status !== "ready" || !expenses.value) {
    return {
      availability: "insufficient",
      reason: unavailableReason("expensesByCategory", expenses.status),
      totalExpenses: null,
      categories: [],
    };
  }
  if (
    expenses.value.categories.length === 0 ||
    expenses.value.totalExpenses === "0.00"
  ) {
    return {
      availability: "empty",
      totalExpenses: expenses.value.totalExpenses,
      categories: [],
    };
  }
  return {
    availability: "available",
    totalExpenses: expenses.value.totalExpenses,
    categories: expenses.value.categories,
  };
}

function anomalySeverity(
  severity: DiagnosisAnomalyView["severity"],
): DiagnosisAlertSeverity {
  if (severity === "high") return "critical";
  if (severity === "medium") return "attention";
  return "opportunity";
}

/**
 * Monetary impact of one anomaly for the priority ordering and the
 * collapsed summary (T14/T16). Burden-ratio alerts expose the combined
 * spend total / the monthly installment as their impact figure. Future
 * unknown types degrade to null — never a fabricated amount.
 */
function anomalyAmount(anomaly: DiagnosisAnomalyView): string | null {
  switch (anomaly.type) {
    case "subscription_price_increase":
      return anomaly.latestAmount;
    case "duplicate_charge":
    case "spending_spike":
      return anomaly.amount;
    case "restaurant_delivery_income_ratio":
      return anomaly.combinedTotal;
    case "vehicle_installment_income_ratio":
      return anomaly.installment;
    default:
      return null;
  }
}

/**
 * Recency date of one anomaly (T14/T16): burden-ratio alerts are
 * window aggregates, so their recency is the period end. Future
 * unknown types degrade to null.
 */
function anomalyDate(anomaly: DiagnosisAnomalyView): string | null {
  switch (anomaly.type) {
    case "subscription_price_increase":
      return anomaly.latestDate;
    case "duplicate_charge":
      return anomaly.firstDate;
    case "spending_spike":
      return anomaly.date;
    case "restaurant_delivery_income_ratio":
    case "vehicle_installment_income_ratio":
      return anomaly.period.to;
    default:
      return null;
  }
}

/**
 * Preserves the anomaly evidence the detail copy needs (T15, S21/S22)
 * exactly as the backend exposes it: occurrence counts, cluster dates,
 * classifications, baselines, deltas and modal categories. Null backend
 * categories stay null — nothing is fabricated here.
 */
function anomalyEvidence(
  anomaly: DiagnosisAnomalyView,
): DiagnosisAlertEvidence | null {
  switch (anomaly.type) {
    // duplicate_charge never reaches this helper: every duplicate
    // cluster is consolidated per concept by
    // consolidateDuplicateChargeGroup (T19, S26), which builds the
    // breakdown-rich evidence itself.
    case "subscription_price_increase":
      return {
        type: "subscription_price_increase",
        classification: anomaly.classification,
        categoryId: anomaly.categoryId,
        categoryLabel: anomaly.categoryLabel,
        baselineMedian: anomaly.baselineMedian,
        latestAmount: anomaly.latestAmount,
        latestDate: anomaly.latestDate,
        deltaPercent: anomaly.deltaPercent,
      };
    case "spending_spike":
      return {
        type: "spending_spike",
        categoryId: anomaly.categoryId,
        categoryLabel: anomaly.categoryLabel,
        amount: anomaly.amount,
        baselineMedian: anomaly.baselineMedian,
        date: anomaly.date,
      };
    case "restaurant_delivery_income_ratio":
      return {
        type: "restaurant_delivery_income_ratio",
        currency: anomaly.currency,
        period: anomaly.period,
        thresholdPercent: anomaly.thresholdPercent,
        income: anomaly.income,
        restaurantTotal: anomaly.restaurantTotal,
        deliveryTotal: anomaly.deliveryTotal,
        combinedTotal: anomaly.combinedTotal,
        ratioPercent: anomaly.ratioPercent,
        categories: anomaly.categories,
      };
    case "vehicle_installment_income_ratio":
      return {
        type: "vehicle_installment_income_ratio",
        debtId: anomaly.debtId,
        debtName: anomaly.debtName,
        currency: anomaly.currency,
        period: anomaly.period,
        installment: anomaly.installment,
        income: anomaly.income,
        lookbackMonths: anomaly.lookbackMonths,
        ratioPercent: anomaly.ratioPercent,
        attentionThresholdPercent: anomaly.attentionThresholdPercent,
        highThresholdPercent: anomaly.highThresholdPercent,
      };
    default:
      // Future unknown anomaly types carry no evidence the UI can
      // interpret — null, never a fabricated shape.
      return null;
  }
}

/** Wire severity rank for the consolidated highest-severity rule (T19). */
const WIRE_SEVERITY_RANK: Readonly<Record<DiagnosisAnomalySeverity, number>> = {
  low: 0,
  medium: 1,
  high: 2,
};

/**
 * Consolidates every duplicate_charge cluster of one backend group
 * identity into the single visible concept alert (financial-diagnosis
 * T19, S26):
 *
 * - severity is the highest underlying cluster severity;
 * - recency is the most recent cluster end date (`lastDate`), the
 *   meaningful recency of a duplicate pattern;
 * - transaction ids concatenate every underlying cluster id in
 *   endpoint order;
 * - the aggregate amount stays null for multi-cluster concepts —
 *   summing charges of different amounts/windows has no unambiguous
 *   financial meaning (they are distinct patterns whose duplicates are
 *   only *potential* overcharges), so the per-cluster amounts live in
 *   the detail breakdown instead of an invented total. A single-cluster
 *   concept keeps its exact cluster amount, which is unambiguous;
 * - the evidence exposes the concept-level totals plus the verbatim
 *   per-cluster breakdown — never averaged or blended;
 * - the modal category comes from the first cluster that carries one,
 *   null only when every cluster is uncategorized — never invented.
 */
function consolidateDuplicateChargeGroup(
  clusters: readonly DiagnosisDuplicateChargeAnomalyView[],
  firstIndex: number,
): DiagnosisAlert {
  const first = clusters[0]!;
  let highestSeverity = first.severity;
  for (const cluster of clusters) {
    if (WIRE_SEVERITY_RANK[cluster.severity] > WIRE_SEVERITY_RANK[highestSeverity]) {
      highestSeverity = cluster.severity;
    }
  }
  const occurrences = clusters.reduce(
    (sum, cluster) => sum + cluster.occurrences,
    0,
  );
  // ISO calendar dates compare lexicographically.
  const firstDate = clusters.reduce(
    (earliest, cluster) =>
      cluster.firstDate < earliest ? cluster.firstDate : earliest,
    first.firstDate,
  );
  const lastDate = clusters.reduce(
    (latest, cluster) =>
      cluster.lastDate > latest ? cluster.lastDate : latest,
    first.lastDate,
  );
  const categorized =
    clusters.find((cluster) => cluster.categoryId !== null) ?? first;
  return {
    id: `anomaly-duplicate_charge-${first.key}-${firstIndex}`,
    source: "anomaly",
    type: "duplicate_charge",
    severity: anomalySeverity(highestSeverity),
    label: first.label,
    amount: clusters.length === 1 ? first.amount : null,
    date: lastDate,
    transactionIds: clusters.flatMap((cluster) => cluster.transactionIds),
    evidence: {
      type: "duplicate_charge",
      occurrences,
      firstDate,
      lastDate,
      categoryId: categorized.categoryId,
      categoryLabel: categorized.categoryLabel,
      clusters: clusters.map((cluster) => ({
        amount: cluster.amount,
        occurrences: cluster.occurrences,
        firstDate: cluster.firstDate,
        lastDate: cluster.lastDate,
        transactionIds: cluster.transactionIds,
      })),
    },
  };
}

// --- Alert priority ordering (financial-diagnosis T14, S9/S20) ------------------

/** Explicit severity priority: critical first, opportunity last. */
const ALERT_SEVERITY_ORDER: Readonly<Record<DiagnosisAlertSeverity, number>> = {
  critical: 0,
  attention: 1,
  opportunity: 2,
};

/** Absolute value of a decimal string as an exact decimal — never float. */
function absoluteDecimal(value: string): ExactDecimal | null {
  const parsed = decimal(value);
  if (!parsed) return null;
  return {
    coefficient:
      parsed.coefficient < 0n ? -parsed.coefficient : parsed.coefficient,
    scale: parsed.scale,
  };
}

/**
 * Priority comparator (S20): severity first (critical → attention →
 * opportunity); within the same severity, higher absolute monetary
 * impact first when both amounts are available and parseable — compared
 * with integer-scaled exact decimals, never binary floating point —
 * then the more recent date first (ISO dates compare lexicographically);
 * full ties and non-comparable pairs preserve the original derivation
 * order because the sort is stable.
 */
function compareAlertsByPriority(
  a: DiagnosisAlert,
  b: DiagnosisAlert,
): number {
  const severity =
    ALERT_SEVERITY_ORDER[a.severity] - ALERT_SEVERITY_ORDER[b.severity];
  if (severity !== 0) return severity;
  if (a.amount !== null && b.amount !== null) {
    const impactA = absoluteDecimal(a.amount);
    const impactB = absoluteDecimal(b.amount);
    if (impactA && impactB) {
      const impact = compareDecimal(impactB, impactA);
      if (impact !== 0) return impact;
    }
  }
  if (a.date !== null && b.date !== null && a.date !== b.date) {
    return a.date < b.date ? 1 : -1;
  }
  return 0;
}

/**
 * The previous-complete-month severity of `month_closed_worse` (T17,
 * S24): a backward-looking closed-month fact — attention, never
 * critical. The L61 severity rule governs only the forward-looking
 * low-balance projection.
 *
 * Projected zero-balance severity (decision L61): critical when the
 * central p50 projection reaches zero in strictly less than 30 days
 * (including 0 — already at or below zero), attention when it reaches
 * zero within 90 days inclusive. Exactly 30 is not critical; exactly
 * 90 is still attention. Beyond the 90-day horizon there is no alert.
 */
export const ZERO_CROSSING_CRITICAL_DAYS = 30;
export const ZERO_CROSSING_ATTENTION_HORIZON_DAYS = 90;

/**
 * Structural validation of the untrusted zero-crossing wire evidence:
 * exactly the central band, the scoped currency, a valid ISO calendar
 * date and a non-negative integer daysAhead inside the attention
 * horizon. Anything else degrades to an honest absence — never an
 * extrapolated or fabricated crossing.
 */
function validZeroCrossing(
  zeroCrossing: unknown,
  currency: string,
): { readonly band: "p50"; readonly date: string; readonly daysAhead: number } | null {
  if (zeroCrossing === null || typeof zeroCrossing !== "object") {
    return null;
  }
  const candidate = zeroCrossing as {
    readonly band?: unknown;
    readonly currency?: unknown;
    readonly date?: unknown;
    readonly daysAhead?: unknown;
  };
  if (
    candidate.band !== "p50" ||
    candidate.currency !== currency ||
    !isValidIsoDay(candidate.date) ||
    typeof candidate.daysAhead !== "number" ||
    !Number.isInteger(candidate.daysAhead) ||
    candidate.daysAhead < 0 ||
    candidate.daysAhead > ZERO_CROSSING_ATTENTION_HORIZON_DAYS
  ) {
    return null;
  }
  return {
    band: "p50",
    date: candidate.date,
    daysAhead: candidate.daysAhead,
  };
}

function deriveAlerts(
  anomalies: Resolved<DiagnosisAnomaliesView>,
  indicators: Readonly<Record<DiagnosisIndicatorKey, DiagnosisIndicator>>,
  forecast: Resolved<DiagnosisForecastResponse>,
  monthlyBalanceChange: Resolved<DiagnosisMonthlyBalanceChangeView>,
  currency: string,
): DiagnosisAlert[] {
  const alerts: DiagnosisAlert[] = [];
  const netFlow = indicators.netFlow;
  if (netFlow.availability === "available" && netFlow.score === 0) {
    alerts.push({
      id: "indicator-net-flow-deficit",
      source: "indicator",
      type: "net_flow_deficit",
      severity: "critical",
      label: "Flujo neto",
      amount: netFlow.value,
      date: null,
      transactionIds: [],
      evidence: null,
    });
  }
  const liquidity = indicators.liquidity;
  if (
    liquidity.availability === "available" &&
    liquidity.score !== null &&
    liquidity.score < 50
  ) {
    alerts.push({
      id: "indicator-liquidity-low",
      source: "indicator",
      type: "liquidity_below_safe_floor",
      severity: "attention",
      label: "Liquidez",
      amount: null,
      date: null,
      transactionIds: [],
      evidence: null,
    });
  }
  // financial-diagnosis T17 (S24): "mes cerró peor de lo que
  // empezó" — the previous complete calendar month closed with a
  // strictly negative signed difference. Backward-looking fact over a
  // closed month, conceptually distinct from the in-progress net-flow
  // deficit: both may coexist, the copy — not suppression — makes the
  // distinction explicit.
  if (monthlyBalanceChange.status === "ready" && monthlyBalanceChange.value) {
    const view = monthlyBalanceChange.value;
    const opening = decimal(view.openingBalance);
    const closing = decimal(view.closingBalance);
    const difference = decimal(view.difference);
    if (
      opening &&
      closing &&
      difference &&
      compareDecimal(difference, decimalOfInteger(0)) < 0
    ) {
      alerts.push({
        id: "indicator-month-closed-worse",
        source: "indicator",
        type: "month_closed_worse",
        severity: "attention",
        label: "El mes cerró peor de lo que empezó",
        amount: view.difference,
        date: view.period.to,
        transactionIds: [],
        evidence: {
          type: "month_closed_worse",
          period: { from: view.period.from, to: view.period.to },
          openingBalance: view.openingBalance,
          closingBalance: view.closingBalance,
          difference: view.difference,
        },
      });
    }
  }
  // financial-diagnosis T17 (S24, decision L61): low-balance
  // projection alert from the forecast zero-crossing evidence — the
  // first day the central p50 projection reaches zero or below.
  // Critical strictly below 30 days ahead (0 included), attention up
  // to 90 inclusive; absent when null, malformed, mismatched or
  // beyond the horizon. It is a statistical projection — the copy
  // never claims the real balance hit zero, and the forward-looking
  // projection is never suppressed against the backward-looking
  // net-flow deficit: the copy differentiates them.
  if (forecast.status === "ready" && forecast.value) {
    const crossing = validZeroCrossing(
      forecast.value.forecast.zeroCrossing,
      currency,
    );
    if (crossing !== null) {
      alerts.push({
        id: "indicator-projected-zero-balance",
        source: "indicator",
        type: "projected_zero_balance",
        severity:
          crossing.daysAhead < ZERO_CROSSING_CRITICAL_DAYS
            ? "critical"
            : "attention",
        label: "Saldo proyectado hacia cero",
        amount: null,
        date: crossing.date,
        transactionIds: [],
        evidence: {
          type: "projected_zero_balance",
          band: crossing.band,
          date: crossing.date,
          daysAhead: crossing.daysAhead,
        },
      });
    }
  }
  if (anomalies.status === "ready" && anomalies.value) {
    // financial-diagnosis T19 (S21/S26): duplicate_charge clusters of
    // the same backend group identity (groupKind + key) are the same
    // visible concept — the backend legitimately emits one cluster per
    // distinct amount/time window, but the alert surface must show at
    // most one card per concept. Consolidation happens only for
    // duplicate_charge: price increases, spikes, ratio alerts and
    // distinct concepts are never merged. The consolidated unit is
    // emitted at the first cluster's endpoint position so stable-order
    // ties keep the derivation order.
    const duplicateGroups = new Map<
      string,
      DiagnosisDuplicateChargeAnomalyView[]
    >();
    for (const anomaly of anomalies.value.anomalies) {
      if (anomaly.type !== "duplicate_charge") continue;
      const groupKey = `${anomaly.groupKind}:${anomaly.key}`;
      const group = duplicateGroups.get(groupKey);
      if (group) {
        group.push(anomaly);
      } else {
        duplicateGroups.set(groupKey, [anomaly]);
      }
    }
    const emittedGroups = new Set<string>();
    for (const [index, anomaly] of anomalies.value.anomalies.entries()) {
      if (anomaly.type === "duplicate_charge") {
        const groupKey = `${anomaly.groupKind}:${anomaly.key}`;
        if (emittedGroups.has(groupKey)) continue;
        emittedGroups.add(groupKey);
        alerts.push(
          consolidateDuplicateChargeGroup(
            duplicateGroups.get(groupKey)!,
            index,
          ),
        );
        continue;
      }
      alerts.push({
        id: `anomaly-${anomaly.type}-${anomaly.key}-${index}`,
        source: "anomaly",
        type: anomaly.type,
        severity: anomalySeverity(anomaly.severity),
        label: anomaly.label,
        amount: anomalyAmount(anomaly),
        date: anomalyDate(anomaly),
        // The vehicle-installment burden evaluates a declared debt, not
        // a charge cluster — it carries no transaction ids on the wire.
        transactionIds:
          "transactionIds" in anomaly ? anomaly.transactionIds : [],
        evidence: anomalyEvidence(anomaly),
      });
    }
  }
  // Array.prototype.sort is stable (ES2019+): full ties and pairs whose
  // amounts/dates are not comparable keep the original derivation order
  // — indicator alerts first, then anomalies in endpoint order (S20).
  return alerts.sort(compareAlertsByPriority);
}

// --- Evidence-backed action plan (financial-diagnosis T18, S25) -------------

/**
 * Avoidable detectors whose semantics establish recurrence or an in-month
 * habit, making the report-window total a truthful monthly estimate.
 * Concentration/growth alone only prove a monthly spike, never recurrence.
 */
const MONTHLY_AVOIDABLE_DETECTORS: readonly DiagnosisAvoidableDetector[] = [
  "ant",
  "recurring_charge",
  "monthly_recurring",
];

type RecurringFlowGroup = DiagnosisRecurringFlowsView["groups"][number];

function positiveDecimal(value: string): ExactDecimal | null {
  const parsed = decimal(value);
  if (!parsed || parsed.coefficient <= 0n) return null;
  return parsed;
}

function nonEmptyLabel(value: string): boolean {
  return value.trim().length > 0;
}

function actionObjectKey(
  groupKind: "merchant" | "category",
  key: string,
): string {
  return `${groupKind}:${key}`;
}

/**
 * Canonical fixed-cadence monthly normalization in exact integer arithmetic:
 * weekly = 52/12 = 13/3 occurrences per month, biweekly = 26/12 = 13/6,
 * monthly = 1 and quarterly = 1/3. The result is rounded half-up to the
 * input amount's own minor-unit scale; binary floating point is never used.
 */
function normalizeFixedCadenceMonthlyAmount(
  typicalAmount: string,
  cadence: DiagnosisActionCadence,
): string | null {
  const amount = positiveDecimal(typicalAmount);
  if (!amount) return null;
  const ratio: Record<DiagnosisActionCadence, readonly [bigint, bigint]> = {
    weekly: [13n, 3n],
    biweekly: [13n, 6n],
    monthly: [1n, 1n],
    quarterly: [1n, 3n],
  };
  const [numerator, denominator] = ratio[cadence];
  const coefficient = divRoundHalfUp(
    amount.coefficient * numerator,
    denominator,
  );
  if (coefficient <= 0n) return null;
  return formatScaled(coefficient, amount.scale);
}

/**
 * Monthly reduction needed to return restaurant+delivery spend to the
 * user's strict threshold. For an N-month evidence window the exact
 * calculation is `(combinedTotal − income × thresholdPercent/100) / N`,
 * rounded half-up to the input money scale. All intermediate arithmetic is
 * bigint-scaled decimal arithmetic; a non-positive or malformed excess
 * produces no candidate.
 */
function restaurantDeliveryMonthlyReduction(args: {
  readonly combinedTotal: string;
  readonly income: string;
  readonly thresholdPercent: string;
  readonly lookbackMonths: number;
}): string | null {
  const combined = positiveDecimal(args.combinedTotal);
  const income = positiveDecimal(args.income);
  const threshold = decimal(args.thresholdPercent);
  if (
    !combined ||
    !income ||
    !threshold ||
    threshold.coefficient <= 0n ||
    !Number.isInteger(args.lookbackMonths) ||
    args.lookbackMonths <= 0
  ) {
    return null;
  }

  // thresholdPercent is a percent: T/10^ts / 100 = T/10^(ts+2).
  const thresholdCostScale = income.scale + threshold.scale + 2;
  const commonScale = Math.max(combined.scale, thresholdCostScale);
  const combinedUnits =
    combined.coefficient * pow10(commonScale - combined.scale);
  const thresholdUnits =
    income.coefficient *
    threshold.coefficient *
    pow10(commonScale - thresholdCostScale);
  const excessUnits = combinedUnits - thresholdUnits;
  if (excessUnits <= 0n) return null;

  const outputScale = Math.max(combined.scale, income.scale);
  const coefficient = divRoundHalfUp(
    excessUnits * pow10(outputScale),
    pow10(commonScale) * BigInt(args.lookbackMonths),
  );
  if (coefficient <= 0n) return null;
  return formatScaled(coefficient, outputScale);
}

function compareActionSavingsDescending(
  left: DiagnosisAction,
  right: DiagnosisAction,
): number {
  const leftAmount = decimal(left.monthlySavings);
  const rightAmount = decimal(right.monthlySavings);
  if (!leftAmount || !rightAmount) return 0;
  return compareDecimal(rightAmount, leftAmount);
}

/**
 * Derives the savings/cost-reduction recommendation list (T18, S25).
 * Candidate evidence is ordered by reliability — optimizer debt cost
 * avoidance, avoidable monthly discretionary spend, restaurant/delivery
 * threshold reduction, then cadence-normalized fixed recurring charges.
 * The final sort is strictly monetary descending; JavaScript's stable sort
 * preserves that evidence order only for exact monetary ties. No liquidity,
 * generic savings or fixed-catalog action is emitted.
 */
function deriveActions(args: {
  readonly optimization: Resolved<DiagnosisOptimizationView>;
  readonly avoidableExpenses: Resolved<AvoidableExpensesView>;
  readonly recurringFlows: Resolved<DiagnosisRecurringFlowsView>;
  readonly anomalies: Resolved<DiagnosisAnomaliesView>;
}): DiagnosisAction[] {
  const debtCandidates: DiagnosisAction[] = [];
  if (args.optimization.status === "ready" && args.optimization.value) {
    for (const allocation of args.optimization.value.debtAllocations) {
      const avoided = positiveDecimal(allocation.monthlyInterestAvoided);
      const payment = positiveDecimal(allocation.amount);
      if (!avoided || !payment || !nonEmptyLabel(allocation.name)) {
        continue;
      }
      debtCandidates.push({
        id: `debt-interest:${allocation.debtId}`,
        kind: "debt_interest",
        objectKind: "debt",
        objectLabel: allocation.name,
        horizon: "this_month",
        monthlySavings: allocation.monthlyInterestAvoided,
        referenceId: allocation.debtId,
        evidence: {
          type: "debt_interest",
          debtId: allocation.debtId,
          debtName: allocation.name,
          paymentAmount: allocation.amount,
          annualRatePercent: allocation.annualRatePercent,
          monthlyInterestAvoided: allocation.monthlyInterestAvoided,
        },
      });
    }
  }

  const fixedRecurringByObject = new Map<
    string,
    {
      readonly group: RecurringFlowGroup;
      readonly cadence: DiagnosisActionCadence;
      readonly monthlySavings: string;
    }
  >();
  if (args.recurringFlows.status === "ready" && args.recurringFlows.value) {
    for (const group of args.recurringFlows.value.groups) {
      const cadence = group.cadence;
      if (
        group.kind !== "expense" ||
        group.classification !== "fixed" ||
        cadence === "irregular" ||
        !nonEmptyLabel(group.label)
      ) {
        continue;
      }
      const monthlySavings = normalizeFixedCadenceMonthlyAmount(
        group.typicalAmount,
        cadence,
      );
      if (monthlySavings === null) continue;
      fixedRecurringByObject.set(actionObjectKey(group.groupKind, group.key), {
        group,
        cadence,
        monthlySavings,
      });
    }
  }

  const avoidableCandidates: DiagnosisAction[] = [];
  const recurringCandidates: DiagnosisAction[] = [];
  if (args.avoidableExpenses.status === "ready" && args.avoidableExpenses.value) {
    for (const group of args.avoidableExpenses.value.groups) {
      const total = positiveDecimal(group.total);
      if (!total || !nonEmptyLabel(group.label)) continue;

      const recurring = fixedRecurringByObject.get(
        actionObjectKey(group.groupKind, group.key),
      );
      if (recurring) {
        // Avoidable membership is the discretionary/cancelable evidence;
        // recurring-flow cadence is the monthly-normalization evidence. Both
        // are required for this candidate type.
        recurringCandidates.push({
          id: `recurring-fixed-charge:${group.groupKind}:${group.key}`,
          kind: "recurring_fixed_charge",
          objectKind: group.groupKind,
          objectLabel: group.label,
          horizon: "this_week",
          monthlySavings: recurring.monthlySavings,
          referenceId: group.key,
          evidence: {
            type: "recurring_fixed_charge",
            groupKind: group.groupKind,
            key: group.key,
            label: group.label,
            cadence: recurring.cadence,
            typicalAmount: recurring.group.typicalAmount,
            occurrences: recurring.group.occurrences,
            avoidableTotal: group.total,
            avoidableDetectors: group.detectors,
            basis: "fixed_cadence_monthly_normalization",
          },
        });
        continue;
      }

      const monthlyEvidence = group.detectors.some((detector) =>
        MONTHLY_AVOIDABLE_DETECTORS.includes(detector),
      );
      if (!monthlyEvidence) continue;
      avoidableCandidates.push({
        id: `avoidable-expense:${group.groupKind}:${group.key}`,
        kind: "avoidable_expense",
        objectKind: group.groupKind,
        objectLabel: group.label,
        horizon: "this_month",
        monthlySavings: group.total,
        referenceId: group.key,
        evidence: {
          type: "avoidable_expense",
          groupKind: group.groupKind,
          key: group.key,
          label: group.label,
          detectors: group.detectors,
          operationCount: group.operationCount,
          total: group.total,
          period: {
            from: args.avoidableExpenses.value.period.from,
            to: args.avoidableExpenses.value.period.to,
          },
          basis: "monthly_report_window",
        },
      });
    }
  }

  const ratioCandidates: DiagnosisAction[] = [];
  if (args.anomalies.status === "ready" && args.anomalies.value) {
    const lookbackMonths = args.anomalies.value.lookbackMonths;
    for (const anomaly of args.anomalies.value.anomalies) {
      if (anomaly.type !== "restaurant_delivery_income_ratio") continue;
      const monthlySavings = restaurantDeliveryMonthlyReduction({
        combinedTotal: anomaly.combinedTotal,
        income: anomaly.income,
        thresholdPercent: anomaly.thresholdPercent,
        lookbackMonths,
      });
      if (monthlySavings === null || !nonEmptyLabel(anomaly.label)) continue;
      ratioCandidates.push({
        id: "restaurant-delivery-ratio",
        kind: "restaurant_delivery_ratio",
        objectKind: "concept",
        objectLabel: anomaly.label,
        horizon: "this_month",
        monthlySavings,
        referenceId: "restaurant_delivery_income_ratio",
        evidence: {
          type: "restaurant_delivery_ratio",
          period: anomaly.period,
          thresholdPercent: anomaly.thresholdPercent,
          income: anomaly.income,
          combinedTotal: anomaly.combinedTotal,
          ratioPercent: anomaly.ratioPercent,
          lookbackMonths,
        },
      });
    }
  }

  return [
    ...debtCandidates,
    ...avoidableCandidates,
    ...ratioCandidates,
    ...recurringCandidates,
  ]
    .sort(compareActionSavingsDescending)
    .slice(0, DIAGNOSIS_ACTION_PLAN_MAX_ACTIONS);
}

// --- Weekly cash-flow drivers (financial-diagnosis T12, S18/S19) --------------------

const ISO_DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Strict calendar validation: rejects impossible dates like 2026-02-30. */
function isValidIsoDay(value: unknown): value is string {
  if (typeof value !== "string" || !ISO_DAY_PATTERN.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year!, month! - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month! - 1 &&
    date.getUTCDate() === day
  );
}

function insufficientDrivers(reason: string): DiagnosisCashFlowDrivers {
  return { availability: "insufficient", reason, income: [], expense: [] };
}

/**
 * Projects the endpoint weeks into the paired income/expense driver
 * series. The wire payload is untrusted: any structurally malformed
 * week (non-ISO or impossible dates, inverted bounds, non-decimal
 * amounts, non-boolean partial flag) rejects the whole series honestly
 * instead of rendering a partially wrong chart. An empty weeks array
 * is its own honest state. Valid zero-filled buckets pass through
 * untouched — they are the backend's explicit zeros, never fabricated
 * here.
 */
function deriveCashFlowDrivers(
  weeklyCashFlow: Resolved<DiagnosisWeeklyCashFlowView>,
): DiagnosisCashFlowDrivers {
  if (weeklyCashFlow.status !== "ready" || !weeklyCashFlow.value) {
    return insufficientDrivers(
      unavailableReason("weeklyCashFlow", weeklyCashFlow.status),
    );
  }
  const weeks = weeklyCashFlow.value.weeks;
  if (!Array.isArray(weeks)) {
    return insufficientDrivers("invalid_weekly_series");
  }
  if (weeks.length === 0) {
    return insufficientDrivers("empty_weekly_series");
  }
  for (const week of weeks) {
    const valid =
      week !== null &&
      typeof week === "object" &&
      isValidIsoDay(week.from) &&
      isValidIsoDay(week.to) &&
      (week.from as string) <= (week.to as string) &&
      typeof week.income === "string" &&
      decimal(week.income) !== null &&
      typeof week.expense === "string" &&
      decimal(week.expense) !== null &&
      typeof week.netFlow === "string" &&
      decimal(week.netFlow) !== null &&
      typeof week.isPartial === "boolean";
    if (!valid) {
      return insufficientDrivers("invalid_weekly_series");
    }
  }
  const project = (amountOf: (week: (typeof weeks)[number]) => string) =>
    weeks.map((week) => ({
      from: week.from,
      to: week.to,
      isPartial: week.isPartial,
      amount: amountOf(week),
    }));
  return {
    availability: "available",
    reason: null,
    income: project((week) => week.income),
    expense: project((week) => week.expense),
  };
}

// --- Main derivation --------------------------------------------------------------

/**
 * Derives the complete currency-scoped foundation used by the later visual
 * tasks. Unknown inputs stay unknown; the only partial aggregate is the
 * explicitly labelled partial score over evidence-backed indicator weights.
 */
export function deriveDiagnosisViewModel(
  input: DiagnosisDerivationInput,
): DiagnosisViewModel {
  const currency = input.currency;

  const monthlySavings = resolveObjectSource(
    input.monthlySavings,
    currency,
    (value) => value.period.currency,
  );
  const cashFlow = resolveObjectSource(
    input.cashFlow,
    currency,
    (value) => value.period.currency,
  );
  const balance = resolveCurrencyRows(input.balance, currency);
  const expensesByCategory = resolveObjectSource(
    input.expensesByCategory,
    currency,
    (value) => value.period.currency,
  );
  const forecast = resolveObjectSource(
    input.forecast,
    currency,
    (value) => value.forecast.currency,
  );
  const optimization = resolveObjectSource(
    input.optimization,
    currency,
    (value) => value.currency,
  );
  const avoidableExpenses = resolveObjectSource(
    input.avoidableExpenses,
    currency,
    (value) => value.period.currency,
  );
  const savingsSummary = resolveObjectSource(
    input.savingsSummary,
    currency,
    (value) => value.currency,
  );
  const goals = resolveCurrencyRows(input.goals, currency);
  const recurringFlows = resolveObjectSource(
    input.recurringFlows,
    currency,
    (value) => value.currency,
  );
  const anomalies = resolveObjectSource(
    input.anomalies,
    currency,
    (value) => value.currency,
  );
  const weeklyCashFlow = resolveObjectSource(
    input.weeklyCashFlow,
    currency,
    (value) => value.period.currency,
  );
  const monthlyBalanceChange = resolveObjectSource(
    input.monthlyBalanceChange,
    currency,
    (value) => value.period.currency,
  );
  const budgetSummary = resolvePlainSource(input.budgetSummary);

  const resolutions: Record<DiagnosisEndpointKey, Resolved<unknown>> = {
    monthlySavings,
    cashFlow,
    balance,
    expensesByCategory,
    forecast,
    optimization,
    avoidableExpenses,
    savingsSummary,
    goals,
    recurringFlows,
    anomalies,
    weeklyCashFlow,
    monthlyBalanceChange,
    budgetSummary,
  };
  const sources = Object.fromEntries(
    DIAGNOSIS_ENDPOINT_KEYS.map((key) => [key, resolutions[key].status]),
  ) as Record<DiagnosisEndpointKey, DiagnosisResolvedSourceStatus>;
  const currencyMismatches = DIAGNOSIS_ENDPOINT_KEYS.filter(
    (key) => resolutions[key].status === "currency_mismatch",
  );

  const core = [monthlySavings, cashFlow, balance, expensesByCategory];
  const lifecycle: DiagnosisLifecycle = core.some(
    (source) => source.status === "loading",
  )
    ? "loading"
    : core.some((source) => source.status === "error")
      ? "error"
      : core.every((source) => source.status !== "ready")
        ? "empty"
        : "ready";

  const netFlow = buildNetFlowIndicator(monthlySavings);
  const liquidityResult = buildLiquidityIndicator(optimization);
  const variableExpenses = buildVariableExpensesIndicator(
    expensesByCategory,
  );
  const debt = buildDebtIndicator(optimization, monthlySavings, currency);
  const savingsRate = buildSavingsRateIndicator(monthlySavings);
  const budgetDiscipline = buildBudgetDisciplineIndicator(
    budgetSummary,
    expensesByCategory,
    currency,
  );
  const indicators: Record<DiagnosisIndicatorKey, DiagnosisIndicator> = {
    netFlow,
    liquidity: liquidityResult.indicator,
    variableExpenses,
    debt,
    savingsRate,
    budgetDiscipline,
  };
  const score = deriveScore(indicators);

  const scopedBalance = balance.value?.[0] ?? null;
  const balanceFacts: DiagnosisBalanceFacts = scopedBalance
    ? {
        availability: "available",
        amount: scopedBalance.balance,
        source: "balance",
      }
    : forecast.value
      ? {
          availability: "available",
          amount: forecast.value.forecast.startBalance,
          source: "forecast",
        }
      : {
          availability: "insufficient",
          amount: null,
          source: null,
          reason: unavailableReason("balance", balance.status),
        };

  const monthlyFacts: DiagnosisMonthlyFacts = monthlySavings.value
    ? {
        availability: "available",
        income: monthlySavings.value.income,
        expense: monthlySavings.value.expense,
        netFlow: monthlySavings.value.saved,
        reason: null,
      }
    : {
        availability: "insufficient",
        income: null,
        expense: null,
        netFlow: null,
        reason: unavailableReason("monthlySavings", monthlySavings.status),
      };

  const savingsFacts: DiagnosisSavingsFacts = savingsSummary.value
    ? {
        availability: "available",
        reason: null,
        targetPercent: savingsSummary.value.targetPercent,
        observedRate: monthlySavings.value?.observedRate ?? null,
        recommendation: savingsSummary.value.recommendation,
        goals: goals.value ?? [],
      }
    : {
        availability: "insufficient",
        reason: unavailableReason("savingsSummary", savingsSummary.status),
        targetPercent: null,
        observedRate: monthlySavings.value?.observedRate ?? null,
        recommendation: null,
        goals: goals.value ?? [],
      };

  const recurringFacts: DiagnosisRecurringFlowsFacts = recurringFlows.value
    ? {
        availability: "available",
        reason: null,
        groups: recurringFlows.value.groups,
      }
    : {
        availability: "insufficient",
        reason: unavailableReason("recurringFlows", recurringFlows.status),
        groups: [],
      };

  const actions = deriveActions({
    optimization,
    avoidableExpenses,
    recurringFlows,
    anomalies,
  });

  return {
    currency,
    lifecycle,
    sufficiency: score.availability,
    sources,
    currencyMismatches,
    score,
    indicators,
    balance: balanceFacts,
    monthly: monthlyFacts,
    cashFlowDrivers: deriveCashFlowDrivers(weeklyCashFlow),
    scenarios: deriveScenarios(forecast),
    distribution: deriveDistribution(expensesByCategory),
    savings: savingsFacts,
    recurringFlows: recurringFacts,
    alerts: deriveAlerts(
      anomalies,
      indicators,
      forecast,
      monthlyBalanceChange,
      currency,
    ),
    actions,
  };
}
