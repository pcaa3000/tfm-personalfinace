import {
  assessCategoryElasticity,
  CADENCE_STEP_DAYS,
  monthlyEquivalentMinor as cadenceMonthlyEquivalentMinor,
} from "../../insights/index.js";
import { divideHalfUpMinor } from "./budget-summary.js";

/**
 * Statistical budget projection (projected-budget T2 — S2..S7/S9,
 * INV-PRB-06..10): composes the insights recurring-flow detection and
 * the category-elasticity monthly model into a NON-persisted budget
 * proposal. Pure domain function — every figure is integer minor-unit
 * arithmetic, half-up rounding per the module policy (budget-summary).
 *
 * Documented policy decisions (odd/tasks/projected-budget.md L4):
 *
 * - FREQUENCY MAPPING (S3, INV-PRB-07): fixed flows with weekly,
 *   biweekly or monthly cadence repeat every month → `monthly` entries
 *   at the cadence monthly equivalent (×30/stepDays half-up — monthly
 *   is exact because its step IS 30). Quarterly cadence does not repeat
 *   monthly → `annual` entries at the annualized total typical×4 (four
 *   quarterly occurrences per year, 365/91 ≈ 4).
 * - DEDUP RULE (S4): the split-aware category monthly totals ALREADY
 *   include the recurring fixed charges of that category, so projecting
 *   both would double count. For each category bucket (the null
 *   uncategorized bucket included) the variable entry is
 *   `typicalMonthMinor − Σ monthly-normalized fixed suggestions of the
 *   same categoryId` — monthly fixed entries at face value, annual
 *   fixed entries at half-up(annual/12) — floored at zero; a zero
 *   residual drops the category-average entry entirely. Consequence:
 *   a category fully explained by its recurring flows produces no
 *   separate variable line.
 * - INCOME (S5): symmetric treatment — fixed recurring income flows
 *   map exactly like expenses, and variable income is projected per
 *   category from the same elasticity mean. (The income category
 *   months are aggregated head-line based — income is rarely split;
 *   see the use case.)
 * - CONFIDENCE (S6): recurring entries score high at ≥5 occurrences,
 *   medium at 3–4 (fixed detection itself requires ≥3); category
 *   averages map the elasticity confidence full→high, degraded→medium,
 *   insufficient→low. A short window (1–2 completed months) OR data
 *   covering only 1–2 distinct months of a longer window caps every
 *   confidence at low and raises `short_history` — statistically two
 *   months cannot evidence a monthly recurrence.
 * - GUARDRAILS (S7, INV-PRB-08): zero observed months of history →
 *   `insufficientData` with an EMPTY proposal — never invented numbers.
 *   An uncategorized-expense ratio above
 *   {@link PROJECTION_UNCATEGORIZED_WARNING_PERCENT}% raises
 *   `high_uncategorized_ratio` (the uncategorized bucket is still
 *   projected honestly, categoryId null).
 * - INV-PRB-09: saving/debt are NEVER projected — savings movements
 *   are transfers outside the income/expense flow universe and debt
 *   installments are only partially detectable. The proposal declares
 *   this openly in every response via `savings_debt_not_projected`.
 */

/** Uncategorized-expense ratio (percent) above which the proposal warns. */
export const PROJECTION_UNCATEGORIZED_WARNING_PERCENT = 30;

export type BudgetProjectionConfidence = "low" | "medium" | "high";
export type BudgetProjectionSource = "recurring" | "category_average";

/** One classified fixed recurring flow, input to the composition. */
export interface ProjectionFixedFlow {
  readonly kind: "income" | "expense";
  readonly cadence: "weekly" | "biweekly" | "monthly" | "quarterly";
  readonly label: string;
  /** Median charge in integer minor units. */
  readonly typicalAmountMinor: bigint;
  readonly occurrences: number;
  /** Modal category of the group's charges; null when uncategorized. */
  readonly categoryId: string | null;
}

/** One category×month total, input to the composition. */
export interface ProjectionCategoryMonth {
  readonly categoryId: string | null;
  readonly categoryLabel: string | null;
  /** Calendar month as YYYY-MM. */
  readonly month: string;
  readonly totalMinor: bigint;
}

export interface ComposeBudgetProjectionInput {
  readonly currency: string;
  /** Completed months in the lookback window (the running month never counts). */
  readonly windowMonths: number;
  readonly fixedFlows: readonly ProjectionFixedFlow[];
  readonly expenseCategoryMonths: readonly ProjectionCategoryMonth[];
  readonly incomeCategoryMonths: readonly ProjectionCategoryMonth[];
  /** Integer percent (0–100) of expense lines without a category. */
  readonly uncategorizedRatioPercent: number;
  /** Distinct calendar months carrying any confirmed flow in the window. */
  readonly observedMonths: number;
}

export interface BudgetProjectionEntry {
  readonly type: "income" | "expense";
  readonly categoryId: string | null;
  readonly concept: string;
  readonly frequency: "monthly" | "annual";
  readonly amountMinor: bigint;
  readonly source: BudgetProjectionSource;
  readonly confidence: BudgetProjectionConfidence;
  readonly sampleSize: number;
}

export interface BudgetProjection {
  readonly currency: string;
  readonly windowMonths: number;
  readonly insufficientData: boolean;
  readonly uncategorizedRatioPercent: number;
  readonly warnings: string[];
  readonly entries: readonly BudgetProjectionEntry[];
}

/** Fixed-flow confidence: occurrences are the sample (S6). */
function recurringConfidence(occurrences: number): BudgetProjectionConfidence {
  return occurrences >= 5 ? "high" : "medium";
}

/**
 * Monthly normalization of a recurring suggestion for the dedup
 * subtraction: monthly entries at face value, annual entries at
 * half-up(annual/12) — the inverse of the budget-summary normalization.
 */
