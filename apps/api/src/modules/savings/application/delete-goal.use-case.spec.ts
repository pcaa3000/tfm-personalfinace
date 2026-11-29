import { describe, expect, it } from "vitest";

import {
  Money,
  WorkspaceId,
  type Result,
  type DomainError,
} from "../../shared-kernel/index.js";
import { Goal } from "../domain/goal.js";
import type { GoalRepositoryPort } from "./ports/goal-repository.port.js";
import { DeleteGoalUseCase } from "./delete-goal.use-case.js";

const WS = unwrap(WorkspaceId.create("ws-delete-goal"));

function unwrap<T>(result: Result<T, DomainError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}

class FakeGoalRepository implements GoalRepositoryPort {
  readonly stored = new Map<string, Goal>();
  async save(goal: Goal): Promise<void> {
    this.stored.set(goal.id, goal);
  }
  async list(): Promise<Goal[]> {
    return [...this.stored.values()];
  }
  async findById(
    _workspaceId: WorkspaceId,
    goalId: string,
  ): Promise<Goal | null> {
    return this.stored.get(goalId) ?? null;
  }
  async remove(goal: Goal): Promise<void> {
    this.stored.delete(goal.id);
  }
}

describe("DeleteGoalUseCase (analytics-insights T9, S6)", () => {
  it("removes an existing goal", async () => {
    const repo = new FakeGoalRepository();
    const goal = unwrap(
      Goal.create({
        id: "goal-1",
        workspaceId: WS,
        name: "Viaje",
        accountId: "acc-sav",
        targetAmount: unwrap(Money.create("2000.00", "PEN")),
        timezone: "UTC",
      }),
    );
    repo.stored.set(goal.id, goal);
    const useCase = new DeleteGoalUseCase(repo);
    const result = await useCase.execute({
      workspaceId: WS,
      goalId: "goal-1",
    });
    expect(result.ok).toBe(true);
    expect(repo.stored.size).toBe(0);
  });

  it("answers GOAL_NOT_FOUND when the goal does not exist in the workspace", async () => {
    const repo = new FakeGoalRepository();
    const useCase = new DeleteGoalUseCase(repo);
    const result = await useCase.execute({
      workspaceId: WS,
      goalId: "goal-ghost",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("GOAL_NOT_FOUND");
    }
  });
});
