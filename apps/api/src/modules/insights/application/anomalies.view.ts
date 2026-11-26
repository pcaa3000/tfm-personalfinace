import { Money } from "../../shared-kernel/index.js";
import type { RecurringFlowLine } from "./ports/recurring-flows-query.port.js";
import {
  flowCadence,
  groupFlowLines,
  medianMinor,
  type FlowLineGroup,
} from "./recurring-flows.view.js";

/**
 * Anomaly detection policy (analytics-insights T4, S4): three
 * deterministic detectors run over the confirmed expense lines of the
 * lookback window — anomalies are FLAGGED and surfaced, never removed
 * or altered (docs/04). Every detector reuses the T1 merchant/category
 * grouping (merchant key, category fallback) so the same charge groups
 * feed the liquidity radar and the anomaly surface.
 *
 * - `subscription_price_increase`: recurring expense groups (the T1
 *   cadence bands, >= 3 occurrences) whose most recent charge exceeds
 *   the median of the prior charges by more than
 *   {@link PRICE_INCREASE_MIN_DELTA_PERCENT}% — silent subscription
 *   hikes. Exactly at the threshold does NOT flag.
 * - `duplicate_charge`: pairs of same-group charges with identical
 *   `amountMinor` at most {@link DUPLICATE_MAX_DAYS_APART} days apart —
 *   the boundary is inclusive.
 * - `spending_spike`: per-group Tukey fences — a charge beyond
 *   Q3 + 1.5·IQR flags as an impulsive outlier (groups need at least
 *   {@link SPIKE_MIN_OCCURRENCES} charges). Exactly on the fence does
 *   NOT flag.
 *
 * Every emitted anomaly carries the inputs the T5 narrative layer
 * needs — baselines, deltas, dates and transaction ids — so the LLM
 * never has to do arithmetic (S5).
 */

export type AnomalyType =
  | "subscription_price_increase"
  | "duplicate_charge"
  | "spending_spike";

export type AnomalySeverity = "low" | "medium" | "high";

/**
 * Price-increase detector: the latest charge must exceed the prior
 * median by more than 10% — the integer test
 * 100·latest > 110·median. Exactly +10% stays silent.
 */
export const PRICE_INCREASE_MIN_DELTA_PERCENT = 110;

/**
 * Price-increase detector: recurring groups need at least this many
 * charges — the T1 fixed-flow minimum, so a lone pair never counts as
 * a subscription baseline.
 */
export const PRICE_INCREASE_MIN_OCCURRENCES = 3;

/** Severity bands for the price increase: delta >= 50% high, >= 25% medium. */
export const PRICE_INCREASE_MEDIUM_DELTA_PERCENT = 125;
export const PRICE_INCREASE_HIGH_DELTA_PERCENT = 150;

/** Duplicate detector: same-amount charges at most this many days apart. */
export const DUPLICATE_MAX_DAYS_APART = 3;

/** Spike detector: per-group Tukey fences need at least 4 charges. */
export const SPIKE_MIN_OCCURRENCES = 4;

/**
 * Spike fence multiplier: a charge flags when amount > Q3 + 1.5·IQR,
 * the integer test 2·amount > 2·Q3 + 3·IQR. Severity bands reuse the
 * same shape — medium beyond Q3 + 2·IQR, high beyond Q3 + 3·IQR (with
 * IQR = 0 every exceedance is high: a flat baseline makes any jump
 * remarkable).
 */
export const SPIKE_FENCE_IQR_NUMERATOR = 3n;
export const SPIKE_MEDIUM_IQR_NUMERATOR = 4n;
export const SPIKE_HIGH_IQR_NUMERATOR = 6n;

export interface SubscriptionPriceIncreaseAnomalyView {
  readonly type: "subscription_price_increase";
  readonly groupKind: "merchant" | "category";
  readonly key: string;
  readonly label: string;
  readonly severity: AnomalySeverity;
  /** Median of every charge before the latest — decimal string. */
  readonly baselineMedian: string;
  readonly baselineOccurrences: number;
  readonly latestAmount: string;
  readonly latestDate: string;
  readonly latestTransactionId: string;
  /** (latest − median)/median as a percent with 2 decimals — "11.00". */
  readonly deltaPercent: string;
  /** Every charge of the group, latest last (INV-HOR-05). */
  readonly transactionIds: string[];
}

export interface DuplicateChargeAnomalyView {
  readonly type: "duplicate_charge";
  readonly groupKind: "merchant" | "category";
  readonly key: string;
  readonly label: string;
  readonly severity: AnomalySeverity;
  readonly amount: string;
  readonly firstTransactionId: string;
  readonly firstDate: string;
  readonly secondTransactionId: string;
  readonly secondDate: string;
  readonly daysApart: number;
  readonly transactionIds: string[];
}

