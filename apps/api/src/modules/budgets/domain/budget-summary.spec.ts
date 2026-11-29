import { describe, expect, it } from "vitest";

import {
  DomainError,
  Money,
  WorkspaceId,
  type Result,
} from "../../shared-kernel/index.js";
import { BudgetEntry } from "./budget-entry.js";
import {
  annualEquivalentMinor,
  monthlyEquivalentMinor,
  summarizeBudget,
} from "./budget-summary.js";

function unwrap<T>(result: Result<T, DomainError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}

const WS = unwrap(WorkspaceId.create("ws-budget"));

function entry(input: {
  id?: string;
  type?: "income" | "expense" | "saving" | "debt";
  frequency?: "monthly" | "annual";
  amount: string;
  currency?: string;
}): BudgetEntry {
  return unwrap(
    BudgetEntry.create({
      id: input.id ?? `e-${Math.random().toString(36).slice(2)}`,
      workspaceId: WS,
      type: input.type ?? "expense",
      categoryId: null,
      concept: "concepto",
      frequency: input.frequency ?? "monthly",
      amount: unwrap(Money.create(input.amount, input.currency ?? "PEN")),
      notes: null,
    }),
  );
}

describe("frequency normalization (annual-budget T3, S3 — INV-PRB-02)", () => {
  it("monthly entry: monthly = amount, annual = amount × 12", () => {
    const e = entry({ amount: "500.00", frequency: "monthly" });
    expect(monthlyEquivalentMinor(e)).toBe(50000n);
    expect(annualEquivalentMinor(e)).toBe(600000n);
  });

  it("annual entry: annual = amount, monthly = amount / 12 exact when divisible", () => {
    const e = entry({ amount: "1200.00", frequency: "annual" });
    expect(annualEquivalentMinor(e)).toBe(120000n);
    expect(monthlyEquivalentMinor(e)).toBe(10000n);
  });

  it("annual/12 rounds half up on non-divisible minor units", () => {
    // 100 minor / 12 = 8.333… → 8 (below half)
    expect(monthlyEquivalentMinor(entry({ amount: "1.00", frequency: "annual" }))).toBe(8n);
    // 150 minor / 12 = 12.5 → 13 (exact half rounds up)
    expect(monthlyEquivalentMinor(entry({ amount: "1.50", frequency: "annual" }))).toBe(13n);
    // 114 minor / 12 = 9.5 → 10
    expect(monthlyEquivalentMinor(entry({ amount: "1.14", frequency: "annual" }))).toBe(10n);
    // 110 minor / 12 = 9.166… → 9
    expect(monthlyEquivalentMinor(entry({ amount: "1.10", frequency: "annual" }))).toBe(9n);
  });
});

describe("summarizeBudget (annual-budget T3, S3 — INV-PRB-02)", () => {
  it("returns an empty summary for no entries", () => {
    expect(summarizeBudget([])).toEqual([]);
  });

  it("totals per type with monthly and annual normalization", () => {
    const summary = summarizeBudget([
      entry({ id: "i1", type: "income", amount: "3000.00", frequency: "monthly" }),
      entry({ id: "e1", type: "expense", amount: "1200.00", frequency: "annual" }),
      entry({ id: "s1", type: "saving", amount: "300.00", frequency: "monthly" }),
      entry({ id: "d1", type: "debt", amount: "6000.00", frequency: "annual" }),
    ]);
    expect(summary).toHaveLength(1);
    const pen = summary[0]!;
    expect(pen.currency).toBe("PEN");
    expect(pen.totals.income).toEqual({ monthlyMinor: 300000n, annualMinor: 3600000n });
    expect(pen.totals.expense).toEqual({ monthlyMinor: 10000n, annualMinor: 120000n });
    expect(pen.totals.saving).toEqual({ monthlyMinor: 30000n, annualMinor: 360000n });
    expect(pen.totals.debt).toEqual({ monthlyMinor: 50000n, annualMinor: 600000n });
  });

  it("sums several entries of the same type and currency", () => {
    const summary = summarizeBudget([
      entry({ id: "e1", amount: "100.00" }),
      entry({ id: "e2", amount: "200.00" }),
    ]);
    expect(summary[0]!.totals.expense.monthlyMinor).toBe(30000n);
  });

  it("never mixes currencies (INV-PRB-02) — one group per currency, sorted", () => {
    const summary = summarizeBudget([
      entry({ id: "u1", amount: "100.00", currency: "USD" }),
      entry({ id: "p1", amount: "100.00", currency: "PEN" }),
      entry({ id: "u2", amount: "50.00", currency: "USD" }),
    ]);
    expect(summary.map((group) => group.currency)).toEqual(["PEN", "USD"]);
    const usd = summary.find((group) => group.currency === "USD")!;
    expect(usd.totals.expense.monthlyMinor).toBe(15000n);
    const pen = summary.find((group) => group.currency === "PEN")!;
    expect(pen.totals.expense.monthlyMinor).toBe(10000n);
  });

  it("absent types total zero, not undefined", () => {
    const summary = summarizeBudget([entry({ id: "e1", amount: "100.00" })]);
    expect(summary[0]!.totals.income).toEqual({ monthlyMinor: 0n, annualMinor: 0n });
    expect(summary[0]!.totals.debt).toEqual({ monthlyMinor: 0n, annualMinor: 0n });
  });
});
