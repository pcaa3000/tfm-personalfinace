import type {
  BalanceQueryPort,
  Clock,
} from "../../ledger/index.js";
import { percentToUnits } from "../../savings/index.js";
import {
  CurrencyCode,
  DomainError,
  Money,
  ok,
  type DomainError as DomainErrorType,
  type Result,
  type WorkspaceId,
} from "../../shared-kernel/index.js";
import { localCalendarDateInTimezone } from "../../reports/index.js";
import { dayDiffUtc } from "../domain/forecast-engine.js";
import {
  CADENCE_STEP_DAYS,
  monthlyEquivalentMinor,
} from "../domain/cadence.js";
import {
  evaluateScenario,
  expectedMonthlyVariableMinor,
  SCENARIO_MAX_CUTS,
  SCENARIO_MAX_HORIZON_MONTHS,
  SCENARIO_MAX_INSTALLMENTS,
  SCENARIO_MAX_PLANS,
  type ScenarioCategoryCutInput,
  type ScenarioInstallmentPlanInput,
} from "../domain/scenario-engine.js";
import type { CategoryElasticity } from "../domain/category-elasticity.js";
import { resolveLookbackWindow, shiftCalendarMonths } from "../domain/lookback-window.js";
import type { DebtRepositoryPort } from "./ports/debt-repository.port.js";
import type { RecurringFlowsQueryPort } from "./ports/recurring-flows-query.port.js";
import type { GetElasticityUseCase } from "./get-elasticity.use-case.js";
import { DEFAULT_LOOKBACK_MONTHS } from "./get-recurring-flows.use-case.js";
import {
  groupFlowLines,
  toRecurringFlowsView,
} from "./recurring-flows.view.js";
import {
  toScenarioView,
  type ScenarioEvaluationView,
} from "./scenario.view.js";

/** One proposed installment purchase (S8: "buy in 6 vs 12"). */
export interface ScenarioInstallmentPlanCommand {
  readonly label: string;
  /** Total purchase amount as a decimal string (INV-DIN-02). */
  readonly amount: string;
  readonly installments: number;
  /** First installment month, YYYY-MM. */
  readonly startMonth: string;
}

/** One proposed per-category expense cut (S8: "restaurants −25%"). */
export interface ScenarioCategoryCutCommand {
  /** Elasticity category key (the T7 surface's `key` field). */
  readonly category: string;
  /** Requested cut percent (0,100], at most 2 decimals. */
  readonly percent: number;
  readonly durationMonths: number;
}

export interface EvaluateScenarioCommand {
  readonly workspaceId: WorkspaceId;
  readonly currency: string;
  /** Workspace timezone resolved server-side; never client input. */
  readonly timezone: string;
  /** Projection depth in months — 1..12, defaults to 6. */
  readonly horizonMonths?: number;
  readonly installments?: readonly ScenarioInstallmentPlanCommand[];
  readonly cuts?: readonly ScenarioCategoryCutCommand[];
}

export const DEFAULT_SCENARIO_HORIZON_MONTHS = 6;

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const PLAN_LABEL_MAX_LENGTH = 64;

/**
 * POST /insights/scenarios (analytics-insights T8, S8): evaluates a
 * counterfactual — the user-proposed changes (installment plans and
 * per-category cuts) against the deterministic month-by-month
 * projection of the workspace's own confirmed history. Pure read,
 * never a mutation (docs/04).
 *
 * Baseline resolution, all in this currency (INV-DIN-06):
 * - income/expense per month = fixed radar groups normalized to
 *   30-day equivalents + variable groups' expected monthly share
 *   (`Σsamples × 30 / windowDays`) — the deterministic analog of the
 *   T2 Monte Carlo inputs;
 * - declared-debt minimum installments (T6) are added as mandatory
 *   monthly outflows — a pessimistic-but-honest floor: if the user
 *   also logs them as ledger transactions they may appear inside the
 *   variable baseline too;
 * - the emergency floor = one month of fixed essential expenses
 *   (T6 convention) — the savings balances are already inside the
 *   start balance, so the breach test compares against the raw target.
 *
 * The projection starts at the first COMPLETE future month — the
 * running month is excluded, like the elasticity window. Cuts are
 * clamped to each category's T7 elasticity ceiling (never rejected —
 * the clamp is surfaced honestly); a category absent from the
 * elasticity surface has no evidence to price a cut and IS rejected
 * (SCENARIO_CATEGORY_UNKNOWN).
 */
