import { shiftCalendarMonths } from "./lookback-window.js";

/**
 * Counterfactual scenario engine (analytics-insights T8, S8) —
 * domain-pure: same input, same output, no I/O, no clock, no RNG.
 * Unlike the T2 Monte Carlo forecast this is a DETERMINISTIC
 * month-by-month projection — the question is "if this happens, does
 * the balance break the emergency floor", not a probability band.
 *
 * The baseline is the expected monthly net: the radar's fixed groups
 * normalized to 30-day equivalents plus the variable groups' expected
 * monthly contribution, minus the declared-debt minimum installments —
 * resolved by the use case and injected here. Each calendar month is
 * uniform by design (the deterministic analog of the T2 day-projection).
 *
 * Scenario inputs:
 * - installment plans: a purchase of `amountMinor` split into
 *   `installments` monthly payments starting at `startMonth`
 *   (YYYY-MM). Equal floor split; the first installment absorbs the
 *   indivisible residual so the schedule always sums exactly to the
 *   amount. Payments scheduled before the projection start or beyond
 *   the horizon are still reported (inHorizon flags) but never reach
 *   the balances.
 * - category cuts: a `percentUnits` reduction of the category's
 *   `typicalMonthMinor` for `durationMonths` starting at the first
 *   projection month, CLAMPED to the elasticity `cutCeilingMinor`
 *   (T7). The clamp choice is documented: a cut beyond the ceiling is
 *   never rejected — it is clamped to the evidence-backed maximum and
 *   `clamped` + `appliedPercentUnits` surface the adjustment honestly
 *   (a rigid category clamps to 0 rather than erroring the scenario).
 *
 * Viability: a month is breached when its projected balance falls
 * strictly below `floorTargetMinor` (landing exactly on the floor is
 * still viable); `belowZero` is reported distinctly.
 *
 * Attribution: the engine is linear — each input's CUMULATIVE effect
 * on a month's deviation from baseline is a signed amount, so
 * `delta_m = balance_m − baseline_m = Σ contributions_m` exactly and
 * the attribution is honest arithmetic, not a heuristic. Money spent
 * stays spent and money saved stays saved: a plan that finishes in
 * March still shows its full cumulative cost in April, and an
 * expired cut keeps its accumulated relief.
 */

export const SCENARIO_MAX_HORIZON_MONTHS = 12;
export const SCENARIO_MAX_PLANS = 10;
export const SCENARIO_MAX_CUTS = 20;
export const SCENARIO_MAX_INSTALLMENTS = 120;

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export interface ScenarioInstallmentPlanInput {
  readonly label: string;
  /** Total purchase amount in minor units; must be > 0. */
  readonly amountMinor: bigint;
  /** Number of monthly installments; integer ≥ 1. */
  readonly installments: number;
  /** First installment month, YYYY-MM. */
  readonly startMonth: string;
}

export interface ScenarioCategoryCutInput {
  /** Elasticity category key (e.g. "restaurants", "uncategorized"). */
  readonly category: string;
  readonly label: string;
  /** Requested cut on the 0.01 percent-units scale (25% → 2500). */
  readonly percentUnits: number;
  /** Consecutive months the cut applies, from the projection start. */
  readonly durationMonths: number;
  /** Category's typical monthly spend (T7 elasticity input). */
  readonly typicalMonthMinor: bigint;
  /** Category's max plausible monthly reduction (T7 elasticity). */
  readonly cutCeilingMinor: bigint;
}

export interface ScenarioEngineInput {
  /** First projected month, YYYY-MM (index 0). */
  readonly startMonth: string;
  readonly horizonMonths: number;
  readonly startBalanceMinor: bigint;
  /** Expected monthly income (fixed equivalents + variable means). */
  readonly monthlyIncomeMinor: bigint;
  /** Expected monthly expense (fixed equivalents + variable means). */
  readonly monthlyExpenseMinor: bigint;
  /** Declared-debt minimum installments in this currency. */
  readonly monthlyDebtMinimumMinor: bigint;
  /** Emergency floor: one month of fixed essential expenses. */
  readonly floorTargetMinor: bigint;
  readonly plans: readonly ScenarioInstallmentPlanInput[];
  readonly cuts: readonly ScenarioCategoryCutInput[];
}

