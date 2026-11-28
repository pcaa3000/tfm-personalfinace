import { describe, expect, it } from "vitest";

import {
  DomainError,
  WorkspaceId,
  type Result,
} from "../../shared-kernel/index.js";
import type { IdGenerator } from "../../ledger/index.js";
import { InMemoryBudgetEntryRepository } from "./budget-entry-repository.fake.js";
import { CreateBudgetEntryUseCase } from "./create-entry.use-case.js";
import { GetBudgetSummaryUseCase } from "./get-summary.use-case.js";

function unwrap<T>(result: Result<T, DomainError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}

const WS = unwrap(WorkspaceId.create("ws-budget-summary"));

let seq = 0;
const ids: IdGenerator = { next: () => `id-${(seq += 1)}` };

async function seed(
  entries: InMemoryBudgetEntryRepository,
  input: {
    type: "income" | "expense" | "saving" | "debt";
    frequency?: "monthly" | "annual";
    currency?: string;
    amount: string;
  },
): Promise<void> {
  const create = new CreateBudgetEntryUseCase(entries, ids);
  unwrap(
    await create.execute({
      workspaceId: WS,
      type: input.type,
      categoryId: null,
      concept: input.type,
      frequency: input.frequency ?? "monthly",
      currency: input.currency ?? "PEN",
      amount: input.amount,
    }),
  );
}

describe("GetBudgetSummaryUseCase (annual-budget T4, S3 — INV-PRB-02)", () => {
  it("answers an empty currencies array with no entries", async () => {
    const useCase = new GetBudgetSummaryUseCase(new InMemoryBudgetEntryRepository());
    const view = await useCase.execute({ workspaceId: WS });
    expect(view.currencies).toEqual([]);
  });

  it("totals per type with monthly/annual decimal strings (INV-DIN-03)", async () => {
    const entries = new InMemoryBudgetEntryRepository();
    await seed(entries, { type: "income", amount: "3000.00" });
    await seed(entries, { type: "expense", amount: "1200.00", frequency: "annual" });
    await seed(entries, { type: "saving", amount: "300.00" });
    const useCase = new GetBudgetSummaryUseCase(entries);
    const view = await useCase.execute({ workspaceId: WS });
    expect(view.currencies).toHaveLength(1);
    const pen = view.currencies[0]!;
    expect(pen.currency).toBe("PEN");
    expect(pen.totals.income).toEqual({ monthly: "3000.00", annual: "36000.00" });
    expect(pen.totals.expense).toEqual({ monthly: "100.00", annual: "1200.00" });
    expect(pen.totals.saving).toEqual({ monthly: "300.00", annual: "3600.00" });
    expect(pen.totals.debt).toEqual({ monthly: "0.00", annual: "0.00" });
  });

  it("never mixes currencies (INV-PRB-02)", async () => {
    const entries = new InMemoryBudgetEntryRepository();
    await seed(entries, { type: "income", amount: "100.00", currency: "USD" });
    await seed(entries, { type: "income", amount: "100.00", currency: "PEN" });
    const useCase = new GetBudgetSummaryUseCase(entries);
    const view = await useCase.execute({ workspaceId: WS });
    expect(view.currencies.map((group) => group.currency)).toEqual(["PEN", "USD"]);
    for (const group of view.currencies) {
      expect(group.totals.income.monthly).toBe("100.00");
    }
  });
});
