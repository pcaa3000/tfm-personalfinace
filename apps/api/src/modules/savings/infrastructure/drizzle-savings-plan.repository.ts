import { randomUUID } from "node:crypto";

import { asc, eq } from "drizzle-orm";

import {
  savingsPlanAllocations,
  savingsPlans,
} from "../../../drizzle/schema.js";
import type { DrizzleDb } from "../../../drizzle/db.js";
import type { WorkspaceId } from "../../shared-kernel/index.js";
import type { SavingsPlanRepositoryPort } from "../application/ports/savings-plan-repository.port.js";
import {
  SavingsPlan,
  type SavingsPlanState,
} from "../domain/savings-plan.js";

type PlanRow = typeof savingsPlans.$inferSelect;
type AllocationRow = typeof savingsPlanAllocations.$inferSelect;

function toDomain(
  plan: PlanRow,
  allocations: AllocationRow[],
): SavingsPlan {
  const state: SavingsPlanState = {
    id: plan.id,
    workspaceId: plan.workspaceId,
    targetPercentUnits: plan.targetPercentUnits,
    allocations: allocations.map((row) => ({
      accountId: row.accountId,
      percentUnits: row.percentUnits,
      position: row.position,
    })),
    createdAt: plan.createdAt,
    updatedAt: plan.updatedAt,
  };
  return SavingsPlan.reconstitute(state);
}

/**
 * Drizzle implementation of {@link SavingsPlanRepositoryPort}
 * (savings-plan-accounts T1). `save` upserts the plan row and replaces
 * the allocation set in one transaction, so a stored plan can never
 * hold a half-written percent list.
 */
export class DrizzleSavingsPlanRepository
  implements SavingsPlanRepositoryPort
{
  constructor(private readonly db: DrizzleDb) {}

  async findByWorkspace(
    workspaceId: WorkspaceId,
  ): Promise<SavingsPlan | null> {
    const plans = await this.db
      .select()
      .from(savingsPlans)
      .where(eq(savingsPlans.workspaceId, workspaceId.value))
      .limit(1);
    const plan = plans[0];
    if (!plan) {
      return null;
    }
    const allocations = await this.db
      .select()
      .from(savingsPlanAllocations)
      .where(eq(savingsPlanAllocations.planId, plan.id))
      .orderBy(asc(savingsPlanAllocations.position));
    return toDomain(plan, allocations);
  }

  async save(plan: SavingsPlan): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .insert(savingsPlans)
        .values({
          id: plan.id,
          workspaceId: plan.workspaceId.value,
          targetPercentUnits: plan.targetPercentUnits,
          updatedAt: plan.updatedAt,
        })
        .onConflictDoUpdate({
          target: savingsPlans.workspaceId,
          set: {
            targetPercentUnits: plan.targetPercentUnits,
            updatedAt: plan.updatedAt,
          },
        });
      await tx
        .delete(savingsPlanAllocations)
        .where(eq(savingsPlanAllocations.planId, plan.id));
      if (plan.allocations.length > 0) {
        await tx.insert(savingsPlanAllocations).values(
          plan.allocations.map((allocation) => ({
            id: randomUUID(),
            planId: plan.id,
            accountId: allocation.accountId,
            percentUnits: allocation.percentUnits,
            position: allocation.position,
          })),
        );
      }
    });
  }
}
