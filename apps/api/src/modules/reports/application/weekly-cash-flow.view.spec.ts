import { describe, expect, it } from "vitest";

import type { ReportPeriod } from "../domain/report-period.js";
import type { WeeklyCashFlowDayTotals } from "./ports/weekly-cash-flow-report.port.js";
import { toWeeklyCashFlowView } from "./weekly-cash-flow.view.js";

function period(overrides: Partial<ReportPeriod> = {}): ReportPeriod {
  return {
    from: "2026-09-16",
    to: "2026-10-15",
    currency: "EUR",
    periodStatus: "provisional",
    ...overrides,
  };
}

function row(
  businessDate: string,
  incomeMinor: bigint,
  expenseMinor: bigint,
): WeeklyCashFlowDayTotals {
  return { businessDate, incomeMinor, expenseMinor };
}

describe("toWeeklyCashFlowView", () => {
  it("builds Monday-Sunday buckets intersected with a rolling 30-day window, zero-filled", () => {
    // 2026-09-16 (Wed) → 2026-10-15 (Thu): touches exactly 5 weeks.
    const view = toWeeklyCashFlowView(period(), [
      row("2026-09-16", 100_00n, 40_00n),
      row("2026-09-20", 50_00n, 0n),
      row("2026-09-21", 0n, 10_00n),
      row("2026-10-15", 0n, 5_00n),
    ]);

    expect(view.period).toEqual(period());
    expect(view.weeks).toHaveLength(5);
    expect(view.weeks).toEqual([
      {
        // Natural week Mon 2026-09-14 → Sun 2026-09-20 clipped at the
        // period start: partial.
        from: "2026-09-16",
        to: "2026-09-20",
        income: "150.00",
        expense: "40.00",
        netFlow: "110.00",
        isPartial: true,
      },
      {
        from: "2026-09-21",
        to: "2026-09-27",
        income: "0.00",
        expense: "10.00",
        netFlow: "-10.00",
        isPartial: false,
      },
      {
        // No transactions in this week: zero-filled, still emitted.
        from: "2026-09-28",
        to: "2026-10-04",
        income: "0.00",
        expense: "0.00",
        netFlow: "0.00",
        isPartial: false,
      },
      {
        from: "2026-10-05",
        to: "2026-10-11",
        income: "0.00",
        expense: "0.00",
        netFlow: "0.00",
        isPartial: false,
      },
      {
        // Natural week Mon 2026-10-12 → Sun 2026-10-18 clipped at the
        // period end (the running today): partial.
        from: "2026-10-12",
        to: "2026-10-15",
        income: "0.00",
        expense: "5.00",
        netFlow: "-5.00",
        isPartial: true,
      },
    ]);
  });

  it("produces five buckets for a full calendar month with clipping at both ends", () => {
    const september = period({
      from: "2026-09-01",
      to: "2026-09-30",
      periodStatus: "closed",
    });

    const view = toWeeklyCashFlowView(september, [
      row("2026-09-01", 200_00n, 0n),
      row("2026-09-30", 0n, 25_00n),
    ]);

    expect(view.weeks.map((week) => [week.from, week.to, week.isPartial])).toEqual([
      ["2026-09-01", "2026-09-06", true],
      ["2026-09-07", "2026-09-13", false],
      ["2026-09-14", "2026-09-20", false],
      ["2026-09-21", "2026-09-27", false],
      ["2026-09-28", "2026-09-30", true],
    ]);
    expect(view.weeks[0]?.income).toBe("200.00");
    expect(view.weeks[4]?.expense).toBe("25.00");
  });

  it("aggregates multiple rows of the same week including boundary days", () => {
    // Sunday 2026-09-20 closes the first week; Monday 2026-09-21 opens
    // the next one.
    const view = toWeeklyCashFlowView(period(), [
      row("2026-09-20", 10_00n, 1_00n),
      row("2026-09-21", 20_00n, 2_00n),
      row("2026-09-25", 30_00n, 3_00n),
    ]);

    expect(view.weeks[0]?.income).toBe("10.00");
    expect(view.weeks[0]?.expense).toBe("1.00");
    expect(view.weeks[1]?.income).toBe("50.00");
    expect(view.weeks[1]?.expense).toBe("5.00");
    expect(view.weeks[1]?.netFlow).toBe("45.00");
  });

  it("zero-fills every bucket when the window has no rows at all", () => {
    const view = toWeeklyCashFlowView(period(), []);

    expect(view.weeks.length).toBeGreaterThan(0);
    for (const week of view.weeks) {
      expect(week.income).toBe("0.00");
      expect(week.expense).toBe("0.00");
      expect(week.netFlow).toBe("0.00");
    }
  });

  it("serializes amounts in the currency exponent, never as floats", () => {
    const jpy = period({ currency: "JPY" });

    const view = toWeeklyCashFlowView(jpy, [row("2026-09-16", 1_500n, 500n)]);

    expect(view.weeks[0]?.income).toBe("1500");
    expect(view.weeks[0]?.netFlow).toBe("1000");
  });

  it("never marks an interior Monday-Sunday week as partial", () => {
    // A window aligned exactly on week boundaries: single full week.
    const aligned = period({ from: "2026-09-07", to: "2026-09-13" });

    const view = toWeeklyCashFlowView(aligned, []);

    expect(view.weeks).toHaveLength(1);
    expect(view.weeks[0]?.isPartial).toBe(false);
    expect(view.weeks[0]?.from).toBe("2026-09-07");
    expect(view.weeks[0]?.to).toBe("2026-09-13");
  });
});
