import { Money } from "../../shared-kernel/index.js";
import type { RecurringFlowLine } from "./ports/recurring-flows-query.port.js";
import {
  FIXED_MAX_AMOUNT_RATIO_PERCENT,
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
 * - `duplicate_charge`: clusters of same-group charges with identical
 *   `amountMinor` chained by gaps of at most
 *   {@link DUPLICATE_MAX_DAYS_APART} days — see the clustering rule on
 *   {@link detectDuplicateCharges}.
 * - `spending_spike`: per-group Tukey fences — a charge beyond
 *   Q3 + 1.5·IQR flags as an impulsive outlier (groups need at least
 *   {@link SPIKE_MIN_OCCURRENCES} charges). Exactly on the fence does
 *   NOT flag.
 *
 * Every emitted anomaly carries the inputs the T5 narrative layer
 * needs — baselines, deltas, dates and transaction ids — so the LLM
 * never has to do arithmetic (S5).
 *
 * financial-diagnosis T15 (S21/S22) — evidence quality:
 *
 * - Duplicate charges are consolidated financially: one alert per
 *   coherent cluster, never one alert per pair (a daily repeated
 *   identical fare is ONE pattern, not dozens of pair alerts).
 * - The `subscription_price_increase` type name is preserved for
 *   consumers, but every flagged increase carries a machine-readable
 *   `classification` — see {@link PriceIncreaseClassification} — so
 *   category-grouped or unstable/weekly-cadence recurring spend is
 *   never presented as a subscription.
 * - Every anomaly exposes the best available category evidence
 *   (`categoryId`/`categoryLabel`, modal category of its own charges)
 *   so the UI can name category + merchant/concept honestly. Null only
 *   when every charge is uncategorized — never invented.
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

/**
 * Machine-readable classification of a flagged price increase
 * (financial-diagnosis T15, S22): the public type
 * `subscription_price_increase` is preserved so consumers keep
 * compiling, but the type name alone never justifies subscription
 * copy. The classification states what the cadence/stability evidence
 * actually supports:
 *
 * - `subscription`: merchant-level group, monthly/quarterly cadence
 *   and a stable baseline (100·max <= 130·min over the pre-latest
 *   charges, the T1 fixed-flow tolerance) — evidence consistent with
 *   a contracted periodic fee.
 * - `recurring_charge`: merchant-level group whose evidence is weaker
 *   — weekly/biweekly cadence (habitual-consumption shaped, e.g.
 *   transport/food merchants whose amounts merely repeat) or an
 *   unstable baseline. Honest copy: "cargo/gasto recurrente", never
 *   "suscripción".
 * - `recurring_category_spend`: category-fallback group — an
 *   aggregation of potentially many merchants, never a subscription.
 */
export type PriceIncreaseClassification =
  | "subscription"
  | "recurring_charge"
  | "recurring_category_spend";

/** Cadences consistent with a contracted periodic fee (S22). */
const SUBSCRIPTION_CADENCES: ReadonlySet<string> = new Set([
  "monthly",
  "quarterly",
]);

export interface SubscriptionPriceIncreaseAnomalyView {
  readonly type: "subscription_price_increase";
  readonly groupKind: "merchant" | "category";
  readonly key: string;
  readonly label: string;
  readonly severity: AnomalySeverity;
  /** What the cadence/stability evidence supports — never copy input alone. */
  readonly classification: PriceIncreaseClassification;
  /** Modal category of the group's charges, null when all uncategorized. */
  readonly categoryId: string | null;
  readonly categoryLabel: string | null;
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
  /** Charges consolidated in this cluster — always >= 2 (S21). */
  readonly occurrences: number;
  /** First charge of the cluster (legacy pair contract preserved). */
  readonly firstTransactionId: string;
  readonly firstDate: string;
  /** Second charge of the cluster (legacy pair contract preserved). */
  readonly secondTransactionId: string;
  readonly secondDate: string;
  /** Most recent charge of the cluster — the cluster end date. */
  readonly lastTransactionId: string;
  readonly lastDate: string;
  /** Days between the first and second charge — the triggering pair gap. */
  readonly daysApart: number;
  /** Modal category of the cluster charges, null when all uncategorized. */
  readonly categoryId: string | null;
  readonly categoryLabel: string | null;
  /** Every charge of the cluster, in date order (INV-HOR-05). */
  readonly transactionIds: string[];
}

export interface SpendingSpikeAnomalyView {
  readonly type: "spending_spike";
  readonly groupKind: "merchant" | "category";
  readonly key: string;
  readonly label: string;
  readonly severity: AnomalySeverity;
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
  readonly categoryId: string | null;
  readonly categoryLabel: string | null;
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
      categoryId: group.categoryIds[index] ?? null,
      categoryLabel: group.categoryLabels[index] ?? null,
    }))
    .sort((a, b) =>
      a.date === b.date
        ? a.transactionId.localeCompare(b.transactionId)
        : a.date.localeCompare(b.date),
    );
}

/**
 * Best available category evidence of a charge set (T15): the modal
 * non-null category id — most frequent wins, ties broken by the most
 * recent charge (the input order is date order). The label is the
 * latest non-null label observed for that category. Null/null only
 * when every charge is uncategorized — never invented.
 */
