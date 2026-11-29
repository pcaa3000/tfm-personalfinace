import {
  DomainError,
  WorkspaceId,
  err,
  ok,
  type Result,
} from "../../shared-kernel/index.js";
import type { GoalRepositoryPort } from "./ports/goal-repository.port.js";

export interface DeleteGoalCommand {
  readonly workspaceId: WorkspaceId;
  readonly goalId: string;
}

/**
 * DELETE /savings/goals/:id (analytics-insights T9, S6): hard delete —
 * goals carry no dependent history in MVP, and the LP fallback only
 * ever reads the live set. Workspace-scoped like every read.
 */
export class DeleteGoalUseCase {
  constructor(private readonly goals: GoalRepositoryPort) {}

  async execute(
    command: DeleteGoalCommand,
  ): Promise<Result<void, DomainError>> {
    const goal = await this.goals.findById(
      command.workspaceId,
      command.goalId,
    );
    if (!goal) {
      return err(
        new DomainError(
          "GOAL_NOT_FOUND",
          `Goal does not exist in this workspace: ${command.goalId}`,
        ),
      );
    }
    await this.goals.remove(goal);
    return ok(undefined);
  }
}
