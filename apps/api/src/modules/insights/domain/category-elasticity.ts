/**
 * Category elasticity model (analytics-insights T7, S7): classify each
 * expense category as `rigid`, `semi_flexible` or `flexible` from its
 * monthly totals over the completed-months lookback window (see
 * `resolveCompletedMonthsWindow` in lookback-window.ts — the running
 * month never enters the series). The answer feeds scenario realism:
 * which categories can actually be cut, and by how much.
 *
 * Deterministic policy — every boundary is spec'd:
 *
 * - The monthly series has exactly `monthsInWindow` slots; months with
 *   no observed spend count as ZERO. Intermittency is itself evidence
 *   of cuttability: a category absent for most of the window shows a
 *   huge variance and lands `flexible`.
 * - Flexibility = the population coefficient of variation of the
 *   padded series (CV = sigma/mean), as a percent rounded half-up to
 *   hundredths — all bigint arithmetic, the reported
 *   `flexibilityHundredths` is the value `100 * CV` scaled by 100
 *   (3500n renders "35.00").
 * - Classification bands on that CV: `< 10.00` rigid,
 *   `[10.00, 40.00)` semi_flexible, `>= 40.00` flexible — the lower
 *   bound of each band is inclusive, the upper exclusive.
 * - `confidence` reports evidence coverage honestly: `insufficient`
 *   at zero observed months, `full` when the observed months cover at
 *   least half the window, `degraded` otherwise.
 * - `typicalMonth` is the arithmetic MEAN over the padded window (a
 *   median would report 0 for any below-half-coverage category and
 *   hide the real monthly burden). `suggestedCutCeiling` = typical −
 *   min observed month, floored at 0 — the maximum plausible monthly
 *   reduction: what the category would cost if every month matched
 *   its best observed month.
 * - Zero history returns the honest `rigid` + `insufficient` state
 *   with every figure at 0 — an empty series can never promise a cut.
 *   A zero-sum series (all observed totals 0) collapses to CV 0 the
 *   same way.
 * - Category `nature` is deliberately NOT an input: the classification
 *   is a statistical signal over history; the declared nature is
 *   reported alongside for context but never overrides the data.
 */

export type CategoryElasticity = "rigid" | "semi_flexible" | "flexible";

export type ElasticityConfidence = "insufficient" | "degraded" | "full";

/** One observed month of an expense category (distinct YYYY-MM). */
export interface CategoryMonthSample {
  /** Calendar month as YYYY-MM. */
  readonly month: string;
  /** Total confirmed expense attributed to the category that month. */
  readonly totalMinor: bigint;
}

export interface CategoryElasticityAssessment {
  readonly elasticity: CategoryElasticity;
  readonly confidence: ElasticityConfidence;
  /** 100·CV scaled by 100 — 3500n renders the percent "35.00". */
  readonly flexibilityHundredths: bigint;
  /** Mean over the padded window (half-up rounding). */
  readonly typicalMonthMinor: bigint;
  readonly minMonthMinor: bigint;
  readonly maxMonthMinor: bigint;
  /** typicalMonth − minMonth, floored at 0. */
  readonly suggestedCutCeilingMinor: bigint;
  /** Distinct months carrying an observed total. */
  readonly monthsObserved: number;
}

/** CV below 10.00% → the monthly spend barely moves: rigid. */
export const ELASTICITY_RIGID_MAX_CV_HUNDREDTHS = 1_000n;
/** CV at or above 40.00% → the monthly spend swings: flexible. */
export const ELASTICITY_FLEXIBLE_MIN_CV_HUNDREDTHS = 4_000n;

/** Integer square root (floor) — Newton iterations on bigint. */
function isqrt(value: bigint): bigint {
  if (value < 2n) {
    return value;
  }
  let x = value;
  let y = (x + 1n) / 2n;
  while (y < x) {
    x = y;
    y = (x + value / x) / 2n;
  }
  return x;
}

/**
 * Assesses one category from its observed monthly totals.
 * `monthsInWindow` is the padded series length (the completed-months
 * window); `months` carries one sample per observed month — missing
 * slots pad as zero. Samples beyond `monthsInWindow` still count (the
 * series length grows), so the function never throws on odd inputs.
 */
export function assessCategoryElasticity(
  months: readonly CategoryMonthSample[],
  monthsInWindow: number,
): CategoryElasticityAssessment {
  const monthsObserved = months.length;
  if (monthsObserved === 0) {
    return {
      elasticity: "rigid",
      confidence: "insufficient",
      flexibilityHundredths: 0n,
      typicalMonthMinor: 0n,
      minMonthMinor: 0n,
      maxMonthMinor: 0n,
      suggestedCutCeilingMinor: 0n,
      monthsObserved: 0,
    };
  }

  const missing = Math.max(0, monthsInWindow - monthsObserved);
  const n = BigInt(monthsObserved + missing);

  let sum = 0n;
  let sumSquares = 0n;
  let min = months[0]?.totalMinor ?? 0n;
  let max = min;
  for (const sample of months) {
    sum += sample.totalMinor;
    sumSquares += sample.totalMinor * sample.totalMinor;
    if (sample.totalMinor < min) min = sample.totalMinor;
    if (sample.totalMinor > max) max = sample.totalMinor;
  }
  // Padded months contribute 0 to sum/sumSquares but do lower the min.
  if (missing > 0 && min > 0n) {
    min = 0n;
  }

  // CV = sigma/mean = sqrt(n·Σx² − S²) / S over the padded series.
  // Reported as `100·CV` in hundredths, half-up rounded.
  let flexibilityHundredths = 0n;
  if (sum > 0n) {
    const discriminant = n * sumSquares - sum * sum;
    flexibilityHundredths =
      (isqrt(discriminant) * 20_000n + sum) / (2n * sum);
  }

  const elasticity: CategoryElasticity =
    flexibilityHundredths >= ELASTICITY_FLEXIBLE_MIN_CV_HUNDREDTHS
      ? "flexible"
      : flexibilityHundredths >= ELASTICITY_RIGID_MAX_CV_HUNDREDTHS
        ? "semi_flexible"
        : "rigid";

  const confidence: ElasticityConfidence =
    monthsObserved * 2 >= monthsInWindow ? "full" : "degraded";

  // Mean over the padded series, half-up.
  const typicalMonthMinor = (2n * sum + n) / (2n * n);
  const suggestedCutCeilingMinor =
    typicalMonthMinor > min ? typicalMonthMinor - min : 0n;

  return {
    elasticity,
    confidence,
    flexibilityHundredths,
    typicalMonthMinor,
    minMonthMinor: min,
    maxMonthMinor: max,
    suggestedCutCeilingMinor,
    monthsObserved,
  };
}
