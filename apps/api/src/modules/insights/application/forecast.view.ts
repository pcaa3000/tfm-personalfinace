import { Money } from "../../shared-kernel/index.js";
import type {
  ForecastDayBandMinor,
  MonteCarloForecastResult,
  ProjectedFixedFlow,
} from "../domain/forecast-engine.js";
import type { RecurringFlowGroupView } from "./recurring-flows.view.js";

/** One cumulative flow band serialized as decimal strings (T20, S28). */
export interface ForecastFlowBandView {
  readonly p20: string;
  readonly p50: string;
  readonly p90: string;
}

/** One simulated horizon day with its balance bands (decimal strings). */
export interface ForecastDayView {
  readonly date: string;
  readonly p20: string;
  readonly p50: string;
  readonly p90: string;
  /**
   * Cumulative income projected from the simulation start up to and
   * including this day — non-negative decimal strings, percentiles
   * across the simulated trajectories (financial-diagnosis T20, S28).
   */
  readonly income: ForecastFlowBandView;
  /** Cumulative expense up to and including this day — same semantics. */
  readonly expense: ForecastFlowBandView;
}

export interface FixedFlowProjectionView {
  readonly key: string;
  readonly kind: "income" | "expense";
  readonly cadenceDays: number;
  /** Decimal string, never a float (INV-DIN-03). */
  readonly amount: string;
  readonly dates: string[];
}

/**
 * Machine-readable first-zero evidence (financial-diagnosis T17, S24,
 * decision L61): the first horizon day where the central/base
 * projection reaches zero or below. `band` names the exact projection
 * band the evidence is measured on — always `p50` (the central/base
 * projection), never silently mixed with p20/p90. `daysAhead` is 0
 * when the start balance is already at or below zero (date is the
 * snapshotDate itself); otherwise it is the 1-based horizon day of the
 * first crossing, so the <30 / <=90 severity rule can be evaluated
 * directly. Null when the central projection never reaches zero inside
 * the horizon — a crossing past the horizon end is never extrapolated.
 */
export interface ForecastZeroCrossingView {
  readonly band: "p50";
  readonly currency: string;
  readonly date: string;
  readonly daysAhead: number;
}

export interface VariableGroupForecastView {
  readonly key: string;
  readonly kind: "income" | "expense";
  readonly occurrences: number;
  readonly windowDays: number;
  /** occurrences/windowDays as a 4-decimal string (INV-DIN-03). */
  readonly dailyProbability: string;
}

/**
 * Verified structured output of the probabilistic forecast (T2, S2) —
 * every figure traces back to the reported inputs (horizon, seed,
 * trajectory count, start balance, groups) so nothing is magic.
 */
export interface ForecastView {
  readonly currency: string;
  readonly snapshotDate: string;
  readonly horizonDays: number;
  readonly seed: number;
  readonly trajectories: number;
  readonly lastTxHash: string;
  readonly window: { readonly from: string; readonly to: string };
  readonly lookbackMonths: number;
  readonly startBalance: string;
  /** The radar groups the simulation consumed (INV-HOR-05). */
  readonly groups: readonly RecurringFlowGroupView[];
  readonly fixedProjections: readonly FixedFlowProjectionView[];
  readonly variableGroups: readonly VariableGroupForecastView[];
  readonly days: readonly ForecastDayView[];
  /** Trajectories whose balance dipped below zero at least once. */
  readonly negativeTrajectories: number;
  /** P(balance < 0) as a 4-decimal string — count/trajectories. */
  readonly probabilityBelowZero: string;
  /**
   * First-zero evidence over the central projection (T17/S24) — null
   * when the p50 balance stays positive for the whole horizon.
   */
  readonly zeroCrossing: ForecastZeroCrossingView | null;
}

/** Response envelope: `cached` marks a snapshot hit vs a fresh compute. */
export interface ForecastResponse {
  readonly cached: boolean;
  readonly forecast: ForecastView;
}

function toDecimal(minorUnits: bigint, currency: string): string {
  const money = Money.fromMinorUnits(minorUnits, currency);
  if (!money.ok) {
    throw money.error;
  }
  return money.value.toDecimalString();
}

