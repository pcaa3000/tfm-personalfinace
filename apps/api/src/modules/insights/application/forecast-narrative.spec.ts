import { describe, expect, it } from "vitest";

import type { AnomalyView } from "./anomalies.view.js";
import type { ForecastView } from "./forecast.view.js";
import {
  allowedNarrativeNumbers,
  DEFAULT_INSIGHT_LOCALE,
  narrativeNumberTokens,
  narrativeNumbersFromInput,
  renderForecastNarrativeTemplate,
  toForecastNarrativeInput,
} from "./forecast-narrative.view.js";

// Verified structured forecast (T2 shape) — the only figures the
// narrative may repeat. Three band days so the final day and the
// lowest-P20 day are different entries.
const FORECAST: ForecastView = {
  currency: "EUR",
  snapshotDate: "2026-09-15",
  horizonDays: 30,
  seed: 12345,
  trajectories: 1000,
  lastTxHash: "hash-a",
  window: { from: "2025-09-15", to: "2026-09-15" },
  lookbackMonths: 12,
  startBalance: "1000.00",
  groups: [],
  fixedProjections: [
    {
      key: "acme corp",
      kind: "income",
      cadenceDays: 30,
      amount: "3000.00",
      dates: ["2026-10-01", "2026-10-31"],
    },
  ],
  variableGroups: [
    {
      key: "caprichos",
      kind: "expense",
      occurrences: 12,
      windowDays: 366,
      dailyProbability: "0.0328",
    },
  ],
  days: [
    { date: "2026-09-16", p20: "900.00", p50: "1000.00", p90: "1020.00", income: { p20: "0.00", p50: "0.00", p90: "0.00" }, expense: { p20: "0.00", p50: "10.00", p90: "30.00" } },
    { date: "2026-10-01", p20: "700.00", p50: "950.00", p90: "1250.00", income: { p20: "3000.00", p50: "3000.00", p90: "3000.00" }, expense: { p20: "0.00", p50: "120.00", p90: "400.00" } },
    { date: "2026-10-15", p20: "850.00", p50: "980.00", p90: "1200.00", income: { p20: "3000.00", p50: "3000.00", p90: "3000.00" }, expense: { p20: "0.00", p50: "250.00", p90: "700.00" } },
  ],
  negativeTrajectories: 320,
  probabilityBelowZero: "0.3200",
  zeroCrossing: null,
};

const ANOMALIES: AnomalyView[] = [
  {
    type: "subscription_price_increase",
    groupKind: "merchant",
    key: "streaming plus",
    label: "Streaming Plus",
    severity: "medium",
    classification: "subscription",
    categoryId: null,
    categoryLabel: null,
    baselineMedian: "12.99",
    baselineOccurrences: 5,
    latestAmount: "16.99",
    latestDate: "2026-09-05",
    latestTransactionId: "tx-sub-9",
    deltaPercent: "30.79",
    transactionIds: ["tx-sub-1", "tx-sub-9"],
  },
  {
    type: "duplicate_charge",
    groupKind: "merchant",
    key: "farmacia sol",
    label: "Farmacia Sol",
    severity: "high",
    amount: "45.00",
    occurrences: 2,
    firstTransactionId: "tx-dup-a",
    firstDate: "2026-09-10",
    secondTransactionId: "tx-dup-b",
    secondDate: "2026-09-12",
    lastTransactionId: "tx-dup-b",
    lastDate: "2026-09-12",
    daysApart: 2,
    categoryId: null,
    categoryLabel: null,
    transactionIds: ["tx-dup-a", "tx-dup-b"],
  },
  {
    type: "spending_spike",
    groupKind: "merchant",
    key: "gadget shop",
    label: "Gadget Shop",
    severity: "low",
    categoryId: null,
    categoryLabel: null,
    amount: "400.00",
    date: "2026-09-11",
    transactionId: "tx-spike-1",
    baselineMedian: "80.00",
    q1: "60.00",
    q3: "100.00",
    iqr: "40.00",
    upperFence: "160.00",
    occurrences: 6,
    transactionIds: ["tx-spike-0", "tx-spike-1"],
  },
];

describe("toForecastNarrativeInput", () => {
  it("projects only precomputed forecast fields plus the anomaly list", () => {
    const input = toForecastNarrativeInput(FORECAST, ANOMALIES, "es");

    expect(input).toEqual({
      locale: "es",
      currency: "EUR",
      snapshotDate: "2026-09-15",
      horizonDays: 30,
      startBalance: "1000.00",
      trajectories: 1000,
      negativeTrajectories: 320,
      probabilityBelowZero: "0.3200",
      finalDayBands: {
        date: "2026-10-15",
        p20: "850.00",
        p50: "980.00",
        p90: "1200.00",
      },
      lowestP20Day: { date: "2026-10-01", p20: "700.00" },
      fixedFlows: [
        {
          key: "acme corp",
          kind: "income",
          cadenceDays: 30,
          amount: "3000.00",
          projectedOccurrences: 2,
          nextDate: "2026-10-01",
        },
      ],
      variableGroups: [
        {
          key: "caprichos",
          kind: "expense",
          occurrences: 12,
          windowDays: 366,
          dailyProbability: "0.0328",
        },
      ],
      anomalies: ANOMALIES,
    });
  });

  it("keeps band fields null when the forecast carries no days", () => {
    const input = toForecastNarrativeInput(
      { ...FORECAST, days: [] },
      [],
      "en",
    );

    expect(input.finalDayBands).toBeNull();
    expect(input.lowestP20Day).toBeNull();
  });
});

