import { Money } from "../../shared-kernel/index.js";
import type { Debt, DebtKind } from "../domain/debt.js";

/**
 * API view of a declared debt (analytics-insights T6, S6): money
 * crosses the boundary as decimal strings, never floats
 * (INV-DIN-02/03); the annual rate is a fixed 2-decimal percent string
 * built from integer units — exact, no float division.
 */
export interface DebtView {
  readonly id: string;
  readonly kind: DebtKind;
  readonly name: string;
  readonly currency: string;
  /** Decimal string of the debt's currency (e.g. "5000.00"). */
  readonly balance: string;
  /** Fixed 2-decimal percent string (e.g. "24.99" for 2499 units). */
  readonly annualRatePercent: string;
  readonly minInstallment: string;
  readonly linkedAccountId: string | null;
  /** Account name; null when unlinked, "" when the link went stale. */
  readonly linkedAccountName: string | null;
}

/** Integer 0.01-units → fixed 2-decimal percent string (2499 → "24.99"). */
export function formatPercentUnits(units: number): string {
  const whole = Math.floor(units / 100);
  const fraction = String(units % 100).padStart(2, "0");
  return `${whole}.${fraction}`;
}

export function toDebtView(
  debt: Debt,
  linkedAccountName: string | null,
): DebtView {
  return {
    id: debt.id,
    kind: debt.kind,
    name: debt.name,
    currency: debt.balance.currency.code,
    balance: debt.balance.toDecimalString(),
    annualRatePercent: formatPercentUnits(debt.annualRatePercentUnits),
    minInstallment: debt.minInstallment.toDecimalString(),
    linkedAccountId: debt.linkedAccountId,
    linkedAccountName,
  };
}

export function debtAccountNameOf(
  debt: Debt,
  names: ReadonlyMap<string, string>,
): string | null {
  if (debt.linkedAccountId === null) {
    return null;
  }
  return names.get(debt.linkedAccountId) ?? "";
}

/** Decimal-string helper shared by the optimization view. */
export function toDecimalString(minorUnits: bigint, currency: string): string {
  const money = Money.fromMinorUnits(minorUnits, currency);
  if (!money.ok) {
    throw money.error;
  }
  return money.value.toDecimalString();
}
