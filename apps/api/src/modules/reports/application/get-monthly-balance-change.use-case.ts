import type { Clock } from "../../ledger/index.js";
import {
  BusinessDate,
  ok,
  type DomainError,
  type Result,
  type WorkspaceId,
} from "../../shared-kernel/index.js";
import { localCalendarDateInTimezone } from "../domain/period-close.js";
import type { MonthlyBalanceChangeReportQueryPort } from "./ports/monthly-balance-change-report.port.js";
import type { PeriodCloseRepositoryPort } from "./ports/period-close-repository.port.js";
import { resolveReportPeriod } from "./resolve-report-period.js";
import {
  toMonthlyBalanceChangeView,
  type MonthlyBalanceChangeView,
} from "./monthly-balance-change.view.js";

export interface GetMonthlyBalanceChangeCommand {
  readonly workspaceId: WorkspaceId;
  readonly currency: string;
  /** Workspace timezone resolved server-side; never client input. */
  readonly timezone: string;
}

/**
 * Opening/closing balance evidence of the previous complete calendar
 * month (financial-diagnosis T17, S24): the month is derived
 * server-side from the workspace-local today — never accepted from the
 * client — so it is always a finished calendar month. The window and
 * its closed/provisional status come from the shared report-period
 * resolution, and the balances from authoritative ledger data: active
 * account initial balances plus confirmed income/expense, transfers
 * excluded because their net effect on the currency total is zero
 * (INV-TFR-04). One currency per request, no consolidation.
 */
export class GetMonthlyBalanceChangeUseCase {
  constructor(
    private readonly closes: Pick<
      PeriodCloseRepositoryPort,
      "findActiveByPeriod"
    >,
    private readonly query: MonthlyBalanceChangeReportQueryPort,
    private readonly clock: Clock,
  ) {}

  async execute(
    command: GetMonthlyBalanceChangeCommand,
  ): Promise<Result<MonthlyBalanceChangeView, DomainError>> {
    // Shared IANA validation before any Intl formatting — an invalid
    // timezone must fail as TIMEZONE_INVALID, never throw a RangeError.
    const probe = BusinessDate.create("2000-01-01", command.timezone);
    if (!probe.ok) {
      return probe;
    }

    const localToday = localCalendarDateInTimezone(
      this.clock.now(),
      command.timezone,
    );
    const [year, month] = localToday.split("-").map(Number);
    // Previous complete calendar month, rolling over the year boundary.
    const previousMonthIndex = (year ?? 0) * 12 + (month ?? 1) - 2;
    const previousYear = Math.floor(previousMonthIndex / 12);
    const previousMonth = (previousMonthIndex % 12) + 1;

    // The previous month is always finished, so the shared resolution
    // yields the full calendar month with its close status — never the
    // rolling 30-day provisional window of a running month.
    const period = await resolveReportPeriod(this.closes, this.clock, {
      workspaceId: command.workspaceId,
      currency: command.currency,
      year: previousYear,
      month: previousMonth,
      timezone: command.timezone,
    });
    if (!period.ok) {
      return period;
    }

    const totals = await this.query.balanceChangeTotals(
      command.workspaceId,
      period.value.currency,
      period.value.from,
      period.value.to,
    );
    return ok(toMonthlyBalanceChangeView(period.value, totals));
  }
}
