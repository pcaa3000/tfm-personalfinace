import type { ReportPeriod } from "../../reports/index.js";
import type { Debt } from "../domain/debt.js";
import type { OptimizationPlan } from "../domain/debt-optimizer.js";
import {
  formatPercentUnits,
  toDecimalString,
} from "./debt.view.js";

/** Declared debt as the solver saw it (S6 traceability). */
export interface OptimizationDebtInputView {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  readonly currency: string;
  readonly balance: string;
  readonly annualRatePercent: string;
  readonly minInstallment: string;
  /** max(0, balance − minInstallment) — this period's allocation cap. */
  readonly headroom: string;
}

export interface OptimizationGoalInputView {
  readonly id: string;
  readonly name: string;
  readonly currency: string;
  readonly target: string;
  /** Anchored savings-account balance. */
  readonly progress: string;
  /** max(0, target − progress). */
  readonly gap: string;
  readonly deadline: string | null;
  /** Calendar days until the deadline (negative = overdue); null = open. */
  readonly daysToDeadline: number | null;
}

export interface OptimizationDebtAllocationView {
  readonly debtId: string;
  readonly name: string;
  readonly amount: string;
  readonly annualRatePercent: string;
  /** Balance left after the installment plus this extra payment. */
  readonly remainingBalance: string;
  /** One month of interest avoided by this payment (decimal string). */
  readonly monthlyInterestAvoided: string;
}

export interface OptimizationGoalAllocationView {
  readonly goalId: string;
  readonly name: string;
  readonly amount: string;
  readonly gapAfter: string;
  readonly funded: boolean;
  readonly daysToDeadline: number | null;
}

/**
 * The optimizer output with full input traceability (S6): every figure
 * the solver consumed is echoed so the T5 LLM layer — or the user —
 * can narrate the plan without redoing arithmetic.
 */
export interface OptimizationView {
  readonly currency: string;
  /** "nothing_to_optimize" only when no debts AND no goals exist (L4/L5). */
  readonly state: "optimized" | "nothing_to_optimize";
  readonly inputs: {
    /** Recovered savings = avoidable-expenses potential savings. */
    readonly recoverableAmount: string;
    readonly period: ReportPeriod;
    readonly emergencyFloor: {
      /** One month of fixed essential expenses (cadence-normalized). */
      readonly target: string;
      /** Current balance of every `kind="savings"` account. */
      readonly savingsBalance: string;
      /** max(0, target − savingsBalance) — what the reserve must top up. */
      readonly need: string;
    };
    readonly debts: readonly OptimizationDebtInputView[];
    readonly goals: readonly OptimizationGoalInputView[];
  };
  /** Liquidity bucket — funded before any debt or goal allocation. */
  readonly reserve: { readonly amount: string };
  readonly debtAllocations: readonly OptimizationDebtAllocationView[];
  readonly goalAllocations: readonly OptimizationGoalAllocationView[];
  /** Surplus no bucket could absorb — never hidden. */
  readonly unallocated: string;
  /** One month of interest avoided across every allocation. */
  readonly monthlyInterestAvoided: string;
}

export interface OptimizationGoalLine {
  readonly id: string;
  readonly name: string;
  readonly currency: string;
  readonly target: string;
  readonly progressMinor: bigint;
  readonly gapMinor: bigint;
  readonly deadline: string | null;
  readonly daysToDeadline: number | null;
}

export function toOptimizationView(args: {
  readonly currency: string;
  readonly period: ReportPeriod;
  readonly recoverableMinor: bigint;
  readonly floorTargetMinor: bigint;
  readonly savingsBalanceMinor: bigint;
  readonly floorNeedMinor: bigint;
  readonly debts: readonly Debt[];
  readonly goals: readonly OptimizationGoalLine[];
  readonly plan: OptimizationPlan;
}): OptimizationView {
  const code = args.currency;
  const dec = (minor: bigint) => toDecimalString(minor, code);

  const debtNames = new Map(args.debts.map((d) => [d.id, d.name]));
  const debtRates = new Map(
    args.debts.map((d) => [d.id, d.annualRatePercentUnits]),
  );
  const goalNames = new Map(args.goals.map((g) => [g.id, g.name]));

  return {
    currency: code,
    state: args.plan.mode === "empty" ? "nothing_to_optimize" : "optimized",
    inputs: {
      recoverableAmount: dec(args.recoverableMinor),
      period: args.period,
      emergencyFloor: {
        target: dec(args.floorTargetMinor),
        savingsBalance: dec(args.savingsBalanceMinor),
        need: dec(args.floorNeedMinor),
      },
      debts: args.debts.map((debt) => {
        const headroom =
          debt.balance.minorUnits - debt.minInstallment.minorUnits;
        return {
          id: debt.id,
          name: debt.name,
          kind: debt.kind,
          currency: debt.balance.currency.code,
          balance: debt.balance.toDecimalString(),
          annualRatePercent: formatPercentUnits(
            debt.annualRatePercentUnits,
          ),
          minInstallment: debt.minInstallment.toDecimalString(),
          headroom: dec(headroom > 0n ? headroom : 0n),
        };
      }),
      goals: args.goals.map((goal) => ({
        id: goal.id,
        name: goal.name,
        currency: goal.currency,
        target: goal.target,
        progress: dec(goal.progressMinor),
        gap: dec(goal.gapMinor),
        deadline: goal.deadline,
        daysToDeadline: goal.daysToDeadline,
      })),
    },
    reserve: { amount: dec(args.plan.reserveMinor) },
    debtAllocations: args.plan.debtAllocations.map((allocation) => ({
      debtId: allocation.debtId,
      name: debtNames.get(allocation.debtId) ?? "",
      amount: dec(allocation.amountMinor),
      annualRatePercent: formatPercentUnits(
        debtRates.get(allocation.debtId) ??
          allocation.annualRatePercentUnits,
      ),
      remainingBalance: dec(allocation.remainingBalanceMinor),
      monthlyInterestAvoided: dec(allocation.monthlyInterestAvoidedMinor),
    })),
    goalAllocations: args.plan.goalAllocations.map((allocation) => ({
      goalId: allocation.goalId,
      name: goalNames.get(allocation.goalId) ?? "",
      amount: dec(allocation.amountMinor),
      gapAfter: dec(allocation.gapAfterMinor),
      funded: allocation.funded,
      daysToDeadline: allocation.daysToDeadline,
    })),
    unallocated: dec(args.plan.unallocatedMinor),
    monthlyInterestAvoided: dec(args.plan.monthlyInterestAvoidedMinor),
  };
}
