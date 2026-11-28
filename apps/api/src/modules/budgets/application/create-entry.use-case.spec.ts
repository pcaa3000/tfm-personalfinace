import { describe, expect, it } from "vitest";

import {
  DomainError,
  WorkspaceId,
  type Result,
} from "../../shared-kernel/index.js";
import type { IdGenerator } from "../../ledger/index.js";
import { InMemoryBudgetEntryRepository } from "./budget-entry-repository.fake.js";
import { CreateBudgetEntryUseCase } from "./create-entry.use-case.js";

function unwrap<T>(result: Result<T, DomainError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}

const WS = unwrap(WorkspaceId.create("ws-budget-create"));

const ids: IdGenerator = { next: () => `id-${Math.random().toString(36).slice(2)}` };

function makeUseCase() {
  const entries = new InMemoryBudgetEntryRepository();
  return { entries, useCase: new CreateBudgetEntryUseCase(entries, ids) };
}

describe("CreateBudgetEntryUseCase (annual-budget T4, S1/S6)", () => {
  it("creates an entry and answers decimal-string wire amounts (INV-DIN-03)", async () => {
    const { entries, useCase } = makeUseCase();
    const result = await useCase.execute({
      workspaceId: WS,
      type: "income",
      categoryId: null,
      concept: "Sueldo",
      frequency: "monthly",
      currency: "PEN",
      amount: "4500.00",
      notes: "  quincena y fin de mes ",
    });
    expect(result.ok).toBe(true);
    const view = unwrap(result);
    expect(view.type).toBe("income");
    expect(view.currency).toBe("PEN");
    expect(view.amount).toBe("4500.00");
    expect(view.monthlyAmount).toBe("4500.00");
    expect(view.annualAmount).toBe("54000.00");
    expect(view.notes).toBe("quincena y fin de mes");
    expect(entries.count()).toBe(1);
  });

  it("normalizes an annual entry to a monthly equivalent in the view", async () => {
    const { useCase } = makeUseCase();
    const view = unwrap(
      await useCase.execute({
        workspaceId: WS,
        type: "expense",
        categoryId: null,
        concept: "Seguro anual",
        frequency: "annual",
        currency: "PEN",
        amount: "1200.00",
      }),
    );
    expect(view.monthlyAmount).toBe("100.00");
    expect(view.annualAmount).toBe("1200.00");
  });

  it("rejects a zero amount (INV-PRB-01) and persists nothing", async () => {
    const { entries, useCase } = makeUseCase();
    const result = await useCase.execute({
      workspaceId: WS,
      type: "expense",
      categoryId: null,
      concept: "Nada",
      frequency: "monthly",
      currency: "PEN",
      amount: "0.00",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("BUDGET_AMOUNT_NOT_POSITIVE");
    expect(entries.count()).toBe(0);
  });

  it("rejects a malformed decimal amount and persists nothing", async () => {
    const { entries, useCase } = makeUseCase();
    const result = await useCase.execute({
      workspaceId: WS,
      type: "expense",
      categoryId: null,
      concept: "Raro",
      frequency: "monthly",
      currency: "PEN",
      amount: "abc",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("MONEY_INVALID_AMOUNT");
    expect(entries.count()).toBe(0);
  });

  it("rejects a scale-violating amount for the currency (INV-DIN-03)", async () => {
    const { useCase } = makeUseCase();
    const result = await useCase.execute({
      workspaceId: WS,
      type: "expense",
      categoryId: null,
      concept: "Yen",
      frequency: "monthly",
      currency: "JPY",
      amount: "100.50",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("MONEY_SCALE_EXCEEDED");
  });

  // CurrencyCode accepts any 3-letter code by design (workspaces may
  // provision custom currencies); the enforceable invariant here is the
  // ISO 4217 SHAPE (INV-DIN-04), validated by the shared kernel.
  it("rejects a malformed currency code", async () => {
    const { entries, useCase } = makeUseCase();
    const result = await useCase.execute({
      workspaceId: WS,
      type: "expense",
      categoryId: null,
      concept: "Fake",
      frequency: "monthly",
      currency: "PE",
      amount: "10.00",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("CURRENCY_INVALID_CODE");
    expect(entries.count()).toBe(0);
  });
});
