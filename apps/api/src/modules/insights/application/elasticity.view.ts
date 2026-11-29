import { Money } from "../../shared-kernel/index.js";
import {
  assessCategoryElasticity,
  type CategoryElasticity,
  type ElasticityConfidence,
} from "../domain/category-elasticity.js";
import type { CompletedMonthsWindow } from "../domain/lookback-window.js";
import type { CategoryMonthTotalRow } from "./ports/category-monthly-totals.port.js";

/**
 * The uncategorized bucket (same folding as the expenses-by-category
 * report): rows with NULL `categoryId`, rows whose category no longer
 * resolves (LEFT JOIN miss — every joined column is NULL) and rows on
 * the system "Sin categorizar" category collapse into one group.
 */
const UNCATEGORIZED = {
  key: "uncategorized",
  label: "Sin categorizar",
  nature: "uncategorized",
} as const;

export interface ElasticityMonthView {
  /** Calendar month as YYYY-MM. */
  readonly month: string;
  /** Decimal string, never a float (INV-DIN-03). */
  readonly total: string;
}

export interface CategoryElasticityView {
  readonly categoryId: string | null;
  readonly key: string;
  readonly label: string;
  readonly nature: string;
  readonly elasticity: CategoryElasticity;
  readonly confidence: ElasticityConfidence;
  /** CV of the padded monthly series, percent with 2 decimals. */
  readonly flexibility: string;
  /** Max plausible monthly reduction — typical − observed min. */
  readonly suggestedCutCeiling: string;
  /** Mean monthly spend over the padded window. */
  readonly typicalMonth: string;
  readonly minMonth: string;
  readonly maxMonth: string;
  readonly monthsObserved: number;
  readonly monthsInWindow: number;
  /** The observed months with their totals (input traceability). */
  readonly months: readonly ElasticityMonthView[];
}

export interface ElasticityView {
  readonly currency: string;
  readonly window: { readonly from: string; readonly to: string };
  readonly lookbackMonths: number;
  /** Every assessed category, deterministically sorted. */
  readonly categories: readonly CategoryElasticityView[];
}

interface Bucket {
  categoryId: string | null;
  key: string;
  label: string;
  nature: string;
  /** month (YYYY-MM) → total. */
  months: Map<string, bigint>;
}

const ELASTICITY_ORDER: Readonly<Record<CategoryElasticity, number>> = {
  flexible: 0,
  semi_flexible: 1,
  rigid: 2,
};

function toDecimal(minorUnits: bigint, currency: string): string {
  const money = Money.fromMinorUnits(minorUnits, currency);
  if (!money.ok) {
    throw money.error;
  }
  return money.value.toDecimalString();
}

/** `flexibilityHundredths` (3500n) → "35.00". */
function formatHundredths(hundredths: bigint): string {
  const units = hundredths / 100n;
  const fraction = (hundredths % 100n).toString().padStart(2, "0");
  return `${units}.${fraction}`;
}

/**
 * Builds the elasticity view (T7, S7): rows grouped per category
 * (uncategorized sources folded like the expenses-by-category report),
 * each assessed by the domain classifier over the padded
 * `monthsInWindow` series. Deterministic order — most actionable
 * first: elasticity rank (flexible, semi_flexible, rigid), then
 * suggested cut ceiling descending, then label and key ascending.
 */
export function toElasticityView(
  currency: string,
  window: CompletedMonthsWindow,
  lookbackMonths: number,
  rows: readonly CategoryMonthTotalRow[],
): ElasticityView {
  const buckets = new Map<string, Bucket>();
  for (const row of rows) {
    const uncategorized =
      row.categoryId === null ||
      row.nature === null ||
      row.nature === UNCATEGORIZED.nature;
    const bucketKey = uncategorized ? UNCATEGORIZED.key : row.categoryId;
    let bucket = buckets.get(bucketKey);
    if (!bucket) {
      bucket = {
        categoryId: uncategorized ? null : row.categoryId,
        key: uncategorized
          ? UNCATEGORIZED.key
          : (row.categoryKey ?? row.categoryId ?? bucketKey),
        label: uncategorized
          ? UNCATEGORIZED.label
          : (row.categoryLabel ??
            row.categoryKey ??
            row.categoryId ??
            bucketKey),
        nature: uncategorized ? UNCATEGORIZED.nature : (row.nature ?? ""),
        months: new Map(),
      };
      buckets.set(bucketKey, bucket);
    }
    bucket.months.set(
      row.month,
      (bucket.months.get(row.month) ?? 0n) + row.totalMinor,
    );
  }

  const categories = [...buckets.values()].map((bucket) => {
    const monthKeys = [...bucket.months.keys()].sort();
    const samples = monthKeys.map((month) => ({
      month,
      totalMinor: bucket.months.get(month) ?? 0n,
    }));
    const assessment = assessCategoryElasticity(
      samples,
      window.monthCount,
    );
    return {
      bucket,
      assessment,
      view: {
        categoryId: bucket.categoryId,
        key: bucket.key,
        label: bucket.label,
        nature: bucket.nature,
        elasticity: assessment.elasticity,
        confidence: assessment.confidence,
        flexibility: formatHundredths(assessment.flexibilityHundredths),
        suggestedCutCeiling: toDecimal(
          assessment.suggestedCutCeilingMinor,
          currency,
        ),
        typicalMonth: toDecimal(assessment.typicalMonthMinor, currency),
        minMonth: toDecimal(assessment.minMonthMinor, currency),
        maxMonth: toDecimal(assessment.maxMonthMinor, currency),
        monthsObserved: assessment.monthsObserved,
        monthsInWindow: window.monthCount,
        months: samples.map<ElasticityMonthView>((sample) => ({
          month: sample.month,
          total: toDecimal(sample.totalMinor, currency),
        })),
      } satisfies CategoryElasticityView,
    };
  });

  categories.sort((a, b) => {
    if (
      ELASTICITY_ORDER[a.assessment.elasticity] !==
      ELASTICITY_ORDER[b.assessment.elasticity]
    ) {
      return (
        ELASTICITY_ORDER[a.assessment.elasticity] -
        ELASTICITY_ORDER[b.assessment.elasticity]
      );
    }
    if (
      a.assessment.suggestedCutCeilingMinor !==
      b.assessment.suggestedCutCeilingMinor
    ) {
      return a.assessment.suggestedCutCeilingMinor >
        b.assessment.suggestedCutCeilingMinor
        ? -1
        : 1;
    }
    if (a.bucket.label !== b.bucket.label) {
      return a.bucket.label.localeCompare(b.bucket.label);
    }
    return a.bucket.key.localeCompare(b.bucket.key);
  });

  return {
    currency,
    window: { from: window.from, to: window.to },
    lookbackMonths,
    categories: categories.map((entry) => entry.view),
  };
}
