import type { WorkspaceId } from "../../../shared-kernel/index.js";
import type { SavingsPlan } from "../../domain/savings-plan.js";

/** Persistence port for the per-workspace savings plan. */
export interface SavingsPlanRepositoryPort {
  findByWorkspace(workspaceId: WorkspaceId): Promise<SavingsPlan | null>;
  /** Upserts the plan row and replaces its allocation set atomically. */
  save(plan: SavingsPlan): Promise<void>;
}

export const SAVINGS_PLAN_REPOSITORY = Symbol("SAVINGS_PLAN_REPOSITORY");