export interface ScenarioInstallmentPayment {
  readonly month: string;
  readonly amountMinor: bigint;
  /** False for payments scheduled outside the projected horizon. */
  readonly inHorizon: boolean;
}

export interface ResolvedInstallmentPlan {
  readonly label: string;
  readonly amountMinor: bigint;
  readonly installments: number;
  /** Per-installment amount (floor split). */
  readonly installmentAmountMinor: bigint;
  /** Indivisible minor units added to the first installment. */
  readonly residualMinor: bigint;
  readonly startMonth: string;
  /** The full schedule — inside AND outside the horizon. */
  readonly payments: readonly ScenarioInstallmentPayment[];
}

export interface ResolvedCategoryCut {
  readonly category: string;
  readonly label: string;
  readonly requestedPercentUnits: number;
  readonly appliedPercentUnits: number;
  /** Requested monthly reduction (percent × typical month). */
  readonly requestedCutMinor: bigint;
  /** Monthly reduction actually applied (clamped to the ceiling). */
  readonly appliedCutMinor: bigint;
  readonly ceilingMinor: bigint;
  readonly clamped: boolean;
  readonly durationMonths: number;
  /** In-horizon months the cut is active (may be < durationMonths). */
  readonly activeMonths: readonly string[];
}

export interface ScenarioMonthAttribution {
  readonly source: "installment" | "cut";
  /** Plan label or category key — the named input. */
  readonly key: string;
  readonly label: string;
  /**
   * The input's CUMULATIVE signed contribution to this month's delta
   * vs baseline (e.g. two paid installments report −2× the amount).
   */
  readonly deltaMinor: bigint;
}

export interface ScenarioMonthResult {
  readonly month: string;
  readonly baselineBalanceMinor: bigint;
  readonly balanceMinor: bigint;
  readonly deltaMinor: bigint;
  /** balance < floorTarget (strict — on the floor is still viable). */
  readonly floorBreached: boolean;
  readonly belowZero: boolean;
  readonly attributions: readonly ScenarioMonthAttribution[];
}

export interface ScenarioBaseline {
  readonly startBalanceMinor: bigint;
  readonly monthlyIncomeMinor: bigint;
  readonly monthlyExpenseMinor: bigint;
  readonly monthlyDebtMinimumMinor: bigint;
  readonly floorTargetMinor: bigint;
  readonly monthlyNetMinor: bigint;
}

export interface ScenarioEvaluationResult {
  readonly startMonth: string;
  readonly horizonMonths: number;
  readonly baseline: ScenarioBaseline;
  readonly plans: readonly ResolvedInstallmentPlan[];
  readonly cuts: readonly ResolvedCategoryCut[];
  readonly months: readonly ScenarioMonthResult[];
  /** True when no month breaches the floor or goes below zero. */
  readonly viable: boolean;
  readonly firstBreachedMonth: string | null;
}

function assertMonth(month: string, label: string): void {
  if (!MONTH_RE.test(month)) {
    throw new Error(`invalid ${label} month: ${JSON.stringify(month)}`);
  }
}

/** Calendar month index for YYYY-MM (year×12 + month). */
function monthIndex(month: string): number {
  return (
    Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1
  );
}

/** YYYY-MM shifted by `delta` months (pure calendar math). */
function shiftMonth(month: string, delta: number): string {
  return shiftCalendarMonths(`${month}-01`, delta).slice(0, 7);
}

/**
 * Expected monthly contribution of a variable radar group: the group's
 * own confirmed amounts extrapolated to a 30-day month —
 * `Σsamples × 30 / windowDays`, half-up. Deterministic and traceable
 * (the deterministic analog of the T2 sampling distribution).
 */