/**
 * Integer-ratio formatter: numerator/denominator with 4 decimals,
 * half-up — "3/8" → "0.3750", never a float at the boundary.
 */
export function formatRatio(numerator: number, denominator: number): string {
  if (denominator <= 0) {
    return "0.0000";
  }
  const scaled =
    (BigInt(numerator) * 10_000n + BigInt(denominator) / 2n) /
    BigInt(denominator);
  const whole = scaled / 10_000n;
  const fraction = (scaled % 10_000n).toString().padStart(4, "0");
  return `${whole}.${fraction}`;
}

/**
 * Maps the engine result to the public forecast view (T2, S2): minor
 * units in, decimal strings out — INV-DIN-02/03.
 */
export function toForecastView(input: {
  currency: string;
  snapshotDate: string;
  horizonDays: number;
  seed: number;
  lastTxHash: string;
  window: { readonly from: string; readonly to: string };
  lookbackMonths: number;
  startBalanceMinor: bigint;
  groups: readonly RecurringFlowGroupView[];
  variableGroups: readonly VariableGroupForecastView[];
  result: MonteCarloForecastResult;
}): ForecastView {
  const flowBandView = (
    band: ForecastDayBandMinor["income"],
  ): ForecastFlowBandView => ({
    p20: toDecimal(band.p20Minor, input.currency),
    p50: toDecimal(band.p50Minor, input.currency),
    p90: toDecimal(band.p90Minor, input.currency),
  });
  const dayView = (day: ForecastDayBandMinor): ForecastDayView => ({
    date: day.date,
    p20: toDecimal(day.p20Minor, input.currency),
    p50: toDecimal(day.p50Minor, input.currency),
    p90: toDecimal(day.p90Minor, input.currency),
    income: flowBandView(day.income),
    expense: flowBandView(day.expense),
  });
  const projectionView = (
    flow: ProjectedFixedFlow,
  ): FixedFlowProjectionView => ({
    key: flow.key,
    kind: flow.kind,
    cadenceDays: flow.cadenceDays,
    amount: toDecimal(flow.amountMinor, input.currency),
    dates: flow.dates,
  });
  // First-zero evidence over p50 minor units — bigint comparisons only,
  // zero itself counts as reaching zero (L61: "llega a cero").
  const zeroCrossing = deriveZeroCrossing(
    input.currency,
    input.snapshotDate,
    input.startBalanceMinor,
    input.result.days,
  );
  return {
    currency: input.currency,
    snapshotDate: input.snapshotDate,
    horizonDays: input.horizonDays,
    seed: input.seed,
    trajectories: input.result.trajectories,
    lastTxHash: input.lastTxHash,
    window: input.window,
    lookbackMonths: input.lookbackMonths,
    startBalance: toDecimal(input.startBalanceMinor, input.currency),
    groups: input.groups,
    fixedProjections: input.result.projectedFixedFlows.map(projectionView),
    variableGroups: input.variableGroups,
    days: input.result.days.map(dayView),
    negativeTrajectories: input.result.negativeTrajectories,
    probabilityBelowZero: formatRatio(
      input.result.negativeTrajectories,
      input.result.trajectories,
    ),
    zeroCrossing,
  };
}

/**
 * First day the central projection (p50) reaches zero or below —
 * `daysAhead` 0 when the start balance is already there, otherwise the
 * 1-based horizon day; null when p50 stays positive across the whole
 * horizon. Never scans p20/p90: the alert basis is the central/base
 * projection and the evidence says so explicitly via `band`.
 */
export function deriveZeroCrossing(
  currency: string,
  snapshotDate: string,
  startBalanceMinor: bigint,
  days: readonly ForecastDayBandMinor[],
): ForecastZeroCrossingView | null {
  if (startBalanceMinor <= 0n) {
    return { band: "p50", currency, date: snapshotDate, daysAhead: 0 };
  }
  const index = days.findIndex((day) => day.p50Minor <= 0n);
  if (index === -1) {
    return null;
  }
  const day = days[index];
  if (!day) {
    return null;
  }
  return { band: "p50", currency, date: day.date, daysAhead: index + 1 };
}
