import { describe, expect, it } from "vitest";

import type { MonteCarloForecastResult } from "../domain/forecast-engine.js";
import { toForecastView } from "./forecast.view.js";

/**
 * Zero-crossing evidence derivation (financial-diagnosis T17, S24,
 * decision L61): the low-balance alert rule needs machine-readable
 * first-zero evidence — the first horizon day where the central/base
 * projection (p50) reaches zero or below. These specs pin the exact
 * boundary semantics: 29/30/90-day crossings detected, crossings past
 * the horizon end never reported, p20/p90 never mixed in.
 */

const SNAPSHOT_DATE = "2026-09-15";

function resultWithDays(
  days: MonteCarloForecastResult["days"],
): MonteCarloForecastResult {
  return {
    days: [...days],
    negativeTrajectories: 0,
    trajectories: 1000,
    projectedFixedFlows: [],
  };
}

/** Flat income/expense band at a single minor-unit level (T20 fixtures). */
function flowBand(minor: bigint) {
  return { p20Minor: minor, p50Minor: minor, p90Minor: minor };
}

const ZERO_FLOW = { income: flowBand(0n), expense: flowBand(0n) };

/** `days` horizon days, flat bands at the given minor-unit levels per day. */
function flatDays(
  count: number,
  bands: { p20Minor: bigint; p50Minor: bigint; p90Minor: bigint },
  startDate = SNAPSHOT_DATE,
): MonteCarloForecastResult["days"] {
  const base = Date.parse(`${startDate}T00:00:00Z`);
  return Array.from({ length: count }, (_, index) => ({
    date: new Date(base + (index + 1) * 86_400_000).toISOString().slice(0, 10),
    ...bands,
    ...ZERO_FLOW,
  }));
}

function view(input: {
  horizonDays?: number;
  startBalanceMinor?: bigint;
  result: MonteCarloForecastResult;
  currency?: string;
}) {
  return toForecastView({
    currency: input.currency ?? "EUR",
    snapshotDate: SNAPSHOT_DATE,
    horizonDays: input.horizonDays ?? 30,
    seed: 42,
    lastTxHash: "hash-test",
    window: { from: "2025-09-15", to: SNAPSHOT_DATE },
    lookbackMonths: 12,
    startBalanceMinor: input.startBalanceMinor ?? 10_000n,
    groups: [],
    variableGroups: [],
    result: input.result,
  });
}