export interface SpendingSpikeAnomalyView {
  readonly type: "spending_spike";
  readonly groupKind: "merchant" | "category";
  readonly key: string;
  readonly label: string;
  readonly severity: AnomalySeverity;
  readonly amount: string;
  readonly date: string;
  readonly transactionId: string;
  readonly baselineMedian: string;
  readonly q1: string;
  readonly q3: string;
  readonly iqr: string;
  readonly upperFence: string;
  readonly occurrences: number;
  /** Every charge of the group (INV-HOR-05). */
  readonly transactionIds: string[];
}

export type AnomalyView =
  | SubscriptionPriceIncreaseAnomalyView
  | DuplicateChargeAnomalyView
  | SpendingSpikeAnomalyView;

export interface AnomaliesView {
  readonly currency: string;
  readonly window: { readonly from: string; readonly to: string };
  readonly lookbackMonths: number;
  /** Every detected anomaly, in detector order then key. */
  readonly anomalies: AnomalyView[];
}

interface Charge {
  readonly amountMinor: bigint;
  readonly date: string;
  readonly transactionId: string;
}

const DAY_MS = 86_400_000;

const TYPE_ORDER: Readonly<Record<AnomalyType, number>> = {
  subscription_price_increase: 0,
  duplicate_charge: 1,
  spending_spike: 2,
};

function toDecimal(minorUnits: bigint, currency: string): string {
  const money = Money.fromMinorUnits(minorUnits, currency);
  if (!money.ok) {
    throw money.error;
  }
  return money.value.toDecimalString();
}

/** part/whole as a percent with 2 decimals, half-up — "11.00". */
function formatPercent(part: bigint, whole: bigint): string {
  if (whole <= 0n) {
    return "0.00";
  }
  const hundredths = (part * 10_000n + whole / 2n) / whole;
  const units = hundredths / 100n;
  const fraction = (hundredths % 100n).toString().padStart(2, "0");
  return `${units}.${fraction}`;
}

function daysBetween(a: string, b: string): number {
  return Math.abs(
    Math.round(
      (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) /
        DAY_MS,
    ),
  );
}

/** Charges of a group ordered by (businessDate, transactionId). */
function chargesOf(group: FlowLineGroup): Charge[] {
  return group.transactionIds
    .map<Charge>((transactionId, index) => ({
      amountMinor: group.amountsMinor[index] ?? 0n,
      date: group.dates[index] ?? "",
      transactionId,
    }))
    .sort((a, b) =>
      a.date === b.date
        ? a.transactionId.localeCompare(b.transactionId)
        : a.date.localeCompare(b.date),
    );
}

function detectPriceIncreases(
  groups: readonly FlowLineGroup[],
  currency: string,
): SubscriptionPriceIncreaseAnomalyView[] {
  const flagged: SubscriptionPriceIncreaseAnomalyView[] = [];
  for (const group of groups) {
    const charges = chargesOf(group);
    if (
      charges.length < PRICE_INCREASE_MIN_OCCURRENCES ||
      flowCadence(group.dates) === "irregular"
    ) {
      continue;
    }
    const latest = charges[charges.length - 1];
    if (!latest) {
      continue;
    }
    const baseline = charges.slice(0, -1);
    const median = medianMinor(baseline.map((c) => c.amountMinor));
    if (
      median <= 0n ||
      latest.amountMinor * 100n <=
        median * BigInt(PRICE_INCREASE_MIN_DELTA_PERCENT)
    ) {
      continue;
    }
    const severity: AnomalySeverity =
      latest.amountMinor * 100n >=
      median * BigInt(PRICE_INCREASE_HIGH_DELTA_PERCENT)
        ? "high"
        : latest.amountMinor * 100n >=
            median * BigInt(PRICE_INCREASE_MEDIUM_DELTA_PERCENT)
          ? "medium"
          : "low";
    flagged.push({
      type: "subscription_price_increase",
      groupKind: group.groupKind,
      key: group.key,
      label: group.label,
      severity,
      baselineMedian: toDecimal(median, currency),
      baselineOccurrences: baseline.length,
      latestAmount: toDecimal(latest.amountMinor, currency),
      latestDate: latest.date,
      latestTransactionId: latest.transactionId,
      deltaPercent: formatPercent(latest.amountMinor - median, median),
      transactionIds: charges.map((c) => c.transactionId),
    });
  }
  return flagged;
}