export function expectedMonthlyVariableMinor(
  samplesMinor: readonly bigint[],
  windowDays: number,
): bigint {
  if (samplesMinor.length === 0 || windowDays <= 0) {
    return 0n;
  }
  const total = samplesMinor.reduce((sum, amount) => sum + amount, 0n);
  const days = BigInt(windowDays);
  return (total * 30n + days / 2n) / days;
}

function resolvePlan(
  plan: ScenarioInstallmentPlanInput,
  startIndex: number,
  horizonMonths: number,
): ResolvedInstallmentPlan {
  assertMonth(plan.startMonth, "startMonth");
  if (
    !Number.isInteger(plan.installments) ||
    plan.installments < 1
  ) {
    throw new Error(
      `installments must be a positive integer, got: ${plan.installments}`,
    );
  }
  if (plan.amountMinor <= 0n) {
    throw new Error(
      `amountMinor must be > 0, got: ${plan.amountMinor}`,
    );
  }

  const count = BigInt(plan.installments);
  const installmentAmountMinor = plan.amountMinor / count;
  const residualMinor = plan.amountMinor % count;
  const planStart = monthIndex(plan.startMonth);

  const payments = Array.from(
    { length: plan.installments },
    (_, index): ScenarioInstallmentPayment => {
      const month = shiftMonth(plan.startMonth, index);
      const horizonIndex = planStart + index - startIndex;
      return {
        month,
        amountMinor:
          installmentAmountMinor + (index === 0 ? residualMinor : 0n),
        inHorizon: horizonIndex >= 0 && horizonIndex < horizonMonths,
      };
    },
  );

  return {
    label: plan.label,
    amountMinor: plan.amountMinor,
    installments: plan.installments,
    installmentAmountMinor,
    residualMinor,
    startMonth: plan.startMonth,
    payments,
  };
}

function resolveCut(
  cut: ScenarioCategoryCutInput,
  startMonth: string,
  horizonMonths: number,
): ResolvedCategoryCut {
  if (
    !Number.isInteger(cut.durationMonths) ||
    cut.durationMonths < 1
  ) {
    throw new Error(
      `durationMonths must be a positive integer, got: ${cut.durationMonths}`,
    );
  }
  if (
    !Number.isInteger(cut.percentUnits) ||
    cut.percentUnits < 0 ||
    cut.percentUnits > 10_000
  ) {
    throw new Error(
      `percentUnits must be an integer 0..10000, got: ${cut.percentUnits}`,
    );
  }

  // Requested monthly reduction = percent × typical month (half-up).
  const requestedCutMinor =
    (cut.typicalMonthMinor * BigInt(cut.percentUnits) + 5_000n) / 10_000n;
  // Clamp to the elasticity ceiling — never reject the scenario.
  const ceiling = cut.cutCeilingMinor > 0n ? cut.cutCeilingMinor : 0n;
  const appliedCutMinor =
    requestedCutMinor < ceiling ? requestedCutMinor : ceiling;
  const clamped = appliedCutMinor < requestedCutMinor;
  const appliedPercentUnits =
    cut.typicalMonthMinor > 0n
      ? Number(
          (appliedCutMinor * 10_000n + cut.typicalMonthMinor / 2n) /
            cut.typicalMonthMinor,
        )
      : 0;

  const activeMonths = Array.from(
    { length: Math.min(cut.durationMonths, horizonMonths) },
    (_, index) => shiftMonth(startMonth, index),
  );

  return {
    category: cut.category,
    label: cut.label,
    requestedPercentUnits: cut.percentUnits,
    appliedPercentUnits,
    requestedCutMinor,
    appliedCutMinor,
    ceilingMinor: ceiling,
    clamped,
    durationMonths: cut.durationMonths,
    activeMonths,
  };
}

/**
 * Evaluates the counterfactual scenario (S8). Throws on malformed
 * inputs — a caller-side contract violation, never a user error (same
 * convention as the forecast engine).
 */
