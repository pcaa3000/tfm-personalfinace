import { Money } from "../../shared-kernel/index.js";
import {
  mondayOfWeekContaining,
  shiftCalendarDays,
  type ReportPeriod,
} from "../domain/report-period.js";
import type { WeeklyCashFlowDayTotals } from "./ports/weekly-cash-flow-report.port.js";

/**
 * One Monday–Sunday bucket of the weekly cash-flow report
 * (financial-diagnosis T12, S18). `from`/`to` are the inclusive bucket
 * bounds intersected with the report period — the natural week is only
 * visible through them, never beyond the period.
 *
 * `isPartial` semantics, exactly: true when the bucket does NOT cover
 * its full natural Monday–Sunday week inside the period, i.e. the
 * period start cuts the first week (`monday < period.from`) or the
 * period end cuts the last one (`sunday > period.to`). In a running
 * provisional period `period.to` is the workspace-local today, so the
 * unfinished current week is flagged by the same rule whenever today
 * falls before its Sunday — no separate signal is needed (when today
 * IS the Sunday the week is already complete and not partial). Interior
 * weeks are always full and never partial.
 */
export interface WeeklyCashFlowWeekView {
  readonly from: string; // YYYY-MM-DD inclusive, intersected with period
  readonly to: string; // YYYY-MM-DD inclusive, intersected with period
  readonly income: string; // decimal string, never a float (INV-DIN-03)
  readonly expense: string;
  readonly netFlow: string; // income − expense
  readonly isPartial: boolean;
}

/**
 * Weekly cash flow for `GET /api/v1/reports/weekly-cash-flow`: income,
 * expense and net flow per Monday–Sunday bucket inside the resolved
 * report period, one currency, no consolidation (INV-DIN-02/06).
 */
export interface WeeklyCashFlowView {
  readonly period: ReportPeriod;
  readonly weeks: WeeklyCashFlowWeekView[];
}

function toDecimal(minorUnits: bigint, currency: string): string {
  const money = Money.fromMinorUnits(minorUnits, currency);
  if (!money.ok) {
    throw money.error;
  }
  return money.value.toDecimalString();
}

/**
 * Buckets the per-day rows into Monday–Sunday weeks intersected with
 * the period. Every bucket the period touches is emitted — weeks
 * without movements are zero-filled — so a rolling 30-day provisional
 * window yields 5–6 buckets depending on weekday alignment.
 */
export function toWeeklyCashFlowView(
  period: ReportPeriod,
  rows: readonly WeeklyCashFlowDayTotals[],
): WeeklyCashFlowView {
  const byMonday = new Map<string, { incomeMinor: bigint; expenseMinor: bigint }>();
  for (const row of rows) {
    const monday = mondayOfWeekContaining(row.businessDate);
    const bucket = byMonday.get(monday) ?? { incomeMinor: 0n, expenseMinor: 0n };
    byMonday.set(monday, {
      incomeMinor: bucket.incomeMinor + row.incomeMinor,
      expenseMinor: bucket.expenseMinor + row.expenseMinor,
    });
  }

  const weeks: WeeklyCashFlowWeekView[] = [];
  for (
    let monday = mondayOfWeekContaining(period.from);
    monday <= period.to;
    monday = shiftCalendarDays(monday, 7)
  ) {
    const sunday = shiftCalendarDays(monday, 6);
    const from = monday < period.from ? period.from : monday;
    const to = sunday > period.to ? period.to : sunday;
    const totals = byMonday.get(monday) ?? { incomeMinor: 0n, expenseMinor: 0n };
    weeks.push({
      from,
      to,
      income: toDecimal(totals.incomeMinor, period.currency),
      expense: toDecimal(totals.expenseMinor, period.currency),
      netFlow: toDecimal(totals.incomeMinor - totals.expenseMinor, period.currency),
      isPartial: monday < period.from || sunday > period.to,
    });
  }

  return { period, weeks };
}
