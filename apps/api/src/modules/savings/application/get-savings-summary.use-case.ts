import {
  DomainError,
  WorkspaceId,
  ok,
  type Result,
} from "../../shared-kernel/index.js";
import type { Clock } from "../../ledger/index.js";
import {
  calendarMonthPeriod,
  localCalendarDateInTimezone,
} from "../../reports/index.js";
import { distributeMinorUnits } from "../domain/distribution.js";
import { unitsToPercent } from "../domain/savings-plan.js";
import type { EnsureSavingsPlanUseCase } from "./ensure-savings-plan.use-case.js";
import type { SavingsActivityPort } from "./ports/savings-activity.port.js";

export interface GetSavingsSummaryCommand {
  readonly workspaceId: WorkspaceId;
  /** Workspace default currency — the summary is single-currency. */
  readonly currency: string;
  /** Workspace IANA timezone — defines "current month". */
  readonly timezone: string;
}

export interface SavingsAccountSummaryItem {
  readonly accountId: string;
  readonly name: string;
  readonly percent: number;
  /** Integer minor units, serialized as a string. */
  readonly balanceMinor: string;
  readonly suggestedThisMonthMinor: string;
  readonly transferredThisMonthMinor: string;
}

export interface SavingsRecommendationView {
  readonly recommendedPercent: number;
  /** Integer minor units, serialized as a string. */
  readonly recommendedMinor: string;
  readonly basis: "reference" | "average";
  readonly monthsWithData: number;
}

export interface SavingsSummaryView {
  readonly currency: string;
  readonly targetPercent: number;
  readonly accounts: readonly SavingsAccountSummaryItem[];
  /** Plan accounts in another currency — single-currency scope (S3). */
  readonly excludedAccounts: readonly {
    accountId: string;
    name: string;
    currency: string;
  }[];
  readonly recommendation: SavingsRecommendationView;
}

/** Months of savings history needed before the average replaces the 10% reference (S3, L3). */
export const AVERAGE_BASIS_MIN_MONTHS = 3;

/**
 * GET /savings/summary (S3+S5): bootstraps the plan on first access,
 * then projects per-account balance, configured percent, the suggested
 * inflow (percent × recommendation) and the real transferred amount of
 * the current workspace month. The recommendation is the configured
 * target percent of confirmed income until ≥3 earlier months hold
 * savings transfers — then it becomes the average of those monthly
 * totals. Informational only: the user decides the actual amount.
 */
export class GetSavingsSummaryUseCase {
  constructor(
    private readonly ensure: EnsureSavingsPlanUseCase,
    private readonly activity: SavingsActivityPort,
    private readonly clock: Clock,
  ) {}

  async execute(
    command: GetSavingsSummaryCommand,
  ): Promise<Result<SavingsSummaryView, DomainError>> {
    const ensured = await this.ensure.execute({
      workspaceId: command.workspaceId,
      currency: command.currency,
    });
    if (!ensured.ok) {
      return ensured;
    }
    const { plan, accounts } = ensured.value;

    const included = accounts.filter((a) => a.currency === command.currency);
    const excluded = accounts.filter((a) => a.currency !== command.currency);
    const accountIds = included.map((a) => a.id);

    const today = localCalendarDateInTimezone(
      this.clock.now(),
      command.timezone,
    );
    const [year, month] = today.split("-").map(Number);
    const period = calendarMonthPeriod(year ?? 0, month ?? 0);
    if (!period.ok) {
      return period;
    }
    const monthStart = period.value.start;

    const [balances, transferred, incomeMinor, monthly] = await Promise.all([
      this.activity.accountBalancesMinor(command.workspaceId, accountIds),
      this.activity.transfersInMinor(
        command.workspaceId,
        accountIds,
        period.value.start,
        period.value.end,
      ),
      this.activity.confirmedIncomeMinor(
        command.workspaceId,
        command.currency,
        period.value.start,
        period.value.end,
      ),
      this.activity.monthlySavedTotalsMinor(
        command.workspaceId,
        accountIds,
        monthStart,
      ),
    ]);

    const monthsWithData = monthly.filter((m) => m.totalMinor > 0n).length;
    const basis =
      monthsWithData >= AVERAGE_BASIS_MIN_MONTHS ? "average" : "reference";
    const recommendedMinor =
      basis === "average"
        ? monthly
            .filter((m) => m.totalMinor > 0n)
            .reduce((sum, m) => sum + m.totalMinor, 0n) /
          BigInt(monthsWithData)
        : (incomeMinor * BigInt(plan.targetPercentUnits)) / 10_000n;

    // Suggested per account: deterministic exact split so the suggestions
    // always sum to the recommendation (same residue rule as distribute).
    const percents = included.map((a) => plan.percentUnitsOf(a.id));
    const suggested = distributeMinorUnits(recommendedMinor, percents);

    return ok({
      currency: command.currency,
      targetPercent: unitsToPercent(plan.targetPercentUnits),
      accounts: included.map((account, index) => ({
        accountId: account.id,
        name: account.name,
        percent: unitsToPercent(percents[index] ?? 0),
        balanceMinor: (balances.get(account.id) ?? 0n).toString(),
        suggestedThisMonthMinor: (suggested[index] ?? 0n).toString(),
        transferredThisMonthMinor: (
          transferred.get(account.id) ?? 0n
        ).toString(),
      })),
      excludedAccounts: excluded.map((a) => ({
        accountId: a.id,
        name: a.name,
        currency: a.currency,
      })),
      recommendation: {
        recommendedPercent: unitsToPercent(plan.targetPercentUnits),
        recommendedMinor: recommendedMinor.toString(),
        basis,
        monthsWithData,
      },
    });
  }
}
