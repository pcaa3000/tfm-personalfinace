import { describe, expect, it } from "vitest";

import {
  DomainError,
  WorkspaceId,
  type Result,
} from "../../shared-kernel/index.js";
import type { IdGenerator } from "../../ledger/index.js";
import { InMemoryBudgetEntryRepository } from "./budget-entry-repository.fake.js";
import { CreateBudgetEntryUseCase } from "./create-entry.use-case.js";
import { UpdateBudgetEntryUseCase } from "./update-entry.use-case.js";

function unwrap<T>(result: Result<T, DomainError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}

const WS = unwrap(WorkspaceId.create("ws-budget-update"));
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
      type: "expense",
      categoryId: null,
      concept: "Original",
      frequency: "monthly",
      currency: "PEN",
      amount: "100.00",
    }),
  );
  return view.id;
}

describe("UpdateBudgetEntryUseCase (annual-budget T4, S1)", () => {
  it("revises fields and answers the updated view", async () => {
    const entries = new InMemoryBudgetEntryRepository();
    const id = await seedEntry(entries);
    const update = new UpdateBudgetEntryUseCase(entries);
    const view = unwrap(
      await update.execute({
        workspaceId: WS,
        entryId: id,
        concept: "Editado",
        amount: "250.00",
        frequency: "annual",
      }),
    );
    expect(view.concept).toBe("Editado");
    expect(view.amount).toBe("250.00");
    expect(view.annualAmount).toBe("250.00");
    expect(view.monthlyAmount).toBe("20.83");
  });

  it("fails BUDGET_ENTRY_NOT_FOUND for an unknown id", async () => {
    const entries = new InMemoryBudgetEntryRepository();
    const update = new UpdateBudgetEntryUseCase(entries);
    const result = await update.execute({
      workspaceId: WS,
      entryId: "missing",
      concept: "x",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("BUDGET_ENTRY_NOT_FOUND");
  });

  it("treats another workspace's entry as invisible (INV-PRB-05)", async () => {
    const entries = new InMemoryBudgetEntryRepository();
    const id = await seedEntry(entries, OTHER);
    const update = new UpdateBudgetEntryUseCase(entries);
    const result = await update.execute({
      workspaceId: WS,
      entryId: id,
      concept: "robo",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("BUDGET_ENTRY_NOT_FOUND");
  });

  it("rejects a no-change revision and an invalid amount, entry unchanged", async () => {
    const entries = new InMemoryBudgetEntryRepository();
    const id = await seedEntry(entries);
    const update = new UpdateBudgetEntryUseCase(entries);
    const noChange = await update.execute({
      workspaceId: WS,
      entryId: id,
      concept: "Original",
    });
    expect(noChange.ok).toBe(false);
    if (!noChange.ok) expect(noChange.error.code).toBe("BUDGET_NO_CHANGES");

    const badAmount = await update.execute({
      workspaceId: WS,
      entryId: id,
      amount: "0.00",
    });
    expect(badAmount.ok).toBe(false);
    if (!badAmount.ok) {
      expect(badAmount.error.code).toBe("BUDGET_AMOUNT_NOT_POSITIVE");
    }
    const stored = await entries.findById(WS, id);
    expect(stored!.concept).toBe("Original");
    expect(stored!.amount.toDecimalString()).toBe("100.00");
  });
});
