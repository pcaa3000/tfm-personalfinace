import { Money } from "../../shared-kernel/index.js";
import type {
  BudgetCurrencySummary,
  BudgetTypeTotals,
} from "../domain/budget-summary.js";

function decimalOf(minorUnits: bigint, currency: string): string {
  const money = Money.fromMinorUnits(minorUnits, currency);
  if (!money.ok) {
    throw money.error;
  }
  return money.value.toDecimalString();
}

export interface BudgetTypeTotalsView {
  readonly monthly: string;
  readonly annual: string;
}

export interface BudgetCurrencySummaryView {
  readonly currency: string;
  readonly totals: {
    readonly income: BudgetTypeTotalsView;
    readonly expense: BudgetTypeTotalsView;
    readonly saving: BudgetTypeTotalsView;
    readonly debt: BudgetTypeTotalsView;
  };
}

/**
 * API view of the budget summary (annual-budget T4, S3 — INV-PRB-02):
 * one group per currency, totals per type with both normalizations as
 * decimal strings (INV-DIN-03). Currencies never mix by construction.
 */
export interface BudgetSummaryView {
  readonly currencies: readonly BudgetCurrencySummaryView[];
}

function totalsView(totals: BudgetTypeTotals, currency: string): BudgetTypeTotalsView {
  return {
    monthly: decimalOf(totals.monthlyMinor, currency),
    annual: decimalOf(totals.annualMinor, currency),
  };
}

export function toBudgetSummaryView(
  groups: readonly BudgetCurrencySummary[],
): BudgetSummaryView {
  return {
    currencies: groups.map((group) => ({
      currency: group.currency,
      totals: {
        income: totalsView(group.totals.income, group.currency),
        expense: totalsView(group.totals.expense, group.currency),
        saving: totalsView(group.totals.saving, group.currency),
        debt: totalsView(group.totals.debt, group.currency),
      },
    })),
  };
}
