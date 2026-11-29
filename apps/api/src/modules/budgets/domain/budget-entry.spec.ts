import { describe, expect, it } from "vitest";

import {
  DomainError,
  Money,
  WorkspaceId,
  type Result,
} from "../../shared-kernel/index.js";
import { BudgetEntry } from "./budget-entry.js";

function unwrap<T>(result: Result<T, DomainError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}

const WS = unwrap(WorkspaceId.create("ws-budget"));

function money(raw: string, currency = "PEN"): Money {
  return unwrap(Money.create(raw, currency));
}

function createValid(
  overrides: Partial<Parameters<typeof BudgetEntry.create>[0]> = {},
) {
  return BudgetEntry.create({
    id: "entry-1",
    workspaceId: WS,
    type: "expense",
    categoryId: null,
    concept: "Supermercado",
    frequency: "monthly",
    amount: money("500.00"),
    notes: null,
    ...overrides,
  });
}

describe("BudgetEntry.create (annual-budget T3, S1 — INV-PRB-01)", () => {
  it("creates a valid entry with trimmed concept", () => {
    const entry = unwrap(createValid({ concept: "  Supermercado  " }));
    expect(entry.id).toBe("entry-1");
    expect(entry.workspaceId.value).toBe("ws-budget");
    expect(entry.type).toBe("expense");
    expect(entry.concept).toBe("Supermercado");
    expect(entry.frequency).toBe("monthly");
    expect(entry.amount.toDecimalString()).toBe("500.00");
    expect(entry.categoryId).toBeNull();
    expect(entry.notes).toBeNull();
    expect(entry.createdAt).toBeInstanceOf(Date);
    expect(entry.updatedAt).toBeInstanceOf(Date);
  });

  it.each(["income", "expense", "saving", "debt"] as const)(
    "accepts type %s",
    (type) => {
      expect(unwrap(createValid({ type })).type).toBe(type);
    },
  );

  it.each(["monthly", "annual"] as const)("accepts frequency %s", (frequency) => {
    expect(unwrap(createValid({ frequency })).frequency).toBe(frequency);
  });

  it("rejects an empty or whitespace-only concept", () => {
    for (const concept of ["", "   "]) {
      const result = createValid({ concept });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe("BUDGET_CONCEPT_INVALID");
    }
  });

  it("rejects a concept longer than 140 characters", () => {
    const result = createValid({ concept: "x".repeat(141) });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("BUDGET_CONCEPT_INVALID");
  });

  it("rejects a non-positive amount (INV-PRB-01)", () => {
    for (const raw of ["0.00", "-10.00"]) {
      const result = createValid({ amount: money(raw) });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("BUDGET_AMOUNT_NOT_POSITIVE");
      }
    }
  });

  it("rejects an unknown type", () => {
    const result = createValid({ type: "transfer" as never });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("BUDGET_TYPE_INVALID");
  });

  it("rejects an unknown frequency", () => {
    const result = createValid({ frequency: "weekly" as never });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("BUDGET_FREQUENCY_INVALID");
  });

  it("normalizes blank notes to null and keeps real notes trimmed", () => {
    expect(unwrap(createValid({ notes: "   " })).notes).toBeNull();
    expect(unwrap(createValid({ notes: "  pagar antes del día 5  " })).notes).toBe(
      "pagar antes del día 5",
    );
  });

  it("keeps an optional categoryId", () => {
    expect(unwrap(createValid({ categoryId: "cat-1" })).categoryId).toBe("cat-1");
  });
});

describe("BudgetEntry.revise (annual-budget T3, S1)", () => {
  it("applies changes and bumps updatedAt", () => {
    const entry = unwrap(createValid());
    const before = entry.updatedAt;
    const revised = entry.revise({ concept: "Mercado mayorista" });
    expect(revised.ok).toBe(true);
    expect(entry.concept).toBe("Mercado mayorista");
    expect(entry.updatedAt.getTime()).toBeGreaterThanOrEqual(before.getTime());
  });

  it("rejects a revision that changes nothing", () => {
    const entry = unwrap(createValid());
    const result = entry.revise({ concept: "Supermercado" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("BUDGET_NO_CHANGES");
  });

  it("rejects an invalid revision and leaves the entry unchanged", () => {
    const entry = unwrap(createValid());
    const result = entry.revise({ concept: "" });
    expect(result.ok).toBe(false);
    expect(entry.concept).toBe("Supermercado");
    const badAmount = entry.revise({ amount: money("0.00") });
    expect(badAmount.ok).toBe(false);
    expect(entry.amount.toDecimalString()).toBe("500.00");
  });

  it("allows clearing categoryId and notes with null", () => {
    const entry = unwrap(createValid({ categoryId: "cat-1", notes: "nota" }));
    const result = entry.revise({ categoryId: null, notes: null });
    expect(result.ok).toBe(true);
    expect(entry.categoryId).toBeNull();
    expect(entry.notes).toBeNull();
  });

  it("never exposes workspaceId reassignment (INV-PRB-05)", () => {
    const entry = unwrap(createValid());
    entry.revise({ concept: "Otro" });
    expect(entry.workspaceId.value).toBe("ws-budget");
  });
});

describe("BudgetEntry.reconstitute (annual-budget T3, S1)", () => {
  it("round-trips the persisted state", () => {
    const created = unwrap(createValid({ notes: "fijo" }));
    const restored = BudgetEntry.reconstitute({
      id: created.id,
      workspaceId: created.workspaceId.value,
      type: created.type,
      categoryId: created.categoryId,
      concept: created.concept,
      frequency: created.frequency,
      amount: created.amount,
      notes: created.notes,
      createdAt: created.createdAt,
      updatedAt: created.updatedAt,
    });
    expect(restored.concept).toBe("Supermercado");
    expect(restored.type).toBe("expense");
    expect(restored.amount.toDecimalString()).toBe("500.00");
    expect(restored.notes).toBe("fijo");
  });
});
