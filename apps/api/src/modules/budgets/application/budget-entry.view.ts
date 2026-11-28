import { Money } from "../../shared-kernel/index.js";
import type { BudgetEntry } from "../domain/budget-entry.js";
import {
  annualEquivalentMinor,
  monthlyEquivalentMinor,
} from "../domain/budget-summary.js";

function decimalOf(minorUnits: bigint, currency: string): string {
  const money = Money.fromMinorUnits(minorUnits, currency);
  if (!money.ok) {
    throw money.error;
  }
  return money.value.toDecimalString();
}

/**
 * API view of a budget entry (annual-budget T4, S1/S6): money crosses
 * the boundary as decimal strings, never floats (INV-DIN-03).
 * `monthlyAmount`/`annualAmount` are the INV-PRB-02 normalizations of
 * THIS entry (half-up rounding on annual/12, see budget-summary).
 */
export interface BudgetEntryView {
  readonly id: string;
  readonly type: string;
  readonly categoryId: string | null;
  readonly concept: string;
  readonly frequency: string;
  readonly currency: string;
  /** Declared amount as a decimal string (e.g. "1200.00"). */
  readonly amount: string;
  /** Monthly-equivalent decimal string. */
  readonly monthlyAmount: string;
  /** Annual-equivalent decimal string. */
  readonly annualAmount: string;
  readonly notes: string | null;
}

export function toBudgetEntryView(entry: BudgetEntry): BudgetEntryView {
  const currency = entry.amount.currency.code;
  return {
    id: entry.id,
    type: entry.type,
    categoryId: entry.categoryId,
    concept: entry.concept,
    frequency: entry.frequency,
    currency,
    amount: entry.amount.toDecimalString(),
    monthlyAmount: decimalOf(monthlyEquivalentMinor(entry), currency),
    annualAmount: decimalOf(annualEquivalentMinor(entry), currency),
    notes: entry.notes,
  };
}
