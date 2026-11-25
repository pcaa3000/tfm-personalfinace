import type { WorkspaceId } from "../../../shared-kernel/index.js";

export interface MonthlySavedTotal {
  /** Calendar month as YYYY-MM. */
  readonly month: string;
  readonly totalMinor: bigint;
}

/**
 * Read port for the savings summary (S3/S5): confirmed-ledger activity
 * projected per savings account, always in integer minor units.
 */
export interface SavingsActivityPort {
  /**
   * Current balance per account: initial balance + confirmed income
   * − confirmed expenses + transfers-in − transfers-out.
   */
  accountBalancesMinor(
    workspaceId: WorkspaceId,
    accountIds: readonly string[],
  ): Promise<Map<string, bigint>>;
  /**
   * Confirmed transfers whose destination is one of `accountIds`,
   * between `from`/`to` business dates inclusive.
   */
  transfersInMinor(
    workspaceId: WorkspaceId,
    accountIds: readonly string[],
    from: string,
    to: string,
  ): Promise<Map<string, bigint>>;
  /** Confirmed income in `currency` between business dates inclusive. */
  confirmedIncomeMinor(
    workspaceId: WorkspaceId,
    currency: string,
    from: string,
    to: string,
  ): Promise<bigint>;
  /**
   * Sum of confirmed transfers into `accountIds` grouped by calendar
   * month (YYYY-MM of the business date), only months strictly before
   * `beforeMonthStart` (YYYY-MM-01). Ordered ascending.
   */
  monthlySavedTotalsMinor(
    workspaceId: WorkspaceId,
    accountIds: readonly string[],
    beforeMonthStart: string,
  ): Promise<MonthlySavedTotal[]>;
}

export const SAVINGS_ACTIVITY = Symbol("SAVINGS_ACTIVITY");
