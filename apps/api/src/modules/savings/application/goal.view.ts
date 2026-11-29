import { Money } from "../../shared-kernel/index.js";
import type { Goal } from "../domain/goal.js";

/**
 * API view of a goal (analytics-insights T9, S6): money crosses the
 * boundary as decimal strings, never floats — `progress` is the anchored
 * account's current balance, `remaining` the distance to the target
 * (negative when the balance overshoots it).
 */
export interface GoalView {
  readonly id: string;
  readonly name: string;
  readonly accountId: string;
  readonly accountName: string;
  readonly currency: string;
  /** Decimal string of the goal's currency (e.g. "2000.00"). */
  readonly target: string;
  /** ISO day "YYYY-MM-DD" or null when the goal is open-ended. */
  readonly deadline: string | null;
  /** Anchored account balance as a decimal string. */
  readonly progress: string;
  /** target − progress, decimal string (negative when overshot). */
  readonly remaining: string;
  /** progress/target × 100, rounded to 2 decimals (display only). */
  readonly progressPercent: number;
  /** True when the account balance reached the target. */
  readonly reached: boolean;
}

export function toGoalView(
  goal: Goal,
  accountName: string,
  progressMinor: bigint,
): GoalView {
  const currency = goal.targetAmount.currency.code;
  const targetMinor = goal.targetAmount.minorUnits;
  const progress = Money.fromMinorUnits(progressMinor, currency);
  const remaining = Money.fromMinorUnits(targetMinor - progressMinor, currency);
  const progressPercent =
    Number((progressMinor * 10_000n) / targetMinor) / 100;
  return {
    id: goal.id,
    name: goal.name,
    accountId: goal.accountId,
    accountName,
    currency,
    target: goal.targetAmount.toDecimalString(),
    deadline: goal.deadline,
    progress: progress.ok ? progress.value.toDecimalString() : "0",
    remaining: remaining.ok ? remaining.value.toDecimalString() : "0",
    progressPercent,
    reached: progressMinor >= targetMinor,
  };
}
