/**
 * Surplus allocation engine (analytics-insights T6, S6) — domain-pure:
 * same input, same output, no I/O, no clock. Every figure is bigint
 * minor units; percent rates are the shared 0.01-unit scale.
 *
 * Formulation (documented MVP bound): the recovered-savings surplus is
 * EXTRA money on top of the regular budget, so every minimum
 * installment is already covered — debt i's headroom for an extra
 * principal payment this period is `max(0, balance − minInstallment)`.
 * Within the period each minor unit of extra payment on debt i avoids
 * interest at marginal rate r_i, independent of the other debts (the
 * interest-saving objective is linear in the allocations and the only
 * constraints are the per-debt headroom caps and the total surplus).
 * A linear objective over a bounded box is maximized at a corner
 * solution — the corner that saturates the highest marginal rate first.
 * That is exactly the avalanche order below; a multi-period model only
 * strengthens the same ordering (an exchange argument: moving one unit
 * from a lower-rate to a higher-rate debt never increases the interest
 * paid, and strictly decreases it while both debts still owe principal).
 *
 * The liquidity floor is a hard priority, not a competing objective:
 * `reserve = min(surplus, floorNeed)` is filled before any debt — no
 * recommendation ever trades emergency liquidity for interest.
 *
 * No-debt fallback (L4/L5): the feasible set collapses to the floor
 * plus goals; earliest-deadline-first maximizes the count of goals
 * fully funded by their deadline (EDF optimality for completion
 * counts), undated goals last — a deadline never loses to an
 * open-ended goal. With neither debts nor goals the plan reports
 * `mode: "empty"` — the honest "nothing to optimize" signal.
 */

/** Monthly interest denominator: 12 periods × 10 000 percent-units. */
const MONTHLY_INTEREST_DENOMINATOR = 120_000n;
const MONTHLY_INTEREST_HALF = 60_000n;

export interface OptimizerDebtInput {
  readonly id: string;
  readonly balanceMinor: bigint;
  readonly annualRatePercentUnits: number;
  readonly minInstallmentMinor: bigint;
}

export interface OptimizerGoalInput {
  readonly id: string;
  /** Unfunded distance to the target (target − progress), > 0 funds. */
  readonly gapMinor: bigint;
  /** Calendar days until the deadline; null = open-ended goal. */
  readonly daysToDeadline: number | null;
}

export interface OptimizeSurplusInput {
  /** Recovered-savings amount available for reallocation. */
  readonly surplusMinor: bigint;
  /** Net emergency-floor need (target − savings liquidity, ≥ 0). */
  readonly floorNeedMinor: bigint;
  readonly debts: readonly OptimizerDebtInput[];
  readonly goals: readonly OptimizerGoalInput[];
}

export interface DebtAllocationResult {
  readonly debtId: string;
  readonly amountMinor: bigint;
  readonly annualRatePercentUnits: number;
  /** Outstanding principal after the installment AND this extra payment. */
  readonly remainingBalanceMinor: bigint;
  /** One month of interest avoided by this extra payment (half-up). */
  readonly monthlyInterestAvoidedMinor: bigint;
}

export interface GoalAllocationResult {
  readonly goalId: string;
  readonly amountMinor: bigint;
  readonly gapAfterMinor: bigint;
  readonly funded: boolean;
  readonly daysToDeadline: number | null;
}

export interface OptimizationPlan {
  /** debts → avalanche; goals → deadline order; empty → nothing to do. */
  readonly mode: "debts" | "goals" | "empty";
  readonly surplusMinor: bigint;
  readonly floorNeedMinor: bigint;
  readonly reserveMinor: bigint;
  /** reserve + every allocation. */
  readonly allocatedMinor: bigint;
  /** Surplus no bucket could absorb — reported honestly, never hidden. */
  readonly unallocatedMinor: bigint;
  readonly monthlyInterestAvoidedMinor: bigint;
  readonly debtAllocations: readonly DebtAllocationResult[];
  readonly goalAllocations: readonly GoalAllocationResult[];
}

