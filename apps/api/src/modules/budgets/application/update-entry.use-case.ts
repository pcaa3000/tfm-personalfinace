import {
  DomainError,
  Money,
  type WorkspaceId,
  err,
  ok,
  type Result,
} from "../../shared-kernel/index.js";
import type { BudgetEntryType, BudgetFrequency } from "../domain/budget-entry.js";
import type { BudgetEntryRepositoryPort } from "./ports/budget-entry-repository.port.js";
import { toBudgetEntryView, type BudgetEntryView } from "./budget-entry.view.js";

export interface UpdateBudgetEntryCommand {
  readonly workspaceId: WorkspaceId;
  readonly entryId: string;
  readonly type?: BudgetEntryType;
  /** New category id, or null to clear. */
  readonly categoryId?: string | null;
  readonly concept?: string;
  readonly frequency?: BudgetFrequency;
  /** Decimal string in the entry currency (or in `currency` when both change). */
  readonly amount?: string;
  /** New ISO currency — reinterprets the decimal amount when amount is absent. */
  readonly currency?: string;
  /** New notes, or null to clear. */
  readonly notes?: string | null;
}

/**
 * PATCH /budgets/entries/:id (annual-budget T4, S1): edits an entry.
 * The amount/currency interplay mirrors the goal re-anchor policy: an
 * explicit amount is parsed in the effective currency; a currency-only
 * change reinterprets the same DECIMAL amount in the new currency — a
 * scale mismatch is a real input error (MONEY_SCALE_EXCEEDED), never a
 * silent conversion. Entries of other workspaces are invisible
 * (INV-PRB-05) and the workspace itself can never change.
 */
export class UpdateBudgetEntryUseCase {
  constructor(private readonly entries: BudgetEntryRepositoryPort) {}

  async execute(
    command: UpdateBudgetEntryCommand,
  ): Promise<Result<BudgetEntryView, DomainError>> {
    const entry = await this.entries.findById(command.workspaceId, command.entryId);
    if (!entry) {
      return err(
        new DomainError(
          "BUDGET_ENTRY_NOT_FOUND",
          `Budget entry does not exist in this workspace: ${command.entryId}`,
        ),
      );
    }

    let amount: Money | undefined;
    const effectiveCurrency = command.currency ?? entry.amount.currency.code;
    if (command.amount !== undefined) {
      const parsed = Money.create(command.amount, effectiveCurrency);
      if (!parsed.ok) {
        return parsed;
      }
      amount = parsed.value;
    } else if (
      command.currency !== undefined &&
      command.currency !== entry.amount.currency.code
    ) {
      const reinterpreted = Money.create(
        entry.amount.toDecimalString(),
        command.currency,
      );
      if (!reinterpreted.ok) {
        return reinterpreted;
      }
      amount = reinterpreted.value;
    }

    const revised = entry.revise({
      ...(command.type !== undefined ? { type: command.type } : {}),
      ...(command.categoryId !== undefined ? { categoryId: command.categoryId } : {}),
      ...(command.concept !== undefined ? { concept: command.concept } : {}),
      ...(command.frequency !== undefined ? { frequency: command.frequency } : {}),
      ...(amount !== undefined ? { amount } : {}),
      ...(command.notes !== undefined ? { notes: command.notes } : {}),
    });
    if (!revised.ok) {
      return revised;
    }
    await this.entries.save(entry);
    return ok(toBudgetEntryView(entry));
  }
}
