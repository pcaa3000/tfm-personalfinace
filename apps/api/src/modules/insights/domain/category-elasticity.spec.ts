import { describe, expect, it } from "vitest";

import {
  assessCategoryElasticity,
  type CategoryMonthSample,
} from "./category-elasticity.js";

function samples(
  totals: ReadonlyArray<readonly [month: string, totalMinor: bigint]>,
): CategoryMonthSample[] {
  return totals.map(([month, totalMinor]) => ({ month, totalMinor }));
}

/**
 * Fills `count` consecutive months ending at `endMonth` (inclusive)
 * with the same total — the "every month the same" fixture.
 */
function flatSeries(
  endMonth: string,
  count: number,
  totalMinor: bigint,
): CategoryMonthSample[] {
  const [year, month] = endMonth.split("-").map(Number);
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(
      Date.UTC(year ?? 0, (month ?? 1) - 1 - (count - 1 - index), 1),
    );
    return { month: date.toISOString().slice(0, 7), totalMinor };
  });
}

describe("assessCategoryElasticity (analytics-insights T7, S7)", () => {
  it("returns the honest insufficient state for zero history: rigid, zeroed figures", () => {
    const result = assessCategoryElasticity([], 12);

    expect(result).toEqual({
      elasticity: "rigid",
      confidence: "insufficient",
      flexibilityHundredths: 0n,
      typicalMonthMinor: 0n,
      minMonthMinor: 0n,
      maxMonthMinor: 0n,
      suggestedCutCeilingMinor: 0n,
      monthsObserved: 0,
    });
  });

  it("classifies a flat 12-month series as rigid with full confidence and no cut ceiling", () => {
    const result = assessCategoryElasticity(
      flatSeries("2026-08", 12, 20_000n),
      12,
    );

    expect(result).toEqual({
      elasticity: "rigid",
      confidence: "full",
      flexibilityHundredths: 0n,
      typicalMonthMinor: 20_000n,
      minMonthMinor: 20_000n,
      maxMonthMinor: 20_000n,
      suggestedCutCeilingMinor: 0n,
      monthsObserved: 12,
    });
  });

  it("treats a single observed month out of 12 as intermittent: flexible with degraded confidence", () => {
    const result = assessCategoryElasticity(
      samples([["2026-08", 24_000n]]),
      12,
    );

    // Padded series: eleven 0-months + 24000 → CV = sqrt(11) = 331.66%.
    expect(result.elasticity).toBe("flexible");
    expect(result.confidence).toBe("degraded");
    expect(result.flexibilityHundredths).toBe(33_166n);
    expect(result.monthsObserved).toBe(1);
    // Mean over the padded window: 24000/12 = 2000 — the cut ceiling
    // equals the average monthly burden (min observed month is 0).
    expect(result.typicalMonthMinor).toBe(2_000n);
    expect(result.minMonthMinor).toBe(0n);
    expect(result.maxMonthMinor).toBe(24_000n);
    expect(result.suggestedCutCeilingMinor).toBe(2_000n);
  });

  it("classifies an intermittent category covering half the window as flexible with full confidence", () => {
    // 6 flat months out of a 12-month window: CV = 100.00% exactly.
    const result = assessCategoryElasticity(
      flatSeries("2026-08", 6, 20_000n),
      12,
    );

    expect(result.elasticity).toBe("flexible");
    expect(result.confidence).toBe("full");
    expect(result.flexibilityHundredths).toBe(10_000n);
    expect(result.typicalMonthMinor).toBe(10_000n);
    expect(result.minMonthMinor).toBe(0n);
    expect(result.suggestedCutCeilingMinor).toBe(10_000n);
  });

  it("marks a category observed in fewer than half the window months as degraded", () => {
    const result = assessCategoryElasticity(
      flatSeries("2026-08", 5, 20_000n),
      12,
    );

    // 5/12 < 1/2 coverage → degraded evidence, whatever the CV says.
    expect(result.confidence).toBe("degraded");
    expect(result.monthsObserved).toBe(5);
  });

  it("classifies a mildly varying full-coverage series as semi_flexible", () => {
    // 10 months at 100.00, one at 200.00, one at 50.00 → CV = 30.72%.
    const result = assessCategoryElasticity(
      samples([
        ...flatSeries("2026-05", 10, 10_000n).map(
          (sample) => [sample.month, sample.totalMinor] as const,
        ),
        ["2026-07", 20_000n],
        ["2026-08", 5_000n],
      ]),
      12,
    );

    expect(result.elasticity).toBe("semi_flexible");
    expect(result.confidence).toBe("full");
    expect(result.flexibilityHundredths).toBe(3_072n);
    expect(result.typicalMonthMinor).toBe(10_417n);
    expect(result.minMonthMinor).toBe(5_000n);
    expect(result.maxMonthMinor).toBe(20_000n);
    expect(result.suggestedCutCeilingMinor).toBe(5_417n);
  });

  it("keeps the rigid band exclusive at exactly 10.00% CV (boundary → semi_flexible)", () => {
    // Two-month window [110, 90]: CV = (a−b)/(a+b) = 20/200 = 10.00%.
    const atBoundary = assessCategoryElasticity(
      samples([
        ["2026-07", 11_000n],
        ["2026-08", 9_000n],
      ]),
      2,
    );
    expect(atBoundary.flexibilityHundredths).toBe(1_000n);
    expect(atBoundary.elasticity).toBe("semi_flexible");

    // Just below: [109, 91] → CV = 18/200 = 9.00% → still rigid.
    const belowBoundary = assessCategoryElasticity(
      samples([
        ["2026-07", 10_900n],
        ["2026-08", 9_100n],
      ]),
      2,
    );
    expect(belowBoundary.flexibilityHundredths).toBe(900n);
    expect(belowBoundary.elasticity).toBe("rigid");
  });

  it("keeps the semi band exclusive at exactly 40.00% CV (boundary → flexible)", () => {
    // [140, 60] over a 2-month window: CV = 80/200 = 40.00%.
    const atBoundary = assessCategoryElasticity(
      samples([
        ["2026-07", 14_000n],
        ["2026-08", 6_000n],
      ]),
      2,
    );
    expect(atBoundary.flexibilityHundredths).toBe(4_000n);
    expect(atBoundary.elasticity).toBe("flexible");
    expect(atBoundary.suggestedCutCeilingMinor).toBe(4_000n);

    // Just below: [139, 61] → CV = 78/200 = 39.00% → semi_flexible.
    const belowBoundary = assessCategoryElasticity(
      samples([
        ["2026-07", 13_900n],
        ["2026-08", 6_100n],
      ]),
      2,
    );
    expect(belowBoundary.flexibilityHundredths).toBe(3_900n);
    expect(belowBoundary.elasticity).toBe("semi_flexible");
  });

  it("reports a one-month window honestly: rigid, no reducible headroom", () => {
    // A single-month window covers everything observed but cannot
    // prove variability — the conservative rigid lands with a 0 cut.
    const result = assessCategoryElasticity(
      samples([["2026-08", 30_000n]]),
      1,
    );

    expect(result.elasticity).toBe("rigid");
    expect(result.confidence).toBe("full");
    expect(result.monthsObserved).toBe(1);
    expect(result.suggestedCutCeilingMinor).toBe(0n);
  });

  it("treats observed zero-total months like any other sample (S=0 → rigid, CV 0)", () => {
    const result = assessCategoryElasticity(
      samples([
        ["2026-06", 0n],
        ["2026-07", 0n],
        ["2026-08", 0n],
      ]),
      12,
    );

    expect(result.elasticity).toBe("rigid");
    expect(result.flexibilityHundredths).toBe(0n);
    expect(result.confidence).toBe("degraded");
    expect(result.suggestedCutCeilingMinor).toBe(0n);
  });
});
