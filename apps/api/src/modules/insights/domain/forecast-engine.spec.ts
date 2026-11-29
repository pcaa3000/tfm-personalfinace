import { describe, expect, it } from "vitest";

import { runMonteCarloForecast } from "./forecast-engine.js";

/**
 * Monte Carlo engine specs (financial-diagnosis T20, S28): per-day
 * cumulative income/expense percentile bands computed across the same
 * simulated trajectories that produce the balance bands — never
 * independent numbers. The golden balance-band spec pins the exact
 * pre-T20 balance output so the additive accumulation provably leaves
 * the existing contract untouched (PRESERVE).
 */

const START_DATE = "2026-09-15";
const START_BALANCE = 100_000n;

function baseInput(
  overrides: Partial<Parameters<typeof runMonteCarloForecast>[0]> = {},
): Parameters<typeof runMonteCarloForecast>[0] {
  return {
    horizonDays: 30,
    startDate: START_DATE,
    startBalanceMinor: START_BALANCE,
    seed: 12345,
    trajectories: 100,
    fixedFlows: [],
    variableGroups: [],
    ...overrides,
  };
}

describe("runMonteCarloForecast income/expense cumulative bands (T20, S28)", () => {
  it("accumulates a fixed income exactly at its cadence dates in the income band only", () => {
    // Salary 3000.00 every 30d from 2026-09-01: the only hit inside the
    // 30-day horizon is 2026-10-01 (day 16, index 15); the next one
    // (2026-10-31) lands past the horizon end.
    const result = runMonteCarloForecast(
      baseInput({
        fixedFlows: [
          {
            key: "salary",
            kind: "income",
            cadenceDays: 30,
            amountMinor: 300_000n,
            lastOccurrenceDate: "2026-09-01",
          },
        ],
      }),
    );

    const day15 = result.days[14];
    const day16 = result.days[15];
    const day30 = result.days[29];
    expect(day15?.date).toBe("2026-09-30");
    expect(day15?.income).toEqual({ p20Minor: 0n, p50Minor: 0n, p90Minor: 0n });
    expect(day16?.date).toBe("2026-10-01");
    expect(day16?.income).toEqual({
      p20Minor: 300_000n,
      p50Minor: 300_000n,
      p90Minor: 300_000n,
    });
    // Cumulative: the band never falls back after the occurrence.
    expect(day30?.income).toEqual({
      p20Minor: 300_000n,
      p50Minor: 300_000n,
      p90Minor: 300_000n,
    });
    // An income flow never leaks into the expense band.
    for (const day of result.days) {
      expect(day.expense).toEqual({ p20Minor: 0n, p50Minor: 0n, p90Minor: 0n });
    }
  });

  it("accumulates a fixed expense exactly at its cadence dates in the expense band only", () => {
    // Rent 800.00 every 30d from 2026-09-10: hit at 2026-10-10 (day 25,
    // index 24) inside the horizon.
    const result = runMonteCarloForecast(
      baseInput({
        fixedFlows: [
          {
            key: "rent",
            kind: "expense",
            cadenceDays: 30,
            amountMinor: 80_000n,
            lastOccurrenceDate: "2026-09-10",
          },
        ],
      }),
    );

    expect(result.days[23]?.expense).toEqual({
      p20Minor: 0n,
      p50Minor: 0n,
      p90Minor: 0n,
    });
    expect(result.days[24]?.date).toBe("2026-10-10");
    expect(result.days[24]?.expense).toEqual({
      p20Minor: 80_000n,
      p50Minor: 80_000n,
      p90Minor: 80_000n,
    });
    expect(result.days[29]?.expense).toEqual({
      p20Minor: 80_000n,
      p50Minor: 80_000n,
      p90Minor: 80_000n,
    });
    for (const day of result.days) {
      expect(day.income).toEqual({ p20Minor: 0n, p50Minor: 0n, p90Minor: 0n });
    }
  });

  it("accumulates a probability-1 variable income linearly — every trajectory identical", () => {
    // occurrences == windowDays → Bernoulli probability 1; a single
    // empirical sample of 100.00. Every trajectory gains exactly 100.00
    // of income per day, so every band at day index i is (i+1) x 100.00
    // — any leak or reset defect in the per-trajectory accumulation
    // breaks this exact equality.
    const result = runMonteCarloForecast(
      baseInput({
        horizonDays: 10,
        variableGroups: [
          {
            key: "tips",
            kind: "income",
            occurrences: 5,
            windowDays: 5,
            samplesMinor: [10_000n],
          },
        ],
      }),
    );

    result.days.forEach((day, index) => {
      const expected = BigInt(index + 1) * 10_000n;
      expect(day.income).toEqual({
        p20Minor: expected,
        p50Minor: expected,
        p90Minor: expected,
      });
      expect(day.expense).toEqual({ p20Minor: 0n, p50Minor: 0n, p90Minor: 0n });
      // Balance cross-check: same accumulation drives the balance band.
      expect(day.p50Minor).toBe(START_BALANCE + expected);
    });
  });

  it("keeps the bands honest with no data at all — zeros, never negative, full length", () => {
    const result = runMonteCarloForecast(baseInput());

    expect(result.days).toHaveLength(30);
    for (const day of result.days) {
      expect(day.income).toEqual({ p20Minor: 0n, p50Minor: 0n, p90Minor: 0n });
      expect(day.expense).toEqual({ p20Minor: 0n, p50Minor: 0n, p90Minor: 0n });
    }
  });

  it("keeps percentile ordering, non-negativity and cumulative monotonicity across mixed variable groups", () => {
    const result = runMonteCarloForecast(
      baseInput({
        variableGroups: [
          {
            key: "groceries",
            kind: "expense",
            occurrences: 12,
            windowDays: 60,
            samplesMinor: [3_000n, 4_500n, 6_000n],
          },
          {
            key: "freelance",
            kind: "income",
            occurrences: 4,
            windowDays: 60,
            samplesMinor: [50_000n, 70_000n],
          },
        ],
      }),
    );

    for (const [index, day] of result.days.entries()) {
      for (const band of [day.income, day.expense] as const) {
        expect(band.p20Minor).toBeLessThanOrEqual(band.p50Minor);
        expect(band.p50Minor).toBeLessThanOrEqual(band.p90Minor);
        expect(band.p20Minor).toBeGreaterThanOrEqual(0n);
        if (index > 0) {
          // Cumulative semantics: marginal percentiles of monotone
          // per-trajectory accumulation never decrease across days.
          const previous = result.days[index - 1];
          const previousBand = band === day.income ? previous?.income : previous?.expense;
          expect(band.p20Minor).toBeGreaterThanOrEqual(previousBand?.p20Minor ?? 0n);
          expect(band.p50Minor).toBeGreaterThanOrEqual(previousBand?.p50Minor ?? 0n);
          expect(band.p90Minor).toBeGreaterThanOrEqual(previousBand?.p90Minor ?? 0n);
        }
      }
    }
    // The scenario must actually exhibit spread, otherwise the ordering
    // assertions prove nothing.
    const last = result.days[29];
    expect(last?.expense.p90Minor).toBeGreaterThan(last?.expense.p20Minor ?? 0n);
  });

  it("reports the same array length and dates as the balance bands", () => {
    for (const horizonDays of [30, 60, 90]) {
      const result = runMonteCarloForecast(baseInput({ horizonDays }));
      expect(result.days).toHaveLength(horizonDays);
      result.days.forEach((day, index) => {
        expect(day.date).toBe(
          new Date(Date.parse(`${START_DATE}T00:00:00Z`) + (index + 1) * 86_400_000)
            .toISOString()
            .slice(0, 10),
        );
        expect(day.income).toBeDefined();
        expect(day.expense).toBeDefined();
      });
    }
  });
});

