import { Money } from "../../shared-kernel/index.js";
import type { ReportPeriod } from "../domain/report-period.js";
import type { MonthlyBalanceChangeTotals } from "./ports/monthly-balance-change-report.port.js";

/**
 * Balance-change evidence of the previous complete calendar month for
 * `GET /api/v1/reports/monthly-balance-change` (financial-diagnosis
 * T17, S24 — "mes cerró peor de lo que empezó"): the opening balance at
 * the start of the month, the closing balance at its inclusive end, and
 * the signed difference `closing − opening`, one currency per request,
 * never consolidated (INV-DIN-02/06). All amounts are decimal strings
 * in the currency exponent, never floats (INV-DIN-03).
 *
 * A currency without accounts or movements reports exact zeros — the
 * arithmetic truth of an empty ledger, never a fabricated figure.
 */
export interface MonthlyBalanceChangeView {
  readonly period: ReportPeriod;
  readonly openingBalance: string; // decimal string, never a float
  readonly closingBalance: string;
  readonly difference: string; // closing − opening, signed
}

function toDecimal(minorUnits: bigint, currency: string): string {
  const money = Money.fromMinorUnits(minorUnits, currency);
  if (!money.ok) {
    throw money.error;
  }
  return money.value.toDecimalString();
}

/**
 * Maps the raw totals to the public view. Opening = initial balances +
 * everything confirmed before the month; closing = opening + the net
 * movement inside the month; the difference is exactly closing −
 * opening (integer minor-unit arithmetic, bigint only).
 */
export function toMonthlyBalanceChangeView(
  period: ReportPeriod,
  totals: MonthlyBalanceChangeTotals,
): MonthlyBalanceChangeView {
  const openingMinor = totals.initialBalanceMinor + totals.netBeforeMinor;
  const closingMinor = openingMinor + totals.netWithinMinor;
  return {
    period,
    openingBalance: toDecimal(openingMinor, period.currency),
    closingBalance: toDecimal(closingMinor, period.currency),
    difference: toDecimal(closingMinor - openingMinor, period.currency),
  };
}