describe("renderForecastNarrativeTemplate", () => {
  const input = toForecastNarrativeInput(FORECAST, ANOMALIES, "es");

  it("produces Spanish prose containing the verified figures", () => {
    const text = renderForecastNarrativeTemplate(input);

    expect(text).toContain("1000.00");
    expect(text).toContain("0.3200");
    expect(text).toContain("30");
    expect(text).toMatch(/saldo|probabilidad/i);
  });

  it("produces English prose when locale is en", () => {
    const text = renderForecastNarrativeTemplate(
      toForecastNarrativeInput(FORECAST, ANOMALIES, "en"),
    );

    expect(text).toContain("1000.00");
    expect(text).toMatch(/balance|probabilit/i);
    // Not just a translated copy of the Spanish template.
    expect(text).not.toMatch(/saldo/i);
  });

  it("narrates each anomaly type without recomputing its figures", () => {
    const es = renderForecastNarrativeTemplate(input);

    // Price increase: baseline → latest, verbatim delta percent.
    expect(es).toContain("12.99");
    expect(es).toContain("16.99");
    expect(es).toContain("30.79");
    // Duplicate: amount + the two dates.
    expect(es).toContain("45.00");
    expect(es).toContain("2026-09-10");
    expect(es).toContain("2026-09-12");
    // Spike: amount + baseline/fence.
    expect(es).toContain("400.00");
    expect(es).toContain("160.00");
  });

  it("narrates a multi-occurrence duplicate cluster by count and range — never as a pair", () => {
    const cluster: AnomalyView = {
      type: "duplicate_charge",
      groupKind: "merchant",
      key: "combi 22",
      label: "Combi 22",
      severity: "high",
      amount: "2.50",
      occurrences: 4,
      firstTransactionId: "tx-c-0",
      firstDate: "2026-09-10",
      secondTransactionId: "tx-c-1",
      secondDate: "2026-09-11",
      lastTransactionId: "tx-c-3",
      lastDate: "2026-09-13",
      daysApart: 1,
      categoryId: "cat-transport",
      categoryLabel: "Transporte",
      transactionIds: ["tx-c-0", "tx-c-1", "tx-c-2", "tx-c-3"],
    };

    const es = renderForecastNarrativeTemplate(
      toForecastNarrativeInput(FORECAST, [cluster], "es"),
    );
    const en = renderForecastNarrativeTemplate(
      toForecastNarrativeInput(FORECAST, [cluster], "en"),
    );

    // Count + first/last range, verbatim from the verified input.
    expect(es).toContain("4");
    expect(es).toContain("2026-09-10");
    expect(es).toContain("2026-09-13");
    expect(es).not.toContain("dos cargos idénticos");
    expect(en).not.toContain("two identical charges");
    // The numeric guard still holds for the clustered copy.
    for (const locale of ["es", "en"] as const) {
      const input = toForecastNarrativeInput(FORECAST, [cluster], locale);
      const text = renderForecastNarrativeTemplate(input);
      expect(narrativeNumbersFromInput(text, input)).toBe(true);
    }
  });

  it("keeps the pair phrasing for a two-charge duplicate cluster", () => {
    const pair = ANOMALIES.find((a) => a.type === "duplicate_charge");
    if (!pair) throw new Error("fixture missing");

    const es = renderForecastNarrativeTemplate(
      toForecastNarrativeInput(FORECAST, [pair], "es"),
    );

    expect(es).toContain("dos cargos idénticos");
  });
});

describe("narrative number guard (S5)", () => {
  it("every figure the fallback emits already exists in the structured input — both locales", () => {
    for (const locale of ["es", "en"] as const) {
      const input = toForecastNarrativeInput(FORECAST, ANOMALIES, locale);
      const text = renderForecastNarrativeTemplate(input);
      const emitted = narrativeNumberTokens(text);
      const allowed = allowedNarrativeNumbers(input);

      for (const token of emitted) {
        expect(allowed.has(token)).toBe(true);
      }
      expect(narrativeNumbersFromInput(text, input)).toBe(true);
    }
  });

  it("holds for an empty forecast and a negative start balance", () => {
    const bare = toForecastNarrativeInput(
      {
        ...FORECAST,
        days: [],
        fixedProjections: [],
        variableGroups: [],
        startBalance: "-500.00",
        probabilityBelowZero: "1.0000",
      },
      [],
      "es",
    );
    const text = renderForecastNarrativeTemplate(bare);

    for (const token of narrativeNumberTokens(text)) {
      expect(allowedNarrativeNumbers(bare).has(token)).toBe(true);
    }
    expect(text).toContain("-500.00");
  });

  it("rejects an LLM narrative that invents a figure", () => {
    const input = toForecastNarrativeInput(FORECAST, [], "es");

    expect(
      narrativeNumbersFromInput(
        "Tu saldo podría llegar hasta 9999.99 EUR.",
        input,
      ),
    ).toBe(false);
    expect(narrativeNumbersFromInput("Te quedarán 42 euros.", input)).toBe(
      false,
    );
  });

  it("accepts formatting variants of verified figures (grouping, trimmed zeros)", () => {
    const input = toForecastNarrativeInput(FORECAST, [], "en");

    // "1,000" is the grouped "1000.00"; "0.32" is the trimmed "0.3200".
    expect(
      narrativeNumbersFromInput(
        "Your balance of 1,000 may dip with probability 0.32.",
        input,
      ),
    ).toBe(true);
  });

  it("exposes the default locale", () => {
    expect(DEFAULT_INSIGHT_LOCALE).toBe("es");
  });
});