export class EvaluateScenarioUseCase {
  constructor(
    private readonly flowsQuery: RecurringFlowsQueryPort,
    private readonly elasticity: Pick<GetElasticityUseCase, "execute">,
    private readonly balanceQuery: BalanceQueryPort,
    private readonly debts: DebtRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async execute(
    command: EvaluateScenarioCommand,
  ): Promise<Result<ScenarioEvaluationView, DomainErrorType>> {
    const currency = CurrencyCode.create(command.currency);
    if (!currency.ok) {
      return currency;
    }
    const code = currency.value.code;

    const horizonMonths =
      command.horizonMonths ?? DEFAULT_SCENARIO_HORIZON_MONTHS;
    if (
      !Number.isInteger(horizonMonths) ||
      horizonMonths < 1 ||
      horizonMonths > SCENARIO_MAX_HORIZON_MONTHS
    ) {
      return {
        ok: false,
        error: new DomainError(
          "SCENARIO_HORIZON_INVALID",
          `horizonMonths must be an integer between 1 and ${SCENARIO_MAX_HORIZON_MONTHS}`,
        ),
      };
    }

    const commands = command.installments ?? [];
    if (commands.length > SCENARIO_MAX_PLANS) {
      return {
        ok: false,
        error: new DomainError(
          "SCENARIO_PLANS_LIMIT",
          `At most ${SCENARIO_MAX_PLANS} installment plans per scenario`,
        ),
      };
    }
    const cutCommands = command.cuts ?? [];
    if (cutCommands.length > SCENARIO_MAX_CUTS) {
      return {
        ok: false,
        error: new DomainError(
          "SCENARIO_CUTS_LIMIT",
          `At most ${SCENARIO_MAX_CUTS} category cuts per scenario`,
        ),
      };
    }

    const plans: ScenarioInstallmentPlanInput[] = [];
    for (const plan of commands) {
      const label = plan.label.trim();
      if (label.length === 0 || label.length > PLAN_LABEL_MAX_LENGTH) {
        return {
          ok: false,
          error: new DomainError(
            "SCENARIO_LABEL_INVALID",
            `Plan label must be 1..${PLAN_LABEL_MAX_LENGTH} characters`,
          ),
        };
      }
      const amount = Money.create(plan.amount, code);
      if (!amount.ok) {
        return amount;
      }
      if (amount.value.minorUnits <= 0n) {
        return {
          ok: false,
          error: new DomainError(
            "SCENARIO_AMOUNT_NOT_POSITIVE",
            "Installment plan amount must be greater than zero",
          ),
        };
      }
      if (
        !Number.isInteger(plan.installments) ||
        plan.installments < 1 ||
        plan.installments > SCENARIO_MAX_INSTALLMENTS
      ) {
        return {
          ok: false,
          error: new DomainError(
            "SCENARIO_INSTALLMENTS_INVALID",
            `installments must be an integer between 1 and ${SCENARIO_MAX_INSTALLMENTS}`,
          ),
        };
      }
      if (!MONTH_RE.test(plan.startMonth)) {
        return {
          ok: false,
          error: new DomainError(
            "SCENARIO_MONTH_INVALID",
            `startMonth must be a calendar month YYYY-MM, got: ${JSON.stringify(plan.startMonth)}`,
          ),
        };
      }
      plans.push({
        label,
        amountMinor: amount.value.minorUnits,
        installments: plan.installments,
        startMonth: plan.startMonth,
      });
    }

    const window = resolveLookbackWindow(
      this.clock.now(),
      command.timezone,
      DEFAULT_LOOKBACK_MONTHS,
    );
    if (!window.ok) {
      return window;
    }

    const [lines, elasticityResult, totals, allDebts] = await Promise.all(
      [
        this.flowsQuery.confirmedFlowLines(
          command.workspaceId,
          code,
          window.value.from,
          window.value.to,
        ),
        this.elasticity.execute({
          workspaceId: command.workspaceId,
          currency: code,
          timezone: command.timezone,
        }),
        this.balanceQuery.sumByCurrency(command.workspaceId),
        this.debts.list(command.workspaceId),
      ],
    );
    if (!elasticityResult.ok) {
      return elasticityResult;
    }

    // Baseline resolution: fixed groups → 30-day equivalents; variable
    // groups → expected monthly share of their own confirmed amounts.
    const radar = toRecurringFlowsView(
      code,
      window.value,
      DEFAULT_LOOKBACK_MONTHS,
      lines,
    );
    const samplesByKey = new Map<string, bigint>(
      groupFlowLines(lines).map((group) => [
        `${group.kind}:${group.key}`,
        group.amountsMinor.reduce((sum, amount) => sum + amount, 0n),
      ]),
    );
    const windowDays = dayDiffUtc(window.value.from, window.value.to) + 1;

    let monthlyIncomeMinor = 0n;
    let monthlyExpenseMinor = 0n;
    let floorTargetMinor = 0n;
    for (const group of radar.groups) {
      const typical = Money.create(group.typicalAmount, code);
      if (!typical.ok) {
        return typical;
      }
      const monthly =
        group.classification === "fixed" &&
        group.cadence !== "irregular"
          ? monthlyEquivalentMinor(
              typical.value.minorUnits,
              CADENCE_STEP_DAYS[group.cadence],
            )
          : expectedMonthlyVariableMinor(
              [samplesByKey.get(`${group.kind}:${group.key}`) ?? 0n],
              windowDays,
            );
      if (group.kind === "income") {
        monthlyIncomeMinor += monthly;
      } else {
        monthlyExpenseMinor += monthly;
        if (group.classification === "fixed") {
          floorTargetMinor += monthly;
        }
      }
    }

    const row = totals.find((item) => item.currency === code);
    const startBalanceMinor = row
      ? row.initialBalanceMinor + row.incomeMinor - row.expenseMinor
      : 0n;

    // Declared minimum installments (T6) are mandatory monthly
    // outflows — filtered to this currency (INV-DIN-06).
    let monthlyDebtMinimumMinor = 0n;
    for (const debt of allDebts) {
      if (debt.balance.currency.code !== code) {
        continue;
      }
      monthlyDebtMinimumMinor += debt.minInstallment.minorUnits;
    }

    // Cuts are priced against the T7 elasticity surface: unknown
    // category → reject (no evidence); known → clamp to its ceiling.
    const elasticityByCategory = new Map(
      elasticityResult.value.categories.map((category) => [
        category.key,
        category,
      ]),
    );
    const elasticityKindByCategory = new Map<string, CategoryElasticity>(
      elasticityResult.value.categories.map((category) => [
        category.key,
        category.elasticity,
      ]),
    );
    const cuts: ScenarioCategoryCutInput[] = [];
    for (const cut of cutCommands) {
      const category = elasticityByCategory.get(cut.category);
      if (!category) {
        return {
          ok: false,
          error: new DomainError(
            "SCENARIO_CATEGORY_UNKNOWN",
            `No elasticity data for category ${JSON.stringify(cut.category)}`,
          ),
        };
      }
      const percentUnits = percentToUnits(cut.percent);
      if (!percentUnits.ok) {
        return percentUnits;
      }
      if (percentUnits.value <= 0) {
        return {
          ok: false,
          error: new DomainError(
            "SCENARIO_PERCENT_INVALID",
            "Cut percent must be greater than zero",
          ),
        };
      }
      if (
        !Number.isInteger(cut.durationMonths) ||
        cut.durationMonths < 1 ||
        cut.durationMonths > SCENARIO_MAX_HORIZON_MONTHS
      ) {
        return {
          ok: false,
          error: new DomainError(
            "SCENARIO_DURATION_INVALID",
            `durationMonths must be an integer between 1 and ${SCENARIO_MAX_HORIZON_MONTHS}`,
          ),
        };
      }
      const typical = Money.create(category.typicalMonth, code);
      const ceiling = Money.create(category.suggestedCutCeiling, code);
      if (!typical.ok) {
        return typical;
      }
      if (!ceiling.ok) {
        return ceiling;
      }
      cuts.push({
        category: category.key,
        label: category.label,
        percentUnits: percentUnits.value,
        durationMonths: cut.durationMonths,
        typicalMonthMinor: typical.value.minorUnits,
        cutCeilingMinor: ceiling.value.minorUnits,
      });
    }

    // The projection covers complete FUTURE months — the running month
    // never enters the scenario (same policy as the elasticity window).
    const today = localCalendarDateInTimezone(
      this.clock.now(),
      command.timezone,
    );
    const startMonth = shiftCalendarMonths(`${today.slice(0, 7)}-01`, 1).slice(
      0,
      7,
    );

    const result = evaluateScenario({
      startMonth,
      horizonMonths,
      startBalanceMinor,
      monthlyIncomeMinor,
      monthlyExpenseMinor,
      monthlyDebtMinimumMinor,
      floorTargetMinor,
      plans,
      cuts,
    });

    return ok(
      toScenarioView({
        currency: code,
        window: window.value,
        lookbackMonths: DEFAULT_LOOKBACK_MONTHS,
        elasticityByCategory: elasticityKindByCategory,
        result,
      }),
    );
  }
}