function monthlyProvisionMinor(entry: BudgetProjectionEntry): bigint {
  if (entry.frequency === "monthly") {
    return entry.amountMinor;
  }
  return divideHalfUpMinor(entry.amountMinor, 12n);
}

const UNCATEGORIZED_CONCEPT = "uncategorized";

function variableEntries(
  kind: "income" | "expense",
  categoryMonths: readonly ProjectionCategoryMonth[],
  fixedEntries: readonly BudgetProjectionEntry[],
  windowMonths: number,
): BudgetProjectionEntry[] {
  const byCategory = new Map<
    string | null,
    { label: string | null; months: { month: string; totalMinor: bigint }[] }
  >();
  for (const row of categoryMonths) {
    const key = row.categoryId;
    let bucket = byCategory.get(key);
    if (!bucket) {
      bucket = { label: row.categoryLabel, months: [] };
      byCategory.set(key, bucket);
    }
    if (row.categoryLabel) {
      bucket.label = row.categoryLabel;
    }
    bucket.months.push({ month: row.month, totalMinor: row.totalMinor });
  }

  const entries: BudgetProjectionEntry[] = [];
  for (const [categoryId, bucket] of byCategory) {
    const assessment = assessCategoryElasticity(bucket.months, windowMonths);
    if (assessment.monthsObserved === 0 || assessment.typicalMonthMinor <= 0n) {
      continue;
    }
    // Dedup: the fixed suggestions of this kind+category already sit
    // inside the typical month — subtract their monthly provision.
    let deducted = 0n;
    for (const fixed of fixedEntries) {
      if (fixed.type === kind && fixed.categoryId === categoryId) {
        deducted += monthlyProvisionMinor(fixed);
      }
    }
    const residual = assessment.typicalMonthMinor - deducted;
    if (residual <= 0n) {
      continue;
    }
    entries.push({
      type: kind,
      categoryId,
      concept: bucket.label ?? UNCATEGORIZED_CONCEPT,
      frequency: "monthly",
      amountMinor: residual,
      source: "category_average",
      confidence:
        assessment.confidence === "full"
          ? "high"
          : assessment.confidence === "degraded"
            ? "medium"
            : "low",
      sampleSize: assessment.monthsObserved,
    });
  }
  return entries;
}

function fixedEntriesOf(
  flows: readonly ProjectionFixedFlow[],
): BudgetProjectionEntry[] {
  const entries: BudgetProjectionEntry[] = [];
  for (const flow of flows) {
    if (flow.cadence === "quarterly") {
      // Non-monthly recurrence → annual entry at the annualized total
      // (INV-PRB-07): four quarterly occurrences per year.
      const amountMinor = flow.typicalAmountMinor * 4n;
      if (amountMinor <= 0n) continue;
      entries.push({
        type: flow.kind,
        categoryId: flow.categoryId,
        concept: flow.label,
        frequency: "annual",
        amountMinor,
        source: "recurring",
        confidence: recurringConfidence(flow.occurrences),
        sampleSize: flow.occurrences,
      });
      continue;
    }
    const amountMinor = cadenceMonthlyEquivalentMinor(
      flow.typicalAmountMinor,
      CADENCE_STEP_DAYS[flow.cadence],
    );
    if (amountMinor <= 0n) continue;
    entries.push({
      type: flow.kind,
      categoryId: flow.categoryId,
      concept: flow.label,
      frequency: "monthly",
      amountMinor,
      source: "recurring",
      confidence: recurringConfidence(flow.occurrences),
      sampleSize: flow.occurrences,
    });
  }
  return entries;
}

/**
 * Composes the statistical budget proposal for one currency. Pure:
 * same inputs → same proposal, no clock, no I/O.
 */
export function composeBudgetProjection(
  input: ComposeBudgetProjectionInput,
): BudgetProjection {
  const warnings: string[] = [];
  // INV-PRB-09: declared openly on every proposal, even an empty one.
  warnings.push("savings_debt_not_projected");

  if (input.uncategorizedRatioPercent > PROJECTION_UNCATEGORIZED_WARNING_PERCENT) {
    warnings.push("high_uncategorized_ratio");
  }

  const shortHistory = input.windowMonths <= 2 ||
    (input.observedMonths >= 1 && input.observedMonths <= 2);
  if (shortHistory) {
    warnings.push("short_history");
  }

  // INV-PRB-08: zero history → datos insuficientes, never invented numbers.
  if (input.observedMonths === 0) {
    return {
      currency: input.currency,
      windowMonths: input.windowMonths,
      insufficientData: true,
      uncategorizedRatioPercent: input.uncategorizedRatioPercent,
      warnings,
      entries: [],
    };
  }

  const recurring = fixedEntriesOf(input.fixedFlows);
  const entries: BudgetProjectionEntry[] = [
    ...recurring,
    ...variableEntries("expense", input.expenseCategoryMonths, recurring, input.windowMonths),
    ...variableEntries("income", input.incomeCategoryMonths, recurring, input.windowMonths),
  ];

  const capped = shortHistory
    ? entries.map((entry) => ({ ...entry, confidence: "low" as const }))
    : entries;

  // Deterministic order: expenses before income, then amount
  // descending, then concept ascending.
  capped.sort((a, b) => {
    if (a.type !== b.type) {
      return a.type.localeCompare(b.type);
    }
    if (a.amountMinor !== b.amountMinor) {
      return a.amountMinor > b.amountMinor ? -1 : 1;
    }
    return a.concept.localeCompare(b.concept);
  });

  return {
    currency: input.currency,
    windowMonths: input.windowMonths,
    insufficientData: false,
    uncategorizedRatioPercent: input.uncategorizedRatioPercent,
    warnings,
    entries: capped,
  };
}
