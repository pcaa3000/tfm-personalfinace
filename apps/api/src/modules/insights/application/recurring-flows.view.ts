import { Money } from "../../shared-kernel/index.js";
import type { RecurringFlowLine } from "./ports/recurring-flows-query.port.js";

/**
 * Liquidity-radar detection policy (analytics-insights T1, S1): every
 * confirmed income/expense line of the lookback window is grouped by
 * kind + normalized merchant (category fallback, mirroring the
 * avoidable-expenses detector precedent in modules/reports). Each group
 * is classified `fixed` or `variable` from two deterministic signals:
 *
 * - periodicity: the median inter-occurrence interval in days lands in
 *   one of the cadence bands below, and the group has at least
 *   FIXED_MIN_OCCURRENCES occurrences;
 * - amount stability: max <= 1.30 x min, expressed as the integer test
 *   100·max <= 130·min — the same tolerance the recurring_charge
 *   detector uses for subscriptions.
 *
 * A group that misses either signal is `variable`. The observed cadence
 * is still reported (`irregular` when the median lands in no band), so
 * a variable-but-monthly restaurant habit stays distinguishable from a
 * truly irregular one.
 */

/** Minimum occurrences before any group can be `fixed`. */
export const FIXED_MIN_OCCURRENCES = 3;

/** Amount stability: max <= 1.30 x min as the integer test 100·max <= 130·min. */
export const FIXED_MAX_AMOUNT_RATIO_PERCENT = 130;

export type RecurringFlowCadence =
  | "weekly"
  | "biweekly"
  | "monthly"
  | "quarterly"
  | "irregular";

/** Inclusive median-interval bands in days per cadence. */
const CADENCE_BANDS: ReadonlyArray<{
  cadence: Exclude<RecurringFlowCadence, "irregular">;
  minDays: number;
  maxDays: number;
}> = [
  { cadence: "weekly", minDays: 6, maxDays: 8 },
  { cadence: "biweekly", minDays: 13, maxDays: 15 },
  { cadence: "monthly", minDays: 27, maxDays: 33 },
  { cadence: "quarterly", minDays: 85, maxDays: 95 },
];

const DAY_MS = 86_400_000;

export interface RecurringFlowGroupView {
  readonly groupKind: "merchant" | "category";
  readonly key: string;
  readonly label: string;
  readonly kind: "income" | "expense";
  readonly classification: "fixed" | "variable";
  readonly cadence: RecurringFlowCadence;
  /** Median charge as a decimal string, never a float (INV-DIN-03). */
  readonly typicalAmount: string;
  readonly occurrences: number;
  /** Every aggregated figure links to its transactions (INV-HOR-05). */
  readonly transactionIds: string[];
}

export interface RecurringFlowsView {
  readonly currency: string;
  readonly window: { readonly from: string; readonly to: string };
  readonly lookbackMonths: number;
  /** Every detected flow group, deterministically sorted. */
  readonly groups: RecurringFlowGroupView[];
}

/**
 * Raw merchant/category flow group (T1 grouping, reused by the anomaly
 * detectors of T4): parallel arrays in insertion order — the query
 * adapter returns lines ordered by businessDate, id.
 */
export interface FlowLineGroup {
  groupKind: "merchant" | "category";
  key: string;
  label: string;
  kind: "income" | "expense";
  amountsMinor: bigint[];
  dates: string[];
  transactionIds: string[];
  /**
   * Per-charge category evidence (parallel to `transactionIds`, T15):
   * the raw ledger category of each line — null when uncategorized.
   * The anomaly detectors derive their modal category from these; the
   * grouping key itself never changes.
   */
  categoryIds: (string | null)[];
  categoryLabels: (string | null)[];
}

function toDecimal(minorUnits: bigint, currency: string): string {
  const money = Money.fromMinorUnits(minorUnits, currency);
  if (!money.ok) {
    throw money.error;
  }
  return money.value.toDecimalString();
}

/** Median of a bigint list, half-up rounding for even counts. */
export function medianMinor(values: readonly bigint[]): bigint {
  const sorted = [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid] ?? 0n;
  }
  return ((sorted[mid - 1] ?? 0n) + (sorted[mid] ?? 0n) + 1n) / 2n;
}