describe("runMonteCarloForecast balance bands PRESERVE (T20 additive contract)", () => {
  it("keeps the exact pre-T20 balance bands for a seeded mixed scenario", () => {
    // Golden values captured from the pre-T20 engine with this exact
    // input — the income/expense accumulation must not perturb the draw
    // stream, the fixed-net layer or the balance percentiles.
    const result = runMonteCarloForecast(
      baseInput({
        fixedFlows: [
          {
            key: "salary",
            kind: "income",
            cadenceDays: 30,
            amountMinor: 300_000n,
            lastOccurrenceDate: "2026-09-01",
          },
          {
            key: "rent",
            kind: "expense",
            cadenceDays: 30,
            amountMinor: 80_000n,
            lastOccurrenceDate: "2026-09-10",
          },
        ],
        variableGroups: [
          {
            key: "groceries",
            kind: "expense",
            occurrences: 12,
            windowDays: 60,
            samplesMinor: [3_000n, 4_500n, 6_000n],
          },
          {
            key: "freelance",
            kind: "income",
            occurrences: 4,
            windowDays: 60,
            samplesMinor: [50_000n, 70_000n],
          },
        ],
      }),
    );

    const golden: Record<number, [string, string, string, string]> = {
      0: ["2026-09-16", "100000", "100000", "150000"],
      9: ["2026-09-25", "89500", "100000", "206500"],
      15: ["2026-10-01", "388000", "435500", "520500"],
      29: ["2026-10-15", "343000", "408500", "530000"],
    };
    for (const [index, [date, p20, p50, p90]] of Object.entries(golden)) {
      const day = result.days[Number(index)];
      expect(day?.date).toBe(date);
      expect(day?.p20Minor.toString()).toBe(p20);
      expect(day?.p50Minor.toString()).toBe(p50);
      expect(day?.p90Minor.toString()).toBe(p90);
    }
    expect(result.negativeTrajectories).toBe(0);
  });
});
