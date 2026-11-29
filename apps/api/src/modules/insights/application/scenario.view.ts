import { Money } from "../../shared-kernel/index.js";
import type { CategoryElasticity } from "../domain/category-elasticity.js";
import type {
  ResolvedCategoryCut,
  ResolvedInstallmentPlan,
  ScenarioEvaluationResult,
  ScenarioMonthAttribution,
  ScenarioMonthResult,
} from "../domain/scenario-engine.js";

/**
 * View for POST /insights/scenarios (analytics-insights T8, S8):
 * minor units in, decimal strings out — INV-DIN-02/03. Percents are
 * numbers like the rest of the API surface (annualRatePercent et al).
 */

export interface ScenarioAttributionView {
  readonly source: "installment" | "cut";
  readonly key: string;
  readonly label: string;
  /** Signed decimal-string contribution to the month's delta. */
  readonly delta: string;
}

export interface ScenarioPaymentView {
  readonly month: string;
  readonly amount: string;
  readonly inHorizon: boolean;
}

export interface ResolvedPlanView {
  readonly label: string;
  readonly amount: string;
  readonly installments: number;
  readonly installmentAmount: string;
  /** Indivisible minor units added to the first installment. */
  readonly residual: string;
  readonly startMonth: string;
  readonly payments: readonly ScenarioPaymentView[];
}

export interface ResolvedCutView {
  readonly category: string;
  readonly label: string;
  /** The category's T7 classification — honest context for the clamp. */
  readonly elasticity: CategoryElasticity;
  readonly requestedPercent: number;
  readonly appliedPercent: number;
  readonly requestedCut: string;
  readonly appliedCut: string;
  readonly cutCeiling: string;
  readonly clamped: boolean;
  readonly durationMonths: number;
  readonly activeMonths: readonly string[];
}

export interface ScenarioMonthView {
  readonly month: string;
  readonly baselineBalance: string;
  readonly balance: string;
  readonly delta: string;
  readonly floorBreached: boolean;
  readonly belowZero: boolean;
  readonly attributions: readonly ScenarioAttributionView[];
}

export interface ScenarioBaselineView {
  readonly startBalance: string;
  readonly monthlyIncome: string;
  readonly monthlyExpense: string;
  readonly monthlyDebtMinimum: string;
  readonly floorTarget: string;
  readonly window: { readonly from: string; readonly to: string };
  readonly lookbackMonths: number;
}

export interface ScenarioEvaluationView {
  readonly currency: string;
  readonly startMonth: string;
  readonly horizonMonths: number;
  readonly baseline: ScenarioBaselineView;
  readonly plans: readonly ResolvedPlanView[];
  readonly cuts: readonly ResolvedCutView[];
  readonly months: readonly ScenarioMonthView[];
  readonly viable: boolean;
  readonly firstBreachedMonth: string | null;
}

function toDecimal(minorUnits: bigint, currency: string): string {
  const money = Money.fromMinorUnits(minorUnits, currency);
  if (!money.ok) {
    throw money.error;
  }
  return money.value.toDecimalString();
}

/** 0.01 percent units → percent number (2500 → 25, 3750 → 37.5). */
function toPercent(units: number): number {
  return units / 100;
}

function attributionView(
  currency: string,
  entry: ScenarioMonthAttribution,
): ScenarioAttributionView {
  return {
    source: entry.source,
    key: entry.key,
    label: entry.label,
    delta: toDecimal(entry.deltaMinor, currency),
  };
}

function planView(
  currency: string,
  plan: ResolvedInstallmentPlan,
): ResolvedPlanView {
  return {
    label: plan.label,
    amount: toDecimal(plan.amountMinor, currency),
    installments: plan.installments,
    installmentAmount: toDecimal(plan.installmentAmountMinor, currency),
    residual: toDecimal(plan.residualMinor, currency),
    startMonth: plan.startMonth,
    payments: plan.payments.map<ScenarioPaymentView>((payment) => ({
      month: payment.month,
      amount: toDecimal(payment.amountMinor, currency),
      inHorizon: payment.inHorizon,
    })),
  };
}

function cutView(
  currency: string,
  cut: ResolvedCategoryCut,
  elasticityByCategory: ReadonlyMap<string, CategoryElasticity>,
): ResolvedCutView {
  return {
    category: cut.category,
    label: cut.label,
    elasticity:
      elasticityByCategory.get(cut.category) ?? "rigid",
    requestedPercent: toPercent(cut.requestedPercentUnits),
    appliedPercent: toPercent(cut.appliedPercentUnits),
    requestedCut: toDecimal(cut.requestedCutMinor, currency),
    appliedCut: toDecimal(cut.appliedCutMinor, currency),
    cutCeiling: toDecimal(cut.ceilingMinor, currency),
    clamped: cut.clamped,
    durationMonths: cut.durationMonths,
    activeMonths: cut.activeMonths,
  };
}

function monthView(
  currency: string,
  month: ScenarioMonthResult,
): ScenarioMonthView {
  return {
    month: month.month,
    baselineBalance: toDecimal(month.baselineBalanceMinor, currency),
    balance: toDecimal(month.balanceMinor, currency),
    delta: toDecimal(month.deltaMinor, currency),
    floorBreached: month.floorBreached,
    belowZero: month.belowZero,
    attributions: month.attributions.map((entry) =>
      attributionView(currency, entry),
    ),
  };
}

/**
 * Maps the engine result to the public scenario view (T8, S8) with
 * full input traceability: the resolved baseline, the requested vs
 * applied cuts and the full installment schedules (inside and outside
 * the horizon) are all echoed back.
 */
export function toScenarioView(input: {
  currency: string;
  window: { readonly from: string; readonly to: string };
  lookbackMonths: number;
  elasticityByCategory: ReadonlyMap<string, CategoryElasticity>;
  result: ScenarioEvaluationResult;
}): ScenarioEvaluationView {
  const currency = input.currency;
  const result = input.result;
  return {
    currency,
    startMonth: result.startMonth,
    horizonMonths: result.horizonMonths,
    baseline: {
      startBalance: toDecimal(
        result.baseline.startBalanceMinor,
        currency,
      ),
      monthlyIncome: toDecimal(
        result.baseline.monthlyIncomeMinor,
        currency,
      ),
      monthlyExpense: toDecimal(
        result.baseline.monthlyExpenseMinor,
        currency,
      ),
      monthlyDebtMinimum: toDecimal(
        result.baseline.monthlyDebtMinimumMinor,
        currency,
      ),
      floorTarget: toDecimal(result.baseline.floorTargetMinor, currency),
      window: input.window,
      lookbackMonths: input.lookbackMonths,
    },
    plans: result.plans.map((plan) => planView(currency, plan)),
    cuts: result.cuts.map((cut) =>
      cutView(currency, cut, input.elasticityByCategory),
    ),
    months: result.months.map((month) => monthView(currency, month)),
    viable: result.viable,
    firstBreachedMonth: result.firstBreachedMonth,
  };
}
