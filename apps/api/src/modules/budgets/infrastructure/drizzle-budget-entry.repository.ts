import { and, asc, eq } from "drizzle-orm";

import { budgetEntries } from "../../../drizzle/schema.js";
import type { DrizzleDb } from "../../../drizzle/db.js";
import { Money, WorkspaceId } from "../../shared-kernel/index.js";
import {
  BudgetEntry,
  type BudgetEntryState,
  type BudgetEntryType,
  type BudgetFrequency,
} from "../domain/budget-entry.js";
import type { BudgetEntryRepositoryPort } from "../application/ports/budget-entry-repository.port.js";

type BudgetEntryRow = typeof budgetEntries.$inferSelect;

function toDomain(row: BudgetEntryRow): BudgetEntry {
  const amount = Money.fromMinorUnits(row.amountMinor, row.currency);
  if (!amount.ok) {
    throw amount.error;
  }
  const state: BudgetEntryState = {
    id: row.id,
    workspaceId: row.workspaceId,
    type: row.type as BudgetEntryType,
    categoryId: row.categoryId,
    concept: row.concept,
    frequency: row.frequency as BudgetFrequency,
    amount: amount.value,
    notes: row.notes,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
  return BudgetEntry.reconstitute(state);
}

/**
 * Drizzle implementation of {@link BudgetEntryRepositoryPort}
 * (annual-budget T5, S1). `save` upserts on the primary key like the
 * goal repository; every read stays workspace-scoped (INV-PRB-05).
 */
export class DrizzleBudgetEntryRepository implements BudgetEntryRepositoryPort {
  constructor(private readonly db: DrizzleDb) {}

  async save(entry: BudgetEntry): Promise<void> {
    await this.db
      .insert(budgetEntries)
      .values({
        id: entry.id,
        workspaceId: entry.workspaceId.value,
        type: entry.type,
        categoryId: entry.categoryId,
        concept: entry.concept,
        frequency: entry.frequency,
        currency: entry.amount.currency.code,
        amountMinor: entry.amount.minorUnits,
        notes: entry.notes,
        createdAt: entry.createdAt,
        updatedAt: entry.updatedAt,
      })
      .onConflictDoUpdate({
        target: budgetEntries.id,
        set: {
          type: entry.type,
          categoryId: entry.categoryId,
          concept: entry.concept,
          frequency: entry.frequency,
          currency: entry.amount.currency.code,
          amountMinor: entry.amount.minorUnits,
          notes: entry.notes,
          updatedAt: entry.updatedAt,
        },
      });
  }

  async list(workspaceId: WorkspaceId): Promise<BudgetEntry[]> {
    const rows = await this.db
      .select()
      .from(budgetEntries)
      .where(eq(budgetEntries.workspaceId, workspaceId.value))
      .orderBy(asc(budgetEntries.createdAt));
    return rows.map(toDomain);
  }

  async findById(
    workspaceId: WorkspaceId,
    entryId: string,
  ): Promise<BudgetEntry | null> {
    const rows = await this.db
      .select()
      .from(budgetEntries)
      .where(
        and(
          eq(budgetEntries.id, entryId),
          eq(budgetEntries.workspaceId, workspaceId.value),
        ),
      )
      .limit(1);
    const row = rows[0];
    return row ? toDomain(row) : null;
  }

  async remove(entry: BudgetEntry): Promise<void> {
    await this.db
      .delete(budgetEntries)
      .where(
        and(
          eq(budgetEntries.id, entry.id),
          eq(budgetEntries.workspaceId, entry.workspaceId.value),
        ),
      );
  }
}
