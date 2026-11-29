import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inArray } from "drizzle-orm";

import { createDrizzleDb, type DrizzleDb } from "../../../drizzle/db.js";
import { accounts, insightsDebts } from "../../../drizzle/schema.js";
import {
  DomainError,
  Money,
  WorkspaceId,
  type Result,
} from "../../shared-kernel/index.js";
import { Debt } from "../domain/debt.js";
import { DrizzleDebtRepository } from "./drizzle-debt.repository.js";

const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgresql://tfm:tfm-local-dev@localhost:5432/personal_finance";

const WS = "drizzle-debt-spec";
const WORKSPACES = [WS];

function unwrap<T>(result: Result<T, DomainError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}

async function cleanup(db: DrizzleDb): Promise<void> {
  await db
    .delete(insightsDebts)
    .where(inArray(insightsDebts.workspaceId, WORKSPACES));
  await db.delete(accounts).where(inArray(accounts.workspaceId, WORKSPACES));
}

async function seedAccounts(db: DrizzleDb): Promise<void> {
  await db.insert(accounts).values([
    {
      id: "debt-acc-1",
      workspaceId: WS,
      name: "Préstamo auto",
      currency: "PEN",
      kind: "loan",
    },
  ]);
}

function newDebt(id: string, linkedAccountId: string | null = "debt-acc-1") {
  return unwrap(
    Debt.create({
      id,
      workspaceId: unwrap(WorkspaceId.create(WS)),
      kind: "auto",
      name: `Debt ${id}`,
      balance: unwrap(Money.create("12000.00", "PEN")),
      annualRatePercentUnits: 1450,
      minInstallment: unwrap(Money.create("350.00", "PEN")),
      linkedAccountId,
    }),
  );
}

describe("DrizzleDebtRepository (integration, real Postgres)", () => {
  const { db, pool } = createDrizzleDb(DATABASE_URL);
  const repository = new DrizzleDebtRepository(db);

  beforeAll(async () => {
    await cleanup(db);
    await seedAccounts(db);
  });

  afterAll(async () => {
    await cleanup(db);
    await pool.end();
  });

  it("saves and lists debts scoped to the workspace", async () => {
    await repository.save(newDebt("debt-1"));
    await repository.save(newDebt("debt-2", null));

    const list = await repository.list(unwrap(WorkspaceId.create(WS)));
    expect(list.map((d) => d.id)).toEqual(["debt-1", "debt-2"]);
    const first = list[0];
    expect(first?.kind).toBe("auto");
    expect(first?.balance.toDecimalString()).toBe("12000.00");
    expect(first?.annualRatePercentUnits).toBe(1450);
    expect(first?.minInstallment.toDecimalString()).toBe("350.00");
    expect(first?.linkedAccountId).toBe("debt-acc-1");
    expect(list[1]?.linkedAccountId).toBeNull();
  });

  it("finds a debt by id inside its workspace only", async () => {
    await repository.save(newDebt("debt-3"));
    const found = await repository.findById(
      unwrap(WorkspaceId.create(WS)),
      "debt-3",
    );
    expect(found?.id).toBe("debt-3");
    const other = await repository.findById(
      unwrap(WorkspaceId.create("drizzle-debt-other")),
      "debt-3",
    );
    expect(other).toBeNull();
  });

  it("upserts revisions and hard-deletes", async () => {
    const debt = newDebt("debt-4");
    await repository.save(debt);
    expect(
      debt.revise({ name: "Crédito auto", annualRatePercentUnits: 0 }).ok,
    ).toBe(true);
    await repository.save(debt);
    const reloaded = await repository.findById(
      unwrap(WorkspaceId.create(WS)),
      "debt-4",
    );
    expect(reloaded?.name).toBe("Crédito auto");
    expect(reloaded?.annualRatePercentUnits).toBe(0);
    await repository.remove(debt);
    expect(
      await repository.findById(unwrap(WorkspaceId.create(WS)), "debt-4"),
    ).toBeNull();
  });
});