export function evaluateScenario(
  input: ScenarioEngineInput,
): ScenarioEvaluationResult {
  if (
    !Number.isInteger(input.horizonMonths) ||
    input.horizonMonths < 1
  ) {
    throw new Error(
      `horizonMonths must be a positive integer, got: ${input.horizonMonths}`,
    );
  }
  assertMonth(input.startMonth, "startMonth");

  const startIndex = monthIndex(input.startMonth);
  const plans = input.plans.map((plan) =>
    resolvePlan(plan, startIndex, input.horizonMonths),
  );
  const cuts = input.cuts.map((cut) =>
    resolveCut(cut, input.startMonth, input.horizonMonths),
  );

  // Cumulative per-input contribution series: installments subtract,
  // cuts add. `planCumulative[p][m]` = −(payments scheduled at index
  // ≤ m inside the horizon); `cutCumulative[c][m]` = +(applied cut ×
  // active months ≤ m). Effects persist — the counterfactual balance
  // carries them forward.
  const planCumulative = plans.map((plan) => {
    const series = new Array<bigint>(input.horizonMonths).fill(0n);
    let running = 0n;
    let payIndex = 0;
    for (let month = 0; month < input.horizonMonths; month += 1) {
      while (payIndex < plan.payments.length) {
        const horizonIndex =
          monthIndex(plan.startMonth) + payIndex - startIndex;
        if (horizonIndex > month) {
          break;
        }
        if (horizonIndex >= 0) {
          running -= plan.payments[payIndex]?.amountMinor ?? 0n;
        }
        payIndex += 1;
      }
      series[month] = running;
    }
    return series;
  });

  const cutCumulative = cuts.map((cut) => {
    const series = new Array<bigint>(input.horizonMonths).fill(0n);
    let running = 0n;
    for (let month = 0; month < input.horizonMonths; month += 1) {
      if (month < cut.activeMonths.length) {
        running += cut.appliedCutMinor;
      }
      series[month] = running;
    }
    return series;
  });

  const monthlyNetMinor =
    input.monthlyIncomeMinor -
    input.monthlyExpenseMinor -
    input.monthlyDebtMinimumMinor;

  const months: ScenarioMonthResult[] = Array.from(
    { length: input.horizonMonths },
    (_, index) => {
      const baselineBalanceMinor =
        input.startBalanceMinor + monthlyNetMinor * BigInt(index + 1);
      // An input only appears once its effect is non-zero — a plan
      // that has not started is not attributed to an early month.
      const attributions: ScenarioMonthAttribution[] = [
        ...plans.map<ScenarioMonthAttribution>((plan, planIndex) => ({
          source: "installment",
          key: plan.label,
          label: plan.label,
          deltaMinor: planCumulative[planIndex]?.[index] ?? 0n,
        })),
        ...cuts.map<ScenarioMonthAttribution>((cut, cutIndex) => ({
          source: "cut",
          key: cut.category,
          label: cut.label,
          deltaMinor: cutCumulative[cutIndex]?.[index] ?? 0n,
        })),
      ].filter((entry) => entry.deltaMinor !== 0n);
      const deltaMinor = attributions.reduce(
        (sum, entry) => sum + entry.deltaMinor,
        0n,
      );
      const balanceMinor = baselineBalanceMinor + deltaMinor;
      return {
        month: shiftMonth(input.startMonth, index),
        baselineBalanceMinor,
        balanceMinor,
        deltaMinor,
        floorBreached: balanceMinor < input.floorTargetMinor,
        belowZero: balanceMinor < 0n,
        attributions,
      };
    },
  );

  const firstBreached = months.find(
    (month) => month.floorBreached || month.belowZero,
  );

  return {
    startMonth: input.startMonth,
    horizonMonths: input.horizonMonths,
    baseline: {
      startBalanceMinor: input.startBalanceMinor,
      monthlyIncomeMinor: input.monthlyIncomeMinor,
      monthlyExpenseMinor: input.monthlyExpenseMinor,
      monthlyDebtMinimumMinor: input.monthlyDebtMinimumMinor,
      floorTargetMinor: input.floorTargetMinor,
      monthlyNetMinor,
    },
    plans,
    cuts,
    months,
    viable: firstBreached === undefined,
    firstBreachedMonth: firstBreached?.month ?? null,
  };
}
