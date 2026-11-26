import {
  BusinessDate,
  DomainError,
  ok,
  type Result,
} from "../../shared-kernel/index.js";
import { localCalendarDateInTimezone } from "../../reports/index.js";

/** Inclusive bounds of a lookback window as YYYY-MM-DD business dates. */
export interface LookbackWindow {
  readonly from: string;
  readonly to: string;
}

/**
 * Pure calendar math on a YYYY-MM-DD date (UTC arithmetic, no timezone
 * drift): returns the date `deltaMonths` away, clamping the day to the
 * target month's last day (2026-01-31 − 1 month → 2025-12-31, never
 * 2025-12-01 by overflow).
 */
export function shiftCalendarMonths(
  isoDate: string,
  deltaMonths: number,
): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  const target = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1 + deltaMonths, 1));
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  const clampedDay = Math.min(day ?? 1, lastDay);
  return new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), clampedDay),
  )
    .toISOString()
    .slice(0, 10);
}

/**
 * The liquidity-radar lookback window (analytics-insights T1, S1): the
 * last `lookbackMonths` calendar months ending on the workspace-local
 * today — a rolling window, independent of the reports' monthly-close
 * resolution. The timezone is validated exactly like every other
 * workspace-local computation (TIMEZONE_INVALID).
 */
export function resolveLookbackWindow(
  now: Date,
  timezone: string,
  lookbackMonths: number,
): Result<LookbackWindow, DomainError> {
  // Reuses the shared IANA-timezone validation (TIMEZONE_INVALID).
  const probe = BusinessDate.create("2000-01-01", timezone);
  if (!probe.ok) {
    return probe;
  }
  const to = localCalendarDateInTimezone(now, timezone);
  return ok({ from: shiftCalendarMonths(to, -lookbackMonths), to });
}