/** Half-up quotient: monthly interest avoided by `amount` at `units`. */
function monthlyInterestAvoided(amountMinor: bigint, units: number): bigint {
  return (
    (amountMinor * BigInt(units) + MONTHLY_INTEREST_HALF) /
    MONTHLY_INTEREST_DENOMINATOR
  );
}

/**
 * Runs the surplus allocation (S6). Throws on negative inputs — a
 * caller-side contract violation, never a user error (same convention
 * as the forecast engine).
 */
export function optimizeSavingsSurplus(
  input: OptimizeSurplusInput,
): OptimizationPlan {
  if (input.surplusMinor < 0n || input.floorNeedMinor < 0n) {
    throw new Error("surplusMinor and floorNeedMinor must be >= 0");
  }

  const mode =
    input.debts.length > 0
      ? "debts"
      : input.goals.length > 0
        ? "goals"
        : "empty";

  if (mode === "empty") {
    return {
      mode,
      surplusMinor: input.surplusMinor,
      floorNeedMinor: input.floorNeedMinor,
      reserveMinor: 0n,
      allocatedMinor: 0n,
      unallocatedMinor: input.surplusMinor,
      monthlyInterestAvoidedMinor: 0n,
      debtAllocations: [],
      goalAllocations: [],
    };
  }

  const reserveMinor =
    input.surplusMinor < input.floorNeedMinor
      ? input.surplusMinor
      : input.floorNeedMinor;
  let remaining = input.surplusMinor - reserveMinor;

  const debtAllocations: DebtAllocationResult[] = [];
  const goalAllocations: GoalAllocationResult[] = [];
  let monthlyInterestAvoidedMinor = 0n;

  if (mode === "debts") {
    const ordered = [...input.debts].sort((a, b) => {
      if (a.annualRatePercentUnits !== b.annualRatePercentUnits) {
        return b.annualRatePercentUnits - a.annualRatePercentUnits;
      }
      return a.id.localeCompare(b.id);
    });
    for (const debt of ordered) {
      if (remaining <= 0n) {
        break;
      }
      const headroom = debt.balanceMinor - debt.minInstallmentMinor;
      if (headroom <= 0n) {
        // Retired by its own minimum installment — no extra payment.
        continue;
      }
      const amount = remaining < headroom ? remaining : headroom;
      const avoided = monthlyInterestAvoided(
        amount,
        debt.annualRatePercentUnits,
      );
      debtAllocations.push({
        debtId: debt.id,
        amountMinor: amount,
        annualRatePercentUnits: debt.annualRatePercentUnits,
        remainingBalanceMinor: headroom - amount,
        monthlyInterestAvoidedMinor: avoided,
      });
      monthlyInterestAvoidedMinor += avoided;
      remaining -= amount;
    }
  } else {
    const MAX_DAYS = Number.MAX_SAFE_INTEGER;
    const ordered = [...input.goals].sort((a, b) => {
      const daysA = a.daysToDeadline ?? MAX_DAYS;
      const daysB = b.daysToDeadline ?? MAX_DAYS;
      if (daysA !== daysB) {
        return daysA - daysB;
      }
      return a.id.localeCompare(b.id);
    });
    for (const goal of ordered) {
      if (remaining <= 0n) {
        break;
      }
      if (goal.gapMinor <= 0n) {
        continue;
      }
      const amount = remaining < goal.gapMinor ? remaining : goal.gapMinor;
      const gapAfter = goal.gapMinor - amount;
      goalAllocations.push({
        goalId: goal.id,
        amountMinor: amount,
        gapAfterMinor: gapAfter,
        funded: gapAfter === 0n,
        daysToDeadline: goal.daysToDeadline,
      });
      remaining -= amount;
    }
  }

  return {
    mode,
    surplusMinor: input.surplusMinor,
    floorNeedMinor: input.floorNeedMinor,
    reserveMinor,
    allocatedMinor: input.surplusMinor - remaining,
    unallocatedMinor: remaining,
    monthlyInterestAvoidedMinor,
    debtAllocations,
    goalAllocations,
  };
}
