import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inArray } from "drizzle-orm";

import { createDrizzleDb, type DrizzleDb } from "../../../drizzle/db.js";
import { budgetEntries } from "../../../drizzle/schema.js";
import {
  DomainError,
  Money,
  WorkspaceId,
  type Result,
} from "../../shared-kernel/index.js";
import { BudgetEntry, type BudgetEntryType, type BudgetFrequency } from "../domain/budget-entry.js";
import { DrizzleBudgetEntryRepository } from "./drizzle-budget-entry.repository.js";

const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgresql://tfm:tfm-local-dev@localhost:5432/personal_finance";

const WS = "drizzle-budget-spec";
const OTHER = "drizzle-budget-spec-other";
const WORKSPACES = [WS, OTHER];

function unwrap<T>(result: Result<T, DomainError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}

function newEntry(
  id: string,
  input: {
    workspaceId?: string;
    type?: BudgetEntryType;
    frequency?: BudgetFrequency;
    amount?: string;
    currency?: string;
    categoryId?: string | null;
    notes?: string | null;
  } = {},
): BudgetEntry {
  return unwrap(
    BudgetEntry.create({
      id,
      workspaceId: unwrap(WorkspaceId.create(input.workspaceId ?? WS)),
      type: input.type ?? "expense",
      categoryId: input.categoryId ?? null,
      concept: `Concepto ${id}`,
      frequency: input.frequency ?? "monthly",
      amount: unwrap(Money.create(input.amount ?? "100.00", input.currency ?? "PEN")),
      notes: input.notes ?? null,
    }),
  );
}

describe("DrizzleBudgetEntryRepository (annual-budget T5, S1 — INV-PRB-05)", () => {
  let db: DrizzleDb;
  let close: () => Promise<void>;
  let repo: DrizzleBudgetEntryRepository;

  beforeAll(async () => {
    const handle = createDrizzleDb(DATABASE_URL);
    db = handle.db;
    close = () => handle.pool.end();
    repo = new DrizzleBudgetEntryRepository(db);
    await db.delete(budgetEntries).where(inArray(budgetEntries.workspaceId, WORKSPACES));
  });

  afterAll(async () => {
    await db.delete(budgetEntries).where(inArray(budgetEntries.workspaceId, WORKSPACES));
    await close();
  });

  it("saves and lists entries in creation order, workspace-scoped", async () => {
    await repo.save(newEntry("be-1"));
    await repo.save(newEntry("be-2"));
    await repo.save(newEntry("be-other", { workspaceId: OTHER }));

    const list = await repo.list(unwrap(WorkspaceId.create(WS)));
    expect(list.map((entry) => entry.id)).toEqual(["be-1", "be-2"]);

    const otherList = await repo.list(unwrap(WorkspaceId.create(OTHER)));
    expect(otherList.map((entry) => entry.id)).toEqual(["be-other"]);
  });

  it("round-trips bigint minor units exactly, including 0-exponent currencies", async () => {
    await repo.save(newEntry("be-jpy", { amount: "12000", currency: "JPY" }));
    const found = await repo.findById(unwrap(WorkspaceId.create(WS)), "be-jpy");
    expect(found).not.toBeNull();
    expect(found!.amount.minorUnits).toBe(12000n);
    expect(found!.amount.currency.code).toBe("JPY");
    expect(found!.amount.toDecimalString()).toBe("12000");
  });

  it("findById answers null for unknown ids and other workspaces", async () => {
    await repo.save(newEntry("be-3"));
    const ws = unwrap(WorkspaceId.create(WS));
    expect(await repo.findById(ws, "missing")).toBeNull();
    expect(await repo.findById(unwrap(WorkspaceId.create(OTHER)), "be-3")).toBeNull();
  });

  it("save upserts: revised fields persist", async () => {
    const entry = newEntry("be-4", { notes: "inicial" });
    await repo.save(entry);
    unwrap(entry.revise({ concept: "Editado", notes: null, amount: unwrap(Money.create("250.00", "PEN")) }));
    await repo.save(entry);

    const found = await repo.findById(unwrap(WorkspaceId.create(WS)), "be-4");
    expect(found!.concept).toBe("Editado");
    expect(found!.notes).toBeNull();
    expect(found!.amount.toDecimalString()).toBe("250.00");
    expect(found!.updatedAt.getTime()).toBeGreaterThanOrEqual(entry.updatedAt.getTime());
  });

  it("remove deletes only the workspace row", async () => {
    const entry = newEntry("be-5");
    await repo.save(entry);
    await repo.save(newEntry("be-5-other", { workspaceId: OTHER }));
    await repo.remove(entry);
    const ws = unwrap(WorkspaceId.create(WS));
    expect(await repo.findById(ws, "be-5")).toBeNull();
    expect(
      await repo.findById(unwrap(WorkspaceId.create(OTHER)), "be-5-other"),
    ).not.toBeNull();
  });
});
