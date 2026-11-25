import { request } from "../ledger/api";

/**
 * Client for the `/api/v1/savings/*` surface (savings-plan T5, S5+S6).
 * The view types mirror the API shapes one-to-one: money arrives as
 * integer minor units serialized as STRINGS (`*Minor` fields), never
 * floats — display converts them through `minorToDecimalString`. The
 * summary is scoped to a single currency (the workspace default);
 * plan accounts in other currencies land in `excludedAccounts`.
 */

export interface SavingsRecommendationView {
  /** Percent the API recommends this month (target or average). */
  readonly recommendedPercent: number;
  /** Recommended amount in minor units of the summary currency. */
  readonly recommendedMinor: string;
  /** "reference" = configured %, "average" = ≥3 months average. */
  readonly basis: "reference" | "average";
  readonly monthsWithData: number;
}

export interface SavingsAccountView {
  readonly accountId: string;
  readonly name: string;
  /** Configured share of the distributed savings (40 means 40%). */
  readonly percent: number;
  readonly balanceMinor: string;
  /** % × recommendation, in minor units of the summary currency. */
  readonly suggestedThisMonthMinor: string;
  /** Actually transferred this month, in minor units. */
  readonly transferredThisMonthMinor: string;
}

export interface SavingsSummaryView {
  /** Single-currency scope of the summary (workspace default). */
  readonly currency: string;
  /** User-configured savings goal (% of confirmed income). */
  readonly targetPercent: number;
  readonly accounts: readonly SavingsAccountView[];
  /** Plan accounts in other currencies — display-only note (S3). */
  readonly excludedAccounts: readonly {
    accountId: string;
    name: string;
    currency: string;
  }[];
  readonly recommendation: SavingsRecommendationView;
}

/**
 * `GET /api/v1/savings/summary` — auto-bootstraps the six savings
 * accounts + plan on first call, so the page just fetches it.
 */
export function fetchSavingsSummary(): Promise<SavingsSummaryView> {
  return request<SavingsSummaryView>("/savings/summary");
}

export interface SavingsPlanPatch {
  readonly targetPercent?: number;
  readonly percentages?: readonly {
    accountId: string;
    percent: number;
  }[];
}

export interface SavingsPlanView {
  readonly planId: string;
  readonly workspaceId: string;
  readonly targetPercent: number;
  readonly accounts: readonly {
    accountId: string;
    name: string;
    percent: number;
  }[];
}

/**
 * `PATCH /api/v1/savings/plan` — target % and/or a COMPLETE
 * re-allocation: the API rejects partial percent sets, so the page
 * always sends every plan account.
 */
export function patchSavingsPlan(
  input: SavingsPlanPatch,
): Promise<SavingsPlanView> {
  return request<SavingsPlanView>("/savings/plan", {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export interface DistributeSavingsInput {
  readonly sourceAccountId: string;
  /** Integer minor units of the source account's currency. */
  readonly amountMinor: number;
  readonly currency?: string;
  readonly businessDate?: string;
  readonly idempotencyKey?: string;
}

export interface DistributeSavingsView {
  readonly distributionId: string;
  readonly sourceAccountId: string;
  readonly currency: string;
  readonly businessDate: string;
  readonly amountMinor: string;
  readonly transfers: readonly {
    transactionId: string;
    destinationAccountId: string;
    amountMinor: string;
  }[];
}

/**
 * `POST /api/v1/savings/distribute` — mass transfer split across the
 * plan accounts by their configured percents (deterministic rounding
 * lives server-side). Answers 201 with the created transfer legs.
 */
export function distributeSavings(
  input: DistributeSavingsInput,
): Promise<DistributeSavingsView> {
  return request<DistributeSavingsView>("/savings/distribute", {
    method: "POST",
    body: JSON.stringify(input),
  });
}
