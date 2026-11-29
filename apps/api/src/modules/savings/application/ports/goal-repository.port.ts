import type { WorkspaceId } from "../../../shared-kernel/index.js";
import type { Goal } from "../../domain/goal.js";

/**
 * Persistence port for savings goals (analytics-insights T9, S6).
 * All reads are workspace-scoped — a goal of another workspace is
 * invisible (`findById` answers null).
 */
export interface GoalRepositoryPort {
  /** Upserts the goal row keyed by its id. */
  save(goal: Goal): Promise<void>;
  /** Workspace goals in creation order. */
  list(workspaceId: WorkspaceId): Promise<Goal[]>;
  /** The workspace's goal, or null when absent/other workspace. */
  findById(
    workspaceId: WorkspaceId,
    goalId: string,
  ): Promise<Goal | null>;
  /** Hard delete — goals carry no dependent history in MVP. */
  remove(goal: Goal): Promise<void>;
}

export const GOAL_REPOSITORY = Symbol("GOAL_REPOSITORY");
