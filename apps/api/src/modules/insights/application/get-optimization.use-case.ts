import {
  CurrencyCode,
  Money,
  WorkspaceId,
  ok,
  type DomainError,
  type Result,
} from "../../shared-kernel/index.js";
import type { Clock } from "../../ledger/index.js";
import {
  localCalendarDateInTimezone,
  type GetAvoidableExpensesUseCase,
} from "../../reports/index.js";
import type {
  GoalRepositoryPort,
  SavingsActivityPort,
} from "../../savings/index.js";
import { dayDiffUtc } from "../domain/forecast-engine.js";
import {
  optimizeSavingsSurplus,
  type OptimizerDebtInput,
  type OptimizerGoalInput,
} from "../domain/debt-optimizer.js";
import type { DebtRepositoryPort } from "./ports/debt-repository.port.js";
import type { DebtAccountListerPort } from "./ports/debt-account-directory.port.js";
import type { GetRecurringFlowsUseCase } from "./get-recurring-flows.use-case.js";
import type { RecurringFlowCadence } from "./recurring-flows.view.js";
import {
  toOptimizationView,
  type OptimizationGoalLine,
  type OptimizationView,
} from "./optimization.view.js";

export interface GetOptimizationCommand {
  readonly workspaceId: WorkspaceId;
  readonly currency: string;
  /** Workspace timezone resolved server-side; never client input. */
  readonly timezone: string;
}

/**
 * Day-step per radar cadence band used to normalize a fixed expense to
 * a 30-day month — the same deterministic day-steps the forecast
 * engine uses (monthly=30d, quarterly=91d).
 */
const CADENCE_STEP_DAYS: Readonly<
  Record<Exclude<RecurringFlowCadence, "irregular">, number>
> = {
  weekly: 7,
  biweekly: 14,
  monthly: 30,
  quarterly: 91,
};

/**
 * Monthly-equivalent of a fixed expense group's typical amount:
 * `amount × 30 / cadenceDays`, half-up. A weekly 70.00 habit counts as
 * 300.00 of monthly essential spend, a quarterly charge as ~1/3.
 */
function monthlyEquivalentMinor(
  typicalMinor: bigint,
  cadence: RecurringFlowCadence,
): bigint {
  const stepDays = BigInt(
    cadence === "irregular" ? 30 : CADENCE_STEP_DAYS[cadence],
  );
  return (typicalMinor * 30n + stepDays / 2n) / stepDays;
}

/**
 * GET /insights/optimize (analytics-insights T6, S6): reallocates the
 * recovered savings across the emergency floor plus the declared debts
 * (avalanche, minimums already covered) — or, without debts, across
 * the floor plus the T9 goals (earliest-deadline-first); with neither,
 * the recoverable figure comes back with an honest
 * `nothing_to_optimize` state — never an empty recommendation.
 *
 * Input traceability, per the spec:
 * - recoverable amount = `potentialSavings` of the avoidable-expenses
 *   report over the RUNNING month (provisional 30-day window);
 * - emergency floor = one month of fixed essential expenses — every
 *   fixed expense radar group normalized to a 30-day month — net of
 *   the current `kind="savings"` account balances (`need ≥ 0`);
 * - debts = this module's declared registry, goals = the savings
 *   module's anchored goals; both filtered to the request currency —
 *   per-currency only, no FX (INV-DIN-06).
 */
export class GetOptimizationUseCase {
  constructor(
    private readonly avoidableExpenses: Pick<
      GetAvoidableExpensesUseCase,
      "execute"
    >,
    private readonly recurringFlows: Pick<
      GetRecurringFlowsUseCase,
      "execute"
    >,
    private readonly debts: DebtRepositoryPort,
    private readonly goals: GoalRepositoryPort,
    private readonly accounts: DebtAccountListerPort,
    private readonly activity: SavingsActivityPort,
    private readonly clock: Clock,
  ) {}