function groupKeyOf(line: RecurringFlowLine): string {
  return `${line.kind}:${line.merchant ?? line.categoryId ?? "uncategorized"}`;
}

export function groupFlowLines(
  lines: readonly RecurringFlowLine[],
): FlowLineGroup[] {
  const groups = new Map<string, FlowLineGroup>();
  for (const line of lines) {
    const key = groupKeyOf(line);
    const existing = groups.get(key);
    if (existing) {
      existing.amountsMinor.push(line.amountMinor);
      existing.dates.push(line.businessDate);
      existing.transactionIds.push(line.transactionId);
      existing.categoryIds.push(line.categoryId);
      existing.categoryLabels.push(line.categoryLabel);
      continue;
    }
    const groupKind = line.merchant !== null ? "merchant" : "category";
    groups.set(key, {
      groupKind,
      key: line.merchant ?? line.categoryId ?? "uncategorized",
      label:
        line.merchant ?? line.categoryLabel ?? line.categoryId ?? "uncategorized",
      kind: line.kind,
      amountsMinor: [line.amountMinor],
      dates: [line.businessDate],
      transactionIds: [line.transactionId],
      categoryIds: [line.categoryId],
      categoryLabels: [line.categoryLabel],
    });
  }
  return [...groups.values()];
}

/** Inter-occurrence gaps in days between consecutive sorted dates. */
function intervalsOf(dates: readonly string[]): bigint[] {
  const sorted = [...dates].sort();
  const gaps: bigint[] = [];
  for (let index = 1; index < sorted.length; index += 1) {
    const gap =
      (Date.parse(`${sorted[index] ?? ""}T00:00:00Z`) -
        Date.parse(`${sorted[index - 1] ?? ""}T00:00:00Z`)) /
      DAY_MS;
    gaps.push(BigInt(gap));
  }
  return gaps;
}

function cadenceOf(medianInterval: bigint): RecurringFlowCadence {
  for (const band of CADENCE_BANDS) {
    if (
      medianInterval >= BigInt(band.minDays) &&
      medianInterval <= BigInt(band.maxDays)
    ) {
      return band.cadence;
    }
  }
  return "irregular";
}

/**
 * Observed cadence of a date series (T4 reuse): `irregular` for a
 * single charge or a median gap outside every cadence band.
 */
export function flowCadence(
  dates: readonly string[],
): RecurringFlowCadence {
  const gaps = intervalsOf(dates);
  return gaps.length === 0 ? "irregular" : cadenceOf(medianMinor(gaps));
}

/**
 * Builds the recurring-flows view (T1, S1): grouping + the fixed/variable
 * policy above. Deterministic order — expenses first (kind asc), then
 * occurrences descending, then key ascending.
 */
export function toRecurringFlowsView(
  currency: string,
  window: { readonly from: string; readonly to: string },
  lookbackMonths: number,
  lines: readonly RecurringFlowLine[],
): RecurringFlowsView {
  const groups = groupFlowLines(lines).map<RecurringFlowGroupView>((group) => {
    const occurrences = group.transactionIds.length;
    const cadence = flowCadence(group.dates);

    let minMinor = group.amountsMinor[0] ?? 0n;
    let maxMinor = minMinor;
    for (const amount of group.amountsMinor) {
      if (amount < minMinor) minMinor = amount;
      if (amount > maxMinor) maxMinor = amount;
    }
    const stable =
      minMinor > 0n
        ? maxMinor * 100n <=
          minMinor * BigInt(FIXED_MAX_AMOUNT_RATIO_PERCENT)
        : maxMinor === minMinor;

    return {
      groupKind: group.groupKind,
      key: group.key,
      label: group.label,
      kind: group.kind,
      classification:
        occurrences >= FIXED_MIN_OCCURRENCES &&
        cadence !== "irregular" &&
        stable
          ? "fixed"
          : "variable",
      cadence,
      typicalAmount: toDecimal(medianMinor(group.amountsMinor), currency),
      occurrences,
      transactionIds: group.transactionIds,
    };
  });

  groups.sort((a, b) => {
    if (a.kind !== b.kind) {
      return a.kind.localeCompare(b.kind);
    }
    if (a.occurrences !== b.occurrences) {
      return b.occurrences - a.occurrences;
    }
    return a.key.localeCompare(b.key);
  });

  return { currency, window, lookbackMonths, groups };
}
