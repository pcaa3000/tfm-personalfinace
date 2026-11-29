import {
  DomainError,
  Money,
  type WorkspaceId,
  ok,
  type Result,
} from "../../shared-kernel/index.js";
import type { IdGenerator } from "../../ledger/index.js";
import { BudgetEntry, type BudgetEntryType, type BudgetFrequency } from "../domain/budget-entry.js";
import type { BudgetEntryRepositoryPort } from "./ports/budget-entry-repository.port.js";
import { toBudgetEntryView, type BudgetEntryView } from "./budget-entry.view.js";

export interface CreateBudgetEntryCommand {
  readonly workspaceId: WorkspaceId;
  readonly type: BudgetEntryType;
  readonly categoryId: string | null;
  readonly concept: string;
  readonly frequency: BudgetFrequency;
  /** ISO 4217 code declared by the client — validated by Money/CurrencyCode. */
  readonly currency: string;
  /** Decimal string in the entry currency (INV-DIN-03). */
  readonly amount: string;
  readonly notes?: string | null;
}

/**
 * POST /budgets/entries (annual-budget T4, S1/S6): creates a planning
 * entry. Unlike savings goals there is no anchoring account, so the
 * currency travels in the command — the Money/CurrencyCode validators
 * enforce ISO 4217 membership and scale (INV-DIN-03/04) and the domain
 * enforces positivity (INV-PRB-01). INV-PRB-05: workspace comes from
 * the auth context, never from client input.
 */
export class CreateBudgetEntryUseCase {
  constructor(
    private readonly entries: BudgetEntryRepositoryPort,
    private readonly ids: IdGenerator,
  ) {}

  async execute(
    command: CreateBudgetEntryCommand,
  ): Promise<Result<BudgetEntryView, DomainError>> {
    const amount = Money.create(command.amount, command.currency);
    if (!amount.ok) {
      return amount;
    }
    const entry = BudgetEntry.create({
      id: this.ids.next(),
      workspaceId: command.workspaceId,
      type: command.type,
      categoryId: command.categoryId ?? null,
      concept: command.concept,
      frequency: command.frequency,
      amount: amount.value,
      notes: command.notes ?? null,
    });
    if (!entry.ok) {
      return entry;
    }
    await this.entries.save(entry.value);
    return ok(toBudgetEntryView(entry.value));
  }
}