  async execute(
    command: GetOptimizationCommand,
  ): Promise<Result<OptimizationView, DomainError>> {
    const currency = CurrencyCode.create(command.currency);
    if (!currency.ok) {
      return currency;
    }
    const code = currency.value.code;

    const today = localCalendarDateInTimezone(
      this.clock.now(),
      command.timezone,
    );
    const [year, month] = today.split("-").map(Number) as [number, number];

    const [avoidable, radar] = await Promise.all([
      this.avoidableExpenses.execute({
        workspaceId: command.workspaceId,
        currency: code,
        year,
        month,
        timezone: command.timezone,
      }),
      this.recurringFlows.execute({
        workspaceId: command.workspaceId,
        currency: code,
        timezone: command.timezone,
      }),
    ]);
    if (!avoidable.ok) {
      return avoidable;
    }
    if (!radar.ok) {
      return radar;
    }
    const recoverable = Money.create(
      avoidable.value.potentialSavings,
      code,
    );
    if (!recoverable.ok) {
      return recoverable;
    }

    // Emergency floor = one month of fixed essential expenses, each
    // group normalized to its cadence's monthly equivalent.
    let floorTargetMinor = 0n;
    for (const group of radar.value.groups) {
      if (group.kind !== "expense" || group.classification !== "fixed") {
        continue;
      }
      const typical = Money.create(group.typicalAmount, code);
      if (!typical.ok) {
        return typical;
      }
      floorTargetMinor += monthlyEquivalentMinor(
        typical.value.minorUnits,
        group.cadence,
      );
    }

    const accounts = await this.accounts.execute(command.workspaceId);
    // Per-currency only (INV-DIN-06): savings balances in other
    // currencies must not net against this currency's floor target.
    const savingsIds = accounts
      .filter(
        (account) =>
          account.kind === "savings" && account.currency === code,
      )
      .map((account) => account.id);
    const balances = await this.activity.accountBalancesMinor(
      command.workspaceId,
      savingsIds,
    );
    let savingsBalanceMinor = 0n;
    for (const id of savingsIds) {
      savingsBalanceMinor += balances.get(id) ?? 0n;
    }
    const floorNeedMinor =
      floorTargetMinor > savingsBalanceMinor
        ? floorTargetMinor - savingsBalanceMinor
        : 0n;

    const [allDebts, allGoals] = await Promise.all([
      this.debts.list(command.workspaceId),
      this.goals.list(command.workspaceId),
    ]);
    // Per-currency only (INV-DIN-06): foreign-currency debts and goals
    // simply don't enter this plan.
    const debts = allDebts.filter(
      (debt) => debt.balance.currency.code === code,
    );
    const goals = allGoals
      .filter((goal) => goal.targetAmount.currency.code === code)
      .map<{
        goal: (typeof allGoals)[number];
        progressMinor: bigint;
        gapMinor: bigint;
        daysToDeadline: number | null;
      }>((goal) => {
        // The anchor invariant guarantees a savings account; a stale
        // (archived) anchor degrades to zero progress, never a crash.
        const progressMinor = balances.get(goal.accountId) ?? 0n;
        const gapMinor =
          goal.targetAmount.minorUnits > progressMinor
            ? goal.targetAmount.minorUnits - progressMinor
            : 0n;
        return {
          goal,
          progressMinor,
          gapMinor,
          daysToDeadline:
            goal.deadline === null
              ? null
              : dayDiffUtc(today, goal.deadline),
        };
      });

    const plan = optimizeSavingsSurplus({
      surplusMinor: recoverable.value.minorUnits,
      floorNeedMinor,
      debts: debts.map<OptimizerDebtInput>((debt) => ({
        id: debt.id,
        balanceMinor: debt.balance.minorUnits,
        annualRatePercentUnits: debt.annualRatePercentUnits,
        minInstallmentMinor: debt.minInstallment.minorUnits,
      })),
      goals: goals.map<OptimizerGoalInput>(({ goal, gapMinor, daysToDeadline }) => ({
        id: goal.id,
        gapMinor,
        daysToDeadline,
      })),
    });

    return ok(
      toOptimizationView({
        currency: code,
        period: avoidable.value.period,
        recoverableMinor: recoverable.value.minorUnits,
        floorTargetMinor,
        savingsBalanceMinor,
        floorNeedMinor,
        debts,
        goals: goals.map<OptimizationGoalLine>(
          ({ goal, progressMinor, gapMinor, daysToDeadline }) => ({
            id: goal.id,
            name: goal.name,
            currency: goal.targetAmount.currency.code,
            target: goal.targetAmount.toDecimalString(),
            progressMinor,
            gapMinor,
            deadline: goal.deadline,
            daysToDeadline,
          }),
        ),
        plan,
      }),
    );
  }
}
