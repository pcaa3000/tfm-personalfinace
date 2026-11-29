import { describe, expect, it } from "vitest";

import {
  DomainError,
  WorkspaceId,
  type Result,
} from "../../shared-kernel/index.js";
import type { IdGenerator } from "../../ledger/index.js";
import { InMemoryBudgetEntryRepository } from "./budget-entry-repository.fake.js";
import { CreateBudgetEntryUseCase } from "./create-entry.use-case.js";
import { ListBudgetEntriesUseCase } from "./list-entries.use-case.js";

function unwrap<T>(result: Result<T, DomainError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}

const WS = unwrap(WorkspaceId.create("ws-budget-list"));
const OTHER = unwrap(WorkspaceId.create("ws-budget-other"));

let seq = 0;
const ids: IdGenerator = { next: () => `id-${(seq += 1)}` };

async function seed(
  entries: InMemoryBudgetEntryRepository,
  workspaceId: WorkspaceId,
  concept: string,
): Promise<void> {
  const create = new CreateBudgetEntryUseCase(entries, ids);
  unwrap(
    await create.execute({
      workspaceId,
      type: "expense",
      categoryId: null,
      concept,
      frequency: "monthly",
      currency: "PEN",
      amount: "10.00",
    }),
  );
}

describe("ListBudgetEntriesUseCase (annual-budget T4, S1 — INV-PRB-05)", () => {
  it("answers an empty array when the workspace has no entries", async () => {
    const list = new ListBudgetEntriesUseCase(new InMemoryBudgetEntryRepository());
    expect(await list.execute({ workspaceId: WS })).toEqual([]);
  });

  it("lists only the caller workspace entries (INV-PRB-05)", async () => {
    const entries = new InMemoryBudgetEntryRepository();
    await seed(entries, WS, "propio");
    await seed(entries, OTHER, "ajeno");
    const list = new ListBudgetEntriesUseCase(entries);
    const views = await list.execute({ workspaceId: WS });
    expect(views).toHaveLength(1);
    expect(views[0]!.concept).toBe("propio");
    expect(views[0]!.amount).toBe("10.00");
  });
});