describe("toForecastView zero-crossing evidence (T17, S24, L61)", () => {
  it("detects a p50 crossing exactly at day 30 — zero counts as reaching zero", () => {
    // p50 stays at 100.00 until day 29, lands exactly 0.00 on day 30.
    const days = flatDays(29, {
      p20Minor: 10_000n,
      p50Minor: 10_000n,
      p90Minor: 10_000n,
    });
    days.push({
      date: "2026-10-15",
      p20Minor: 0n,
      p50Minor: 0n,
      p90Minor: 0n,
      ...ZERO_FLOW,
    });

    const forecast = view({ result: resultWithDays(days), horizonDays: 30 });

    expect(forecast.zeroCrossing).toEqual({
      band: "p50",
      currency: "EUR",
      date: "2026-10-15",
      daysAhead: 30,
    });
  });

  it("detects a p50 crossing exactly at day 29", () => {
    const days = flatDays(28, {
      p20Minor: 1_000n,
      p50Minor: 1_000n,
      p90Minor: 1_000n,
    });
    days.push(
      { date: "2026-10-14", p20Minor: -2_000n, p50Minor: -2_000n, p90Minor: -2_000n, ...ZERO_FLOW },
      { date: "2026-10-15", p20Minor: -4_000n, p50Minor: -4_000n, p90Minor: -4_000n, ...ZERO_FLOW },
    );

    const forecast = view({ result: resultWithDays(days), horizonDays: 30 });

    // The FIRST crossing is reported — day 29, not the deeper day-30 low.
    expect(forecast.zeroCrossing).toEqual({
      band: "p50",
      currency: "EUR",
      date: "2026-10-14",
      daysAhead: 29,
    });
  });

  it("detects a p50 crossing exactly at day 90 inside a 90-day horizon", () => {
    const days = flatDays(89, {
      p20Minor: 2_000n,
      p50Minor: 2_000n,
      p90Minor: 2_000n,
    });
    days.push({
      date: "2026-12-14",
      p20Minor: -2_000n,
      p50Minor: -2_000n,
      p90Minor: -2_000n,
      ...ZERO_FLOW,
    });

    const forecast = view({ result: resultWithDays(days), horizonDays: 90 });

    expect(forecast.zeroCrossing).toEqual({
      band: "p50",
      currency: "EUR",
      date: "2026-12-14",
      daysAhead: 90,
    });
  });

  it("reports null when the balance is still positive at the horizon end — a later crossing is out of scope", () => {
    // 90-day horizon, p50 positive at day 90 even though the trend is
    // downward: a crossing at day 91+ must NOT leak into the evidence.
    const count = 90;
    const base = Date.parse(`${SNAPSHOT_DATE}T00:00:00Z`);
    const days = Array.from({ length: count }, (_, index) => ({
      date: new Date(base + (index + 1) * 86_400_000).toISOString().slice(0, 10),
      p20Minor: 1_000n,
      p50Minor: BigInt(10_000 - (index + 1) * 100),
      p90Minor: 20_000n,
      ...ZERO_FLOW,
    }));

    const forecast = view({ result: resultWithDays(days), horizonDays: 90 });

    // p50 at day 90 is 100.00 - 90*1.00 = 10.00 > 0 — positive throughout.
    expect(forecast.days[89]?.p50).toBe("10.00");
    expect(forecast.zeroCrossing).toBeNull();
  });

  it("never mixes bands — a p20 dip below zero with a positive p50 is NOT a crossing", () => {
    // Pessimistic band deep below zero from day 1, central band positive
    // all the way: the evidence basis is p50, so there is no crossing.
    const days = flatDays(30, {
      p20Minor: -50_000n,
      p50Minor: 8_000n,
      p90Minor: 20_000n,
    });

    const forecast = view({ result: resultWithDays(days), horizonDays: 30 });

    expect(forecast.days[0]?.p20).toBe("-500.00");
    expect(forecast.zeroCrossing).toBeNull();
  });

  it("reports null when the central projection never reaches zero", () => {
    const days = flatDays(30, {
      p20Minor: 10_000n,
      p50Minor: 10_000n,
      p90Minor: 10_000n,
    });

    const forecast = view({ result: resultWithDays(days), horizonDays: 30 });

    expect(forecast.zeroCrossing).toBeNull();
  });

  it("reports daysAhead 0 at the snapshot date when the start balance is exactly zero", () => {
    const days = flatDays(30, {
      p20Minor: 5_000n,
      p50Minor: 5_000n,
      p90Minor: 5_000n,
    });

    const forecast = view({
      result: resultWithDays(days),
      startBalanceMinor: 0n,
    });

    expect(forecast.zeroCrossing).toEqual({
      band: "p50",
      currency: "EUR",
      date: SNAPSHOT_DATE,
      daysAhead: 0,
    });
  });

  it("reports daysAhead 0 at the snapshot date when the start balance is already negative", () => {
    const days = flatDays(30, {
      p20Minor: -40_000n,
      p50Minor: -40_000n,
      p90Minor: -40_000n,
    });

    const forecast = view({
      result: resultWithDays(days),
      startBalanceMinor: -50_000n,
    });

    expect(forecast.zeroCrossing).toEqual({
      band: "p50",
      currency: "EUR",
      date: SNAPSHOT_DATE,
      daysAhead: 0,
    });
  });

  it("carries the forecast currency in the evidence (multi-currency isolation)", () => {
    const days = flatDays(30, {
      p20Minor: -1n,
      p50Minor: -1n,
      p90Minor: -1n,
    });

    const forecast = view({
      result: resultWithDays(days),
      currency: "PEN",
    });

    expect(forecast.zeroCrossing?.currency).toBe("PEN");
  });

  it("keeps the additive contract shape — every pre-existing field untouched", () => {
    const days = flatDays(2, {
      p20Minor: 10_000n,
      p50Minor: 10_000n,
      p90Minor: 10_000n,
    });

    const forecast = view({ result: resultWithDays(days), horizonDays: 2 });

    expect(forecast).toMatchObject({
      currency: "EUR",
      snapshotDate: SNAPSHOT_DATE,
      horizonDays: 2,
      seed: 42,
      trajectories: 1000,
      lastTxHash: "hash-test",
      window: { from: "2025-09-15", to: SNAPSHOT_DATE },
      lookbackMonths: 12,
      startBalance: "100.00",
      negativeTrajectories: 0,
      probabilityBelowZero: "0.0000",
    });
    expect(Object.keys(forecast)).toContain("zeroCrossing");
  });
});

describe("toForecastView income/expense cumulative bands (T20, S28)", () => {
  it("serializes the income/expense minor-unit bands as decimal strings in the forecast currency", () => {
    const days = flatDays(2, {
      p20Minor: 10_000n,
      p50Minor: 10_000n,
      p90Minor: 10_000n,
    }).map((day) => ({
      ...day,
      income: { p20Minor: 100_000n, p50Minor: 150_050n, p90Minor: 200_000n },
      expense: { p20Minor: 5n, p50Minor: 50_000n, p90Minor: 75_500n },
    }));

    const forecast = view({ result: resultWithDays(days), horizonDays: 2 });

    for (const day of forecast.days) {
      expect(day.income).toEqual({ p20: "1000.00", p50: "1500.50", p90: "2000.00" });
      expect(day.expense).toEqual({ p20: "0.05", p50: "500.00", p90: "755.00" });
    }
  });

  it("exposes income/expense on every day alongside the untouched balance fields", () => {
    const days = flatDays(3, {
      p20Minor: 10_000n,
      p50Minor: 10_000n,
      p90Minor: 10_000n,
    });

    const forecast = view({ result: resultWithDays(days), horizonDays: 3 });

    expect(forecast.days).toHaveLength(3);
    for (const day of forecast.days) {
      // Balance contract untouched.
      expect(day.p20).toBe("100.00");
      expect(day.p50).toBe("100.00");
      expect(day.p90).toBe("100.00");
      // Additive band keys present with the exact frozen shape.
      expect(Object.keys(day).sort()).toEqual([
        "date",
        "expense",
        "income",
        "p20",
        "p50",
        "p90",
      ]);
      expect(Object.keys(day.income).sort()).toEqual(["p20", "p50", "p90"]);
      expect(Object.keys(day.expense).sort()).toEqual(["p20", "p50", "p90"]);
      // Zero bands serialize as non-negative decimal strings.
      expect(day.income).toEqual({ p20: "0.00", p50: "0.00", p90: "0.00" });
      expect(day.expense).toEqual({ p20: "0.00", p50: "0.00", p90: "0.00" });
    }
  });
});
