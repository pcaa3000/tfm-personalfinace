import { and, asc, eq } from "drizzle-orm";

import { savingsGoals } from "../../../drizzle/schema.js";
import type { DrizzleDb } from "../../../drizzle/db.js";
import { Money, WorkspaceId } from "../../shared-kernel/index.js";
import { Goal, type GoalState } from "../domain/goal.js";
import type { GoalRepositoryPort } from "../application/ports/goal-repository.port.js";

type GoalRow = typeof savingsGoals.$inferSelect;

function toDomain(row: GoalRow): Goal {
  const target = Money.fromMinorUnits(row.targetAmountMinor, row.currency);
  if (!target.ok) {
    throw target.error;
  }
  const state: GoalState = {
    id: row.id,
    workspaceId: row.workspaceId,
    name: row.name,
    accountId: row.accountId,
    targetAmount: target.value,
    deadline: row.deadline,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
  return Goal.reconstitute(state);
}

/**
 * Drizzle implementation of {@link GoalRepositoryPort}
 * (analytics-insights T9, S6). `save` upserts on the primary key like
 * the account repository; every read stays workspace-scoped.
 */
export class DrizzleGoalRepository implements GoalRepositoryPort {
  constructor(private readonly db: DrizzleDb) {}

  async save(goal: Goal): Promise<void> {
    await this.db
      .insert(savingsGoals)
      .values({
        id: goal.id,
        workspaceId: goal.workspaceId.value,
        name: goal.name,
        accountId: goal.accountId,
        targetAmountMinor: goal.targetAmount.minorUnits,
        currency: goal.targetAmount.currency.code,
        deadline: goal.deadline,
        createdAt: goal.createdAt,
        updatedAt: goal.updatedAt,
      })
      .onConflictDoUpdate({
        target: savingsGoals.id,
        set: {
          name: goal.name,
          accountId: goal.accountId,
          targetAmountMinor: goal.targetAmount.minorUnits,
          currency: goal.targetAmount.currency.code,
          deadline: goal.deadline,
          updatedAt: goal.updatedAt,
        },
      });
  }

  async list(workspaceId: WorkspaceId): Promise<Goal[]> {
    const rows = await this.db
      .select()
      .from(savingsGoals)
      .where(eq(savingsGoals.workspaceId, workspaceId.value))
      .orderBy(asc(savingsGoals.createdAt));
    return rows.map(toDomain);
  }

  async findById(
    workspaceId: WorkspaceId,
    goalId: string,
  ): Promise<Goal | null> {
    const rows = await this.db
      .select()
      .from(savingsGoals)
      .where(
        and(
          eq(savingsGoals.id, goalId),
          eq(savingsGoals.workspaceId, workspaceId.value),
        ),
      )
      .limit(1);
    const row = rows[0];
    return row ? toDomain(row) : null;
  }

  async remove(goal: Goal): Promise<void> {
    await this.db
      .delete(savingsGoals)
      .where(
        and(
          eq(savingsGoals.id, goal.id),
          eq(savingsGoals.workspaceId, goal.workspaceId.value),
        ),
      );
  }
}