function detectDuplicateCharges(
  groups: readonly FlowLineGroup[],
  currency: string,
): DuplicateChargeAnomalyView[] {
  const flagged: DuplicateChargeAnomalyView[] = [];
  for (const group of groups) {
    const charges = chargesOf(group);
    for (let i = 0; i < charges.length; i += 1) {
      for (let j = i + 1; j < charges.length; j += 1) {
        const first = charges[i];
        const second = charges[j];
        if (!first || !second) {
          continue;
        }
        const daysApart = daysBetween(first.date, second.date);
        if (
          first.amountMinor !== second.amountMinor ||
          daysApart > DUPLICATE_MAX_DAYS_APART
        ) {
          continue;
        }
        flagged.push({
          type: "duplicate_charge",
          groupKind: group.groupKind,
          key: group.key,
          label: group.label,
          // A double charge is a candidate refund — always high.
          severity: "high",
          amount: toDecimal(first.amountMinor, currency),
          firstTransactionId: first.transactionId,
          firstDate: first.date,
          secondTransactionId: second.transactionId,
          secondDate: second.date,
          daysApart,
          transactionIds: [first.transactionId, second.transactionId],
        });
      }
    }
  }
  return flagged;
}

function detectSpendingSpikes(
  groups: readonly FlowLineGroup[],
  currency: string,
): SpendingSpikeAnomalyView[] {
  const flagged: SpendingSpikeAnomalyView[] = [];
  for (const group of groups) {
    const charges = chargesOf(group);
    if (charges.length < SPIKE_MIN_OCCURRENCES) {
      continue;
    }
    const sorted = [...charges]
      .map((c) => c.amountMinor)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const half = Math.floor(sorted.length / 2);
    // Tukey hinges: for odd counts the overall median stays out of
    // both halves.
    const q1 = medianMinor(sorted.slice(0, half));
    const q3 = medianMinor(sorted.slice(sorted.length - half));
    const iqr = q3 - q1;
    // Fence numerator over the integer test 2·amount > 2·Q3 + k·IQR.
    const exceeds = (amount: bigint, numerator: bigint): boolean =>
      amount * 2n > q3 * 2n + iqr * numerator;
    for (const charge of charges) {
      if (!exceeds(charge.amountMinor, SPIKE_FENCE_IQR_NUMERATOR)) {
        continue;
      }
      const severity: AnomalySeverity = exceeds(
        charge.amountMinor,
        SPIKE_HIGH_IQR_NUMERATOR,
      )
        ? "high"
        : exceeds(charge.amountMinor, SPIKE_MEDIUM_IQR_NUMERATOR)
          ? "medium"
          : "low";
      flagged.push({
        type: "spending_spike",
        groupKind: group.groupKind,
        key: group.key,
        label: group.label,
        severity,
        amount: toDecimal(charge.amountMinor, currency),
        date: charge.date,
        transactionId: charge.transactionId,
        baselineMedian: toDecimal(medianMinor(sorted), currency),
        q1: toDecimal(q1, currency),
        q3: toDecimal(q3, currency),
        iqr: toDecimal(iqr, currency),
        // Exact rational fence reported minor-rounded for narrative.
        upperFence: toDecimal(
          (q3 * 2n + iqr * SPIKE_FENCE_IQR_NUMERATOR + 1n) / 2n,
          currency,
        ),
        occurrences: charges.length,
        transactionIds: charges.map((c) => c.transactionId),
      });
    }
  }
  return flagged;
}

function primaryDateOf(anomaly: AnomalyView): string {
  switch (anomaly.type) {
    case "subscription_price_increase":
      return anomaly.latestDate;
    case "duplicate_charge":
      return anomaly.firstDate;
    case "spending_spike":
      return anomaly.date;
  }
}

/**
 * Builds the anomalies view (T4, S4): expense lines only — incomes and
 * transfers never enter any detector — grouped exactly like the
 * liquidity radar, then the three detectors above. Deterministic
 * order: detector type (declaration order), then key, date and first
 * transaction id.
 */
export function toAnomaliesView(
  currency: string,
  window: { readonly from: string; readonly to: string },
  lookbackMonths: number,
  lines: readonly RecurringFlowLine[],
): AnomaliesView {
  const expenseGroups = groupFlowLines(lines).filter(
    (group) => group.kind === "expense",
  );

  const anomalies: AnomalyView[] = [
    ...detectPriceIncreases(expenseGroups, currency),
    ...detectDuplicateCharges(expenseGroups, currency),
    ...detectSpendingSpikes(expenseGroups, currency),
  ];

  anomalies.sort((a, b) => {
    if (TYPE_ORDER[a.type] !== TYPE_ORDER[b.type]) {
      return TYPE_ORDER[a.type] - TYPE_ORDER[b.type];
    }
    if (a.key !== b.key) {
      return a.key.localeCompare(b.key);
    }
    const dateCompare = primaryDateOf(a).localeCompare(primaryDateOf(b));
    if (dateCompare !== 0) {
      return dateCompare;
    }
    return (a.transactionIds[0] ?? "").localeCompare(
      b.transactionIds[0] ?? "",
    );
  });

  return { currency, window, lookbackMonths, anomalies };
}
