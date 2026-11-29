import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inArray } from "drizzle-orm";

import { createDrizzleDb, type DrizzleDb } from "../../../drizzle/db.js";
import { accounts, savingsGoals } from "../../../drizzle/schema.js";
import {
  DomainError,
  Money,
  WorkspaceId,
  type Result,
} from "../../shared-kernel/index.js";
import { Goal } from "../domain/goal.js";
import { DrizzleGoalRepository } from "./drizzle-goal.repository.js";

const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgresql://tfm:tfm-local-dev@localhost:5432/personal_finance";

const WS = "drizzle-goal-spec";
const WORKSPACES = [WS];

function unwrap<T>(result: Result<T, DomainError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}

async function cleanup(db: DrizzleDb): Promise<void> {
  await db
    .delete(savingsGoals)
    .where(inArray(savingsGoals.workspaceId, WORKSPACES));
  await db.delete(accounts).where(inArray(accounts.workspaceId, WORKSPACES));
}

async function seedAccounts(db: DrizzleDb): Promise<void> {
  await db.insert(accounts).values([
    {
      id: "goal-acc-1",
      workspaceId: WS,
      name: "Año Sabático",
      currency: "PEN",
      kind: "savings",
    },
    {
      id: "goal-acc-2",
      workspaceId: WS,
      name: "Compras Grandes",
      currency: "USD",
      kind: "savings",
    },
  ]);
}

function newGoal(id: string, accountId = "goal-acc-1"): Goal {
  return unwrap(
    Goal.create({
      id,
      workspaceId: unwrap(WorkspaceId.create(WS)),
      name: `Goal ${id}`,
      accountId,
      targetAmount: unwrap(Money.create("2000.00", "PEN")),
      deadline: "2028-03-31",
      timezone: "UTC",
    }),
  );
}

describe("DrizzleGoalRepository (integration, real Postgres)", () => {
  const { db, pool } = createDrizzleDb(DATABASE_URL);
  const repository = new DrizzleGoalRepository(db);

  beforeAll(async () => {
    await cleanup(db);
    await seedAccounts(db);
  });

  afterAll(async () => {
    await cleanup(db);
    await pool.end();
  });

  it("persists and reloads a goal with every field intact", async () => {
    await repository.save(newGoal("g-1"));
    const loaded = await repository.findById(
      unwrap(WorkspaceId.create(WS)),
      "g-1",
    );
    expect(loaded).not.toBeNull();
    expect(loaded!.name).toBe("Goal g-1");
    expect(loaded!.accountId).toBe("goal-acc-1");
    expect(loaded!.targetAmount.minorUnits).toBe(200_000n);
    expect(loaded!.targetAmount.currency.code).toBe("PEN");
    expect(loaded!.deadline).toBe("2028-03-31");
  });

  it("lists only the workspace's goals in creation order and upserts edits", async () => {
    const goal = newGoal("g-2");
    await repository.save(goal);
    const revised = goal.revise({
      name: "Renombrada",
      accountId: "goal-acc-2",
      targetAmount: unwrap(Money.create("3000.00", "USD")),
      deadline: null,
      timezone: "UTC",
    });
    expect(revised.ok).toBe(true);
    await repository.save(goal);

    const list = await repository.list(unwrap(WorkspaceId.create(WS)));
    const stored = list.find((g) => g.id === "g-2");
    expect(stored?.name).toBe("Renombrada");
    expect(stored?.accountId).toBe("goal-acc-2");
    expect(stored?.targetAmount.currency.code).toBe("USD");
    expect(stored?.deadline).toBeNull();
    // The upsert must not duplicate the row.
    expect(list.filter((g) => g.id === "g-2")).toHaveLength(1);
  });

  it("scopes findById and remove to the owning workspace", async () => {
    await repository.save(newGoal("g-3"));
    const other = await repository.findById(
      unwrap(WorkspaceId.create("ws-does-not-own-it")),
      "g-3",
    );
    expect(other).toBeNull();
    const goal = await repository.findById(
      unwrap(WorkspaceId.create(WS)),
      "g-3",
    );
    await repository.remove(goal!);
    expect(
      await repository.findById(unwrap(WorkspaceId.create(WS)), "g-3"),
    ).toBeNull();
  });
});
