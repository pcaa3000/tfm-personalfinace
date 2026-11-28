import { describe, expect, it } from "vitest";

import type { ReportPeriod } from "../domain/report-period.js";
import type { MonthlyBalanceChangeTotals } from "./ports/monthly-balance-change-report.port.js";
import { toMonthlyBalanceChangeView } from "./monthly-balance-change.view.js";

function period(overrides: Partial<ReportPeriod> = {}): ReportPeriod {
  return {
    from: "2026-09-01",
    to: "2026-09-30",
    currency: "EUR",
    periodStatus: "provisional",
    ...overrides,
  };
}

function totals(
  initialBalanceMinor: bigint,
  netBeforeMinor: bigint,
  netWithinMinor: bigint,
): MonthlyBalanceChangeTotals {
  return { initialBalanceMinor, netBeforeMinor, netWithinMinor };
}

describe("toMonthlyBalanceChangeView", () => {
  it("exposes opening, closing and a negative signed difference when the month closed worse than it started", () => {
    // opening = initial 1000.00 + net before 200.00 = 1200.00;
    // closing = opening + net within −150.50 = 1049.50.
    const view = toMonthlyBalanceChangeView(
      period(),
      totals(1000_00n, 200_00n, -150_50n),
    );

    expect(view.period).toEqual(period());
    expect(view.openingBalance).toBe("1200.00");
    expect(view.closingBalance).toBe("1049.50");
    expect(view.difference).toBe("-150.50");
  });

  it("exposes a positive signed difference when the month closed better than it started", () => {
    const view = toMonthlyBalanceChangeView(
      period(),
      totals(500_00n, 0n, 75_25n),
    );

    expect(view.openingBalance).toBe("500.00");
    expect(view.closingBalance).toBe("575.25");
    expect(view.difference).toBe("75.25");
  });

  it("exposes a zero difference when the month closed exactly as it started", () => {
    const view = toMonthlyBalanceChangeView(
      period(),
      totals(300_00n, 50_00n, 0n),
    );

    expect(view.openingBalance).toBe("350.00");
    expect(view.closingBalance).toBe("350.00");
    expect(view.difference).toBe("0.00");
  });

  it("keeps the difference exactly equal to closing − opening even when opening is negative", () => {
    // opening = 100.00 − 400.00 = −300.00; closing = −300.00 − 50.00.
    const view = toMonthlyBalanceChangeView(
      period(),
      totals(100_00n, -400_00n, -50_00n),
    );

    expect(view.openingBalance).toBe("-300.00");
    expect(view.closingBalance).toBe("-350.00");
    expect(view.difference).toBe("-50.00");
  });

  it("represents an empty currency honestly as exact zeros, never fabricated figures", () => {
    const view = toMonthlyBalanceChangeView(period(), totals(0n, 0n, 0n));

    expect(view.openingBalance).toBe("0.00");
    expect(view.closingBalance).toBe("0.00");
    expect(view.difference).toBe("0.00");
  });

  it("serializes amounts in the currency exponent, never as floats", () => {
    // JPY has exponent 0: 1500 minor units serialize as "1500".
    const view = toMonthlyBalanceChangeView(
      period({ currency: "JPY" }),
      totals(1_500n, 200n, -350n),
    );

    expect(view.openingBalance).toBe("1700");
    expect(view.closingBalance).toBe("1350");
    expect(view.difference).toBe("-350");
  });

  it("never introduces binary float artifacts on decimal corners", () => {
    // 0.10 + 0.20 = 0.30 exactly in integer minor units; a float
    // implementation would leak 0.30000000000000004-style digits.
    const view = toMonthlyBalanceChangeView(
      period(),
      totals(0n, 10n, 20n),
    );

    expect(view.openingBalance).toBe("0.10");
    expect(view.closingBalance).toBe("0.30");
    expect(view.difference).toBe("0.20");
  });
});
