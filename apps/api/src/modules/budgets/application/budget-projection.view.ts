import { Money } from "../../shared-kernel/index.js";
import type { BudgetProjection } from "../domain/budget-projection.js";

/**
 * Wire shape of the budget projection (projected-budget T3, S6):
 * amounts cross the wire as decimal strings (INV-DIN-03), every entry
 * declares its source, confidence and sample size.
 */
export interface BudgetProjectionEntryView {
  readonly type: "income" | "expense";
  readonly categoryId: string | null;
  readonly concept: string;
  readonly frequency: "monthly" | "annual";
  readonly currency: string;
  readonly amount: string;
  readonly source: "recurring" | "category_average";
  readonly confidence: "low" | "medium" | "high";
  readonly sampleSize: number;
}

export interface BudgetProjectionView {
  readonly currency: string;
  readonly windowMonths: number;
  readonly window: { readonly from: string; readonly to: string };
  readonly insufficientData: boolean;
  readonly uncategorizedRatioPercent: number;
  readonly warnings: string[];
  readonly entries: BudgetProjectionEntryView[];
}

function toDecimal(minorUnits: bigint, currency: string): string {
  const money = Money.fromMinorUnits(minorUnits, currency);
  if (!money.ok) {
    throw money.error;
  }
  return money.value.toDecimalString();
}

export function toBudgetProjectionView(
  projection: BudgetProjection,
  window: { readonly from: string; readonly to: string },
): BudgetProjectionView {
  return {
    currency: projection.currency,
    windowMonths: projection.windowMonths,
    window,
    insufficientData: projection.insufficientData,
    uncategorizedRatioPercent: projection.uncategorizedRatioPercent,
    warnings: [...projection.warnings],
    entries: projection.entries.map((entry) => ({
      type: entry.type,
      categoryId: entry.categoryId,
      concept: entry.concept,
      frequency: entry.frequency,
      currency: projection.currency,
      amount: toDecimal(entry.amountMinor, projection.currency),
      source: entry.source,
      confidence: entry.confidence,
      sampleSize: entry.sampleSize,
    })),
  };
}
