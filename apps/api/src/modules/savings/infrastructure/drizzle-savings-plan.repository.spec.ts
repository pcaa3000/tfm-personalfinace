import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inArray } from "drizzle-orm";

import { createDrizzleDb, type DrizzleDb } from "../../../drizzle/db.js";
import {
  accounts,
  savingsPlanAllocations,
  savingsPlans,
} from "../../../drizzle/schema.js";
import {
  DomainError,
  WorkspaceId,
  type Result,
} from "../../shared-kernel/index.js";
import { SavingsPlan } from "../domain/savings-plan.js";
import { DrizzleSavingsPlanRepository } from "./drizzle-savings-plan.repository.js";

const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgresql://tfm:tfm-local-dev@localhost:5432/personal_finance";

const WS = "drizzle-sav-plan-spec";
const WORKSPACES = [WS];

function unwrap<T>(result: Result<T, DomainError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}

async function cleanup(db: DrizzleDb): Promise<void> {
  await db
    .delete(savingsPlans)
    .where(inArray(savingsPlans.workspaceId, WORKSPACES));
  await db.delete(accounts).where(inArray(accounts.workspaceId, WORKSPACES));
}

async function seedAccounts(db: DrizzleDb): Promise<string[]> {
  const ids = ["sa-1", "sa-2", "sa-3", "sa-4", "sa-5", "sa-6"];
  await db.insert(accounts).values(
    ids.map((id, i) => ({
      id,
      workspaceId: WS,
      name: `Savings ${i + 1}`,
      currency: "PEN",
      kind: "savings",
    })),
  );
  return ids;
}

describe("DrizzleSavingsPlanRepository (integration, real Postgres)", () => {
  const { db, pool } = createDrizzleDb(DATABASE_URL);
  const repository = new DrizzleSavingsPlanRepository(db);

  beforeAll(async () => {
    await cleanup(db);
    await seedAccounts(db);
  });

  afterAll(async () => {
    await cleanup(db);
    await pool.end();
  });

  it("returns null when the workspace has no plan", async () => {
    const found = await repository.findByWorkspace(
      unwrap(WorkspaceId.create(WS)),
    );
    expect(found).toBeNull();
  });

  it("saves a plan with ordered allocations and reloads it", async () => {
    const ws = unwrap(WorkspaceId.create(WS));
    const plan = unwrap(
      SavingsPlan.create({
        id: "plan-1",
        workspaceId: ws,
        allocations: [4000, 3000, 1000, 1000, 500, 500].map(
          (percentUnits, i) => ({
            accountId: `sa-${i + 1}`,
            percentUnits,
          }),
        ),
      }),
    );
    await repository.save(plan);

    const found = await repository.findByWorkspace(ws);
    expect(found).not.toBeNull();
    expect(found!.id).toBe("plan-1");
    expect(found!.targetPercentUnits).toBe(1000);
    expect(found!.allocations.map((a) => a.accountId)).toEqual([
      "sa-1", "sa-2", "sa-3", "sa-4", "sa-5", "sa-6",
    ]);
    expect(found!.allocations.map((a) => a.percentUnits)).toEqual([
      4000, 3000, 1000, 1000, 500, 500,
    ]);
    expect(found!.allocations.map((a) => a.position)).toEqual([
      0, 1, 2, 3, 4, 5,
    ]);
  });

  it("re-save replaces the allocation set atomically", async () => {
    const ws = unwrap(WorkspaceId.create(WS));
    const plan = (await repository.findByWorkspace(ws))!;
    unwrap(
      plan.revise({
        targetPercentUnits: 2000,
        allocations: [5000, 2000, 1000, 1000, 500, 500].map(
          (percentUnits, i) => ({
            accountId: `sa-${i + 1}`,
            percentUnits,
          }),
        ),
      }),
    );
    await repository.save(plan);

    const rows = await db
      .select()
      .from(savingsPlanAllocations)
      .where(inArray(savingsPlanAllocations.planId, ["plan-1"]));
    expect(rows).toHaveLength(6);

    const found = await repository.findByWorkspace(ws);
    expect(found!.targetPercentUnits).toBe(2000);
    expect(found!.allocations[0]?.percentUnits).toBe(5000);
  });
});
