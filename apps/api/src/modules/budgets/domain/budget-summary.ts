import type { BudgetEntry, BudgetEntryType } from "./budget-entry.js";

/**
 * Exact half-up division of positive minor units by a positive integer
 * divisor (annual-budget T3, S3 — INV-PRB-02): `round(n/d)` with exact
 * halves rounding UP. Chosen over truncation because a planning budget
 * should never silently understate a monthly equivalent; documented
 * here as THE rounding policy of the module and pinned by spec.
 * bigint arithmetic only — never binary float (INV-DIN-02).
 *
 * Derivation: floor(n/d + 1/2) = floor((2n + d) / 2d) for n,d > 0.
 */
export function divideHalfUpMinor(numerator: bigint, divisor: bigint): bigint {
  return (2n * numerator + divisor) / (2n * divisor);
}

const MONTHS_PER_YEAR = 12n;

/**
 * Monthly normalization of an entry in integer minor units:
 * monthly entries contribute their amount; annual entries contribute
 * `round-half-up(amount / 12)`.
 */
export function monthlyEquivalentMinor(entry: BudgetEntry): bigint {
  if (entry.frequency === "monthly") {
    return entry.amount.minorUnits;
  }
  return divideHalfUpMinor(entry.amount.minorUnits, MONTHS_PER_YEAR);
}

/**
 * Annual normalization of an entry in integer minor units:
 * annual entries contribute their amount; monthly entries contribute
 * `amount × 12` (exact, no rounding).
 */
export function annualEquivalentMinor(entry: BudgetEntry): bigint {
  if (entry.frequency === "annual") {
    return entry.amount.minorUnits;
  }
  return entry.amount.minorUnits * MONTHS_PER_YEAR;
}

export interface BudgetTypeTotals {
  readonly monthlyMinor: bigint;
  readonly annualMinor: bigint;
}

export type BudgetSummaryTotals = Record<BudgetEntryType, BudgetTypeTotals>;

export interface BudgetCurrencySummary {
  readonly currency: string;
  readonly totals: BudgetSummaryTotals;
}

function zeroTotals(): BudgetSummaryTotals {
  const zero = (): BudgetTypeTotals => ({ monthlyMinor: 0n, annualMinor: 0n });
  return { income: zero(), expense: zero(), saving: zero(), debt: zero() };
}

/**
 * INV-PRB-02: totals per type per currency with both normalizations,
 * NEVER adding amounts of different currencies — each currency gets its
 * own group. Groups are sorted by ISO code for a deterministic wire
 * shape.
 */
export function summarizeBudget(
  entries: readonly BudgetEntry[],
): BudgetCurrencySummary[] {
  const byCurrency = new Map<string, BudgetSummaryTotals>();
  for (const entry of entries) {
    const code = entry.amount.currency.code;
    let totals = byCurrency.get(code);
    if (!totals) {
      totals = zeroTotals();
      byCurrency.set(code, totals);
    }
    const bucket = totals[entry.type];
    totals[entry.type] = {
      monthlyMinor: bucket.monthlyMinor + monthlyEquivalentMinor(entry),
      annualMinor: bucket.annualMinor + annualEquivalentMinor(entry),
    };
  }
  return [...byCurrency.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([currency, totals]) => ({ currency, totals }));
}
