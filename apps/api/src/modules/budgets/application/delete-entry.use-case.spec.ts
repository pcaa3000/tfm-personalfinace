import { describe, expect, it } from "vitest";

import {
  DomainError,
  WorkspaceId,
  type Result,
} from "../../shared-kernel/index.js";
import type { IdGenerator } from "../../ledger/index.js";
import { InMemoryBudgetEntryRepository } from "./budget-entry-repository.fake.js";
import { CreateBudgetEntryUseCase } from "./create-entry.use-case.js";
import { DeleteBudgetEntryUseCase } from "./delete-entry.use-case.js";

function unwrap<T>(result: Result<T, DomainError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}

const WS = unwrap(WorkspaceId.create("ws-budget-delete"));
const OTHER = unwrap(WorkspaceId.create("ws-budget-other"));

let seq = 0;
const ids: IdGenerator = { next: () => `id-${(seq += 1)}` };

async function seedEntry(
  entries: InMemoryBudgetEntryRepository,
  workspaceId: WorkspaceId = WS,
): Promise<string> {
  const create = new CreateBudgetEntryUseCase(entries, ids);
  const view = unwrap(
    await create.execute({
      workspaceId,
      type: "saving",
      categoryId: null,
      concept: "Fondo",
      frequency: "monthly",
      currency: "PEN",
      amount: "100.00",
    }),
  );
  return view.id;
}

describe("DeleteBudgetEntryUseCase (annual-budget T4, S1)", () => {
  it("removes the entry", async () => {
    const entries = new InMemoryBudgetEntryRepository();
    const id = await seedEntry(entries);
    const useCase = new DeleteBudgetEntryUseCase(entries);
    const result = await useCase.execute({ workspaceId: WS, entryId: id });
    expect(result.ok).toBe(true);
    expect(entries.count()).toBe(0);
  });

  it("fails BUDGET_ENTRY_NOT_FOUND for an unknown id", async () => {
    const useCase = new DeleteBudgetEntryUseCase(new InMemoryBudgetEntryRepository());
    const result = await useCase.execute({ workspaceId: WS, entryId: "missing" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("BUDGET_ENTRY_NOT_FOUND");
  });

  it("never removes another workspace's entry (INV-PRB-05)", async () => {
    const entries = new InMemoryBudgetEntryRepository();
    const id = await seedEntry(entries, OTHER);
    const useCase = new DeleteBudgetEntryUseCase(entries);
    const result = await useCase.execute({ workspaceId: WS, entryId: id });
    expect(result.ok).toBe(false);
    expect(entries.count()).toBe(1);
  });
});
