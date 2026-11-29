import type { Clock } from "../../ledger/index.js";
import {
  resolveCompletedMonthsWindow,
  toRecurringFlowsView,
} from "../../insights/index.js";
import {
  CurrencyCode,
  Money,
  ok,
  type DomainError,
  type Result,
  type WorkspaceId,
} from "../../shared-kernel/index.js";
import {
  composeBudgetProjection,
  type ProjectionCategoryMonth,
  type ProjectionFixedFlow,
} from "../domain/budget-projection.js";
import {
  toBudgetProjectionView,
  type BudgetProjectionView,
} from "./budget-projection.view.js";
import type { ProjectionCategoryTotalsPort } from "./ports/projection-category-totals.port.js";
import type { ProjectionFlowLinesPort } from "./ports/projection-flow-lines.port.js";

export interface GetBudgetProjectionCommand {
  readonly workspaceId: WorkspaceId;
  readonly currency: string;
  /** Workspace timezone resolved server-side; never client input. */
  readonly timezone: string;
  /** Requested window depth in completed months; clamped to [3, 12]. */
  readonly months?: number;
}

/** Default projection window (projected-budget T3, S2): 6 completed months. */
export const DEFAULT_PROJECTION_MONTHS = 6;
/** Documented window bounds (S2): narrower/wider requests are clamped. */
export const MIN_PROJECTION_MONTHS = 3;
export const MAX_PROJECTION_MONTHS = 12;

/**
 * Modal category of a flow group: the most frequent non-null category
 * across its charges; ties break on the smaller id for determinism.
 * Null when every charge is uncategorized.
 */
function modalCategoryOf(
  transactionIds: readonly string[],
  categoryByTransaction: Map<string, string | null>,
): string | null {
  const counts = new Map<string, number>();
  for (const id of transactionIds) {
    const categoryId = categoryByTransaction.get(id) ?? null;
    if (categoryId === null) continue;
    counts.set(categoryId, (counts.get(categoryId) ?? 0) + 1);
  }
  let best: string | null = null;
  let bestCount = 0;
  for (const categoryId of [...counts.keys()].sort()) {
    const count = counts.get(categoryId) ?? 0;
    if (count > bestCount) {
      best = categoryId;
      bestCount = count;
    }
  }
  return best;
}

/**
 * The statistical budget projection (projected-budget T3 — S2/S7,
 * INV-PRB-06..10): a read-only composition over the insights detection
 * machinery. The window is the last N COMPLETED calendar months
 * (resolveCompletedMonthsWindow — the running month never participates,
 * INV-PRB-06); only confirmed income/expense lines enter through the
 * ports. Nothing is ever persisted (INV-PRB-10).
 *
 * Income variable aggregation (S5 — documented decision): the
 * split-aware totals port covers expenses only, so variable income is
 * aggregated here from the head category of each income line. Income
 * is rarely split (splitting is an expense-attribution feature), so the
 * head-line attribution is honest for income; the limitation is
 * documented in odd/tasks/projected-budget.md L4.
 */
export class GetBudgetProjectionUseCase {
  constructor(
    private readonly flowLines: ProjectionFlowLinesPort,
    private readonly categoryTotals: ProjectionCategoryTotalsPort,
    private readonly clock: Clock,
  ) {}

  async execute(
    command: GetBudgetProjectionCommand,
  ): Promise<Result<BudgetProjectionView, DomainError>> {
    const currency = CurrencyCode.create(command.currency);
    if (!currency.ok) {
      return currency;
    }

    const requested = command.months ?? DEFAULT_PROJECTION_MONTHS;
    const months = Math.min(
      MAX_PROJECTION_MONTHS,
      Math.max(MIN_PROJECTION_MONTHS, requested),
    );

    const window = resolveCompletedMonthsWindow(
      this.clock.now(),
      command.timezone,
      months,
    );
    if (!window.ok) {
      return window;
    }

    const [lines, expenseTotals] = await Promise.all([
      this.flowLines.confirmedFlowLines(
        command.workspaceId,
        currency.value.code,
        window.value.from,
        window.value.to,
      ),
      this.categoryTotals.expenseTotalsPerCategoryMonth(
        command.workspaceId,
        currency.value.code,
        window.value.from,
        window.value.to,
      ),
    ]);

    // Reuse the liquidity-radar detection verbatim (never re-implemented):
    // fixed/variable classification, cadence bands, median typical amounts.
    const recurring = toRecurringFlowsView(
      currency.value.code,
      { from: window.value.from, to: window.value.to },
      months,
      lines,
    );

    const categoryByTransaction = new Map<string, string | null>(
      lines.map((line) => [line.transactionId, line.categoryId]),
    );

    const fixedFlows: ProjectionFixedFlow[] = [];
    for (const group of recurring.groups) {
      if (group.classification !== "fixed" || group.cadence === "irregular") {
        continue;
      }
      // The view carries the median as a decimal string; the exact
      // minor-unit roundtrip goes through Money (INV-DIN-03 in reverse).
      const typical = Money.create(group.typicalAmount, currency.value.code);
      if (!typical.ok) {
        return typical;
      }
      fixedFlows.push({
        kind: group.kind,
        cadence: group.cadence,
        label: group.label,
        typicalAmountMinor: typical.value.minorUnits,
        occurrences: group.occurrences,
        categoryId: modalCategoryOf(group.transactionIds, categoryByTransaction),
      });
    }

    // Variable income per category×month, aggregated from the head
    // lines (see the class doc for the documented limitation).
    const incomeMonthTotals = new Map<string, ProjectionCategoryMonth>();
    for (const line of lines) {
      if (line.kind !== "income") continue;
      const month = line.businessDate.slice(0, 7);
      const key = `${line.categoryId ?? ""}|${month}`;
      const existing = incomeMonthTotals.get(key);
      if (existing) {
        incomeMonthTotals.set(key, {
          ...existing,
          totalMinor: existing.totalMinor + line.amountMinor,
        });
      } else {
        incomeMonthTotals.set(key, {
          categoryId: line.categoryId,
          categoryLabel: line.categoryLabel,
          month,
          totalMinor: line.amountMinor,
        });
      }
    }

    const expenseCategoryMonths: ProjectionCategoryMonth[] = expenseTotals.map(
      (row) => ({
        categoryId: row.categoryId,
        categoryLabel: row.categoryLabel,
        month: row.month,
        totalMinor: row.totalMinor,
      }),
    );

    // Uncategorized ratio over EXPENSE lines (documented: the warning
    // measures the quality of the category-average expense evidence;
    // uncategorized income does not dilute it). Zero expense lines → 0.
    const expenseLines = lines.filter((line) => line.kind === "expense");
    const uncategorized = expenseLines.filter((line) => line.categoryId === null);
    const uncategorizedRatioPercent =
      expenseLines.length === 0
        ? 0
        : Math.round((uncategorized.length * 100) / expenseLines.length);

    const observedMonths = new Set(
      lines.map((line) => line.businessDate.slice(0, 7)),
    ).size;

    const projection = composeBudgetProjection({
      currency: currency.value.code,
      windowMonths: months,
      fixedFlows,
      expenseCategoryMonths,
      incomeCategoryMonths: [...incomeMonthTotals.values()],
      uncategorizedRatioPercent,
      observedMonths,
    });

    return ok(
      toBudgetProjectionView(projection, {
        from: window.value.from,
        to: window.value.to,
      }),
    );
  }
}