function categoryEvidenceOf(charges: readonly Charge[]): {
  categoryId: string | null;
  categoryLabel: string | null;
} {
  const counts = new Map<
    string,
    { count: number; lastIndex: number; label: string | null }
  >();
  charges.forEach((charge, index) => {
    if (charge.categoryId === null) {
      return;
    }
    const entry = counts.get(charge.categoryId) ?? {
      count: 0,
      lastIndex: -1,
      label: null,
    };
    entry.count += 1;
    entry.lastIndex = index;
    if (charge.categoryLabel !== null) {
      entry.label = charge.categoryLabel;
    }
    counts.set(charge.categoryId, entry);
  });
  let bestId: string | null = null;
  let bestCount = 0;
  let bestLastIndex = -1;
  for (const [id, entry] of counts) {
    if (
      entry.count > bestCount ||
      (entry.count === bestCount && entry.lastIndex > bestLastIndex)
    ) {
      bestId = id;
      bestCount = entry.count;
      bestLastIndex = entry.lastIndex;
    }
  }
  if (bestId === null) {
    return { categoryId: null, categoryLabel: null };
  }
  return {
    categoryId: bestId,
    categoryLabel: counts.get(bestId)?.label ?? null,
  };
}

/**
 * Amount stability of a baseline (T1 fixed-flow tolerance): max <=
 * 1.30 x min as the integer test 100·max <= 130·min.
 */
function baselineIsStable(baseline: readonly Charge[]): boolean {
  let minMinor = baseline[0]?.amountMinor ?? 0n;
  let maxMinor = minMinor;
  for (const charge of baseline) {
    if (charge.amountMinor < minMinor) minMinor = charge.amountMinor;
    if (charge.amountMinor > maxMinor) maxMinor = charge.amountMinor;
  }
  return minMinor > 0n
    ? maxMinor * 100n <= minMinor * BigInt(FIXED_MAX_AMOUNT_RATIO_PERCENT)
    : maxMinor === minMinor;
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
    // S22 classification: what the cadence/stability evidence supports.
    // A category-fallback group aggregates merchants and can never be a
    // subscription; a merchant group needs monthly/quarterly cadence
    // AND a stable baseline — weekly/biweekly repetition or unstable
    // amounts is habitual spend, honestly a recurring charge.
    const classification: PriceIncreaseClassification =
      group.groupKind === "category"
        ? "recurring_category_spend"
        : SUBSCRIPTION_CADENCES.has(flowCadence(group.dates)) &&
            baselineIsStable(baseline)
          ? "subscription"
          : "recurring_charge";
    const category = categoryEvidenceOf(charges);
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
      classification,
      categoryId: category.categoryId,
      categoryLabel: category.categoryLabel,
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

/**
 * Duplicate-charge clustering rule (financial-diagnosis T15, S21):
 * inside each group, charges sharing the exact same `amountMinor` form
 * clusters as the maximal date-ordered runs where every consecutive
 * pair is at most {@link DUPLICATE_MAX_DAYS_APART} days apart — the
 * transitive closure of the pairwise rule. Because dates are sorted,
 * a consecutive gap over the bound always breaks the chain (no later
 * charge can bridge it), so runs ARE the connected components of the
 * pair graph. Every run of 2+ charges emits exactly ONE anomaly with
 * the full occurrence count, first/last dates and every transaction
 * id; runs separated by a larger gap, distinct amounts or distinct
 * merchants stay separate alerts. Detection semantics are unchanged —
 * every pair the pairwise detector flagged is inside exactly one
 * cluster; only the emission is consolidated.
 */
function detectDuplicateCharges(
  groups: readonly FlowLineGroup[],
  currency: string,
): DuplicateChargeAnomalyView[] {
  const flagged: DuplicateChargeAnomalyView[] = [];
  for (const group of groups) {
    const charges = chargesOf(group);
    const byAmount = new Map<bigint, Charge[]>();
    for (const charge of charges) {
      const bucket = byAmount.get(charge.amountMinor);
      if (bucket) {
        bucket.push(charge);
      } else {
        byAmount.set(charge.amountMinor, [charge]);
      }
    }
    for (const sameAmount of byAmount.values()) {
      let runStart = 0;
      // Inclusive end index scan: a run breaks when the consecutive
      // gap exceeds the bound (or the bucket ends).
      for (let index = 1; index <= sameAmount.length; index += 1) {
        const previous = sameAmount[index - 1];
        const current = sameAmount[index];
        const breaks =
          index === sameAmount.length ||
          !previous ||
          !current ||
          daysBetween(previous.date, current.date) >
            DUPLICATE_MAX_DAYS_APART;
        if (!breaks) {
          continue;
        }
        const run = sameAmount.slice(runStart, index);
        runStart = index;
        const first = run[0];
        const second = run[1];
        const last = run[run.length - 1];
        if (!first || !second || !last) {
          continue;
        }
        const category = categoryEvidenceOf(run);
        flagged.push({
          type: "duplicate_charge",
          groupKind: group.groupKind,
          key: group.key,
          label: group.label,
          // A double charge is a candidate refund — always high.
          severity: "high",
          amount: toDecimal(first.amountMinor, currency),
          occurrences: run.length,
          firstTransactionId: first.transactionId,
          firstDate: first.date,
          secondTransactionId: second.transactionId,
          secondDate: second.date,
          lastTransactionId: last.transactionId,
          lastDate: last.date,
          daysApart: daysBetween(first.date, second.date),
          categoryId: category.categoryId,
          categoryLabel: category.categoryLabel,
          transactionIds: run.map((charge) => charge.transactionId),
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
    const category = categoryEvidenceOf(charges);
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
        categoryId: category.categoryId,
        categoryLabel: category.categoryLabel,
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
