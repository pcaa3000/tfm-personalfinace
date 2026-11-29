import { describe, expect, it } from "vitest";

import type { Clock } from "../../ledger/index.js";
import {
  DomainError,
  WorkspaceId,
  type Result,
} from "../../shared-kernel/index.js";
import type {
  CategoryMonthTotalRow,
  RecurringFlowLine,
} from "../../insights/index.js";
import { GetBudgetProjectionUseCase } from "./get-projection.use-case.js";

/**
 * Use-case spec (projected-budget T3 — S2/S7): window resolution over
 * COMPLETED months, months clamping, port composition and the wire
 * view. Domain policy details live in budget-projection.spec.ts.
 */

function unwrap<T>(result: Result<T, DomainError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}

const WS = unwrap(WorkspaceId.create("ws-projection-test"));

const clock: Clock = { now: () => new Date("2026-07-15T12:00:00Z") };

class FakeFlowLines {
  lines: RecurringFlowLine[] = [];
  async confirmedFlowLines(): Promise<RecurringFlowLine[]> {
    return this.lines;
  }
}

class FakeCategoryTotals {
  rows: CategoryMonthTotalRow[] = [];
  async expenseTotalsPerCategoryMonth(): Promise<CategoryMonthTotalRow[]> {
    return this.rows;
  }
}

let seq = 0;
function line(overrides: Partial<RecurringFlowLine> = {}): RecurringFlowLine {
  seq += 1;
  return {
    transactionId: `tx-${seq}`,
    kind: "expense",
    merchant: null,
    categoryId: null,
    categoryLabel: null,
    categoryKey: null,
    amountMinor: 100_000n,
    businessDate: "2026-03-05",
    ...overrides,
  };
}

/** Six monthly occurrences on the 5th of each completed month Jan–Jun 2026. */
function monthlyLines(
  overrides: Partial<RecurringFlowLine>,
  dates?: string[],
): RecurringFlowLine[] {
  const months = ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06"];
  return months.map((month, index) =>
    line({
      businessDate: dates?.[index] ?? `${month}-05`,
      ...overrides,
    }),
  );
}

function makeUseCase() {
  const flowLines = new FakeFlowLines();
  const categoryTotals = new FakeCategoryTotals();
  return {
    flowLines,
    categoryTotals,
    useCase: new GetBudgetProjectionUseCase(flowLines, categoryTotals, clock),
  };
}

describe("GetBudgetProjectionUseCase — window and clamps (S2)", () => {
  it("defaults to a 6-month window of COMPLETED months (running month excluded)", async () => {
    const { useCase } = makeUseCase();
    const view = unwrap(
      await useCase.execute({ workspaceId: WS, currency: "PEN", timezone: "UTC" }),
    );
    expect(view.windowMonths).toBe(6);
    // now = 2026-07-15 → last completed month is June 2026.
    expect(view.window).toEqual({ from: "2026-01-01", to: "2026-06-30" });
  });

  it("clamps months into the documented 3–12 range instead of rejecting", async () => {
    const { useCase } = makeUseCase();
    const low = unwrap(
      await useCase.execute({ workspaceId: WS, currency: "PEN", timezone: "UTC", months: 2 }),
    );
    expect(low.windowMonths).toBe(3);
    const high = unwrap(
      await useCase.execute({ workspaceId: WS, currency: "PEN", timezone: "UTC", months: 99 }),
    );
    expect(high.windowMonths).toBe(12);
  });

  it("rejects an invalid currency code", async () => {
    const { useCase } = makeUseCase();
    const result = await useCase.execute({
      workspaceId: WS,
      currency: "PE",
      timezone: "UTC",
    });
    expect(result.ok).toBe(false);
  });
});

describe("GetBudgetProjectionUseCase — composition (S3/S4/S5/S6)", () => {
  it("composes recurring fixed flows and category averages into decimal-string entries", async () => {
    const { flowLines, categoryTotals, useCase } = makeUseCase();
    // Salary: fixed monthly income, merchant-grouped, modal category cat-payroll.
    flowLines.lines.push(
      ...monthlyLines({
        kind: "income",
        merchant: "ACME INC",
        categoryId: "cat-payroll",
        categoryLabel: "Nómina",
        amountMinor: 450_000n,
      }),
    );
    // Rent: fixed monthly expense.
    flowLines.lines.push(
      ...monthlyLines({
        kind: "expense",
        merchant: "LANDLORD",
        categoryId: "cat-housing",
        categoryLabel: "Vivienda",
        amountMinor: 150_000n,
      }),
    );
    // Variable food spend comes through the split-aware totals port.
    for (const [index, total] of [40_000n, 52_000n, 38_000n, 60_000n, 45_000n, 49_000n].entries()) {
      categoryTotals.rows.push({
        categoryId: "cat-food",
        categoryKey: "food",
        categoryLabel: "Alimentación",
        nature: "flexible",
        month: `2026-0${index + 1}`,
        totalMinor: total,
        transactionCount: 4,
      });
    }
    // The housing totals include the rent itself (dedup input).
    for (const [index] of Array.from({ length: 6 }).entries()) {
      categoryTotals.rows.push({
        categoryId: "cat-housing",
        categoryKey: "housing",
        categoryLabel: "Vivienda",
        nature: "rigid",
        month: `2026-0${index + 1}`,
        totalMinor: 150_000n,
        transactionCount: 1,
      });
    }

    const view = unwrap(
      await useCase.execute({ workspaceId: WS, currency: "PEN", timezone: "UTC" }),
    );
    expect(view.insufficientData).toBe(false);
    expect(view.currency).toBe("PEN");

    const salary = view.entries.find((e) => e.concept === "ACME INC");
    expect(salary).toMatchObject({
      type: "income",
      frequency: "monthly",
      amount: "4500.00",
      source: "recurring",
      confidence: "high",
      sampleSize: 6,
      categoryId: "cat-payroll",
      currency: "PEN",
    });

    const rent = view.entries.find((e) => e.concept === "LANDLORD");
    expect(rent).toMatchObject({
      type: "expense",
      frequency: "monthly",
      amount: "1500.00",
      source: "recurring",
    });

    // Food typical month: mean of 284000/6 half-up minor units = 47333 → "473.33".
    const food = view.entries.find((e) => e.categoryId === "cat-food");
    expect(food).toMatchObject({
      type: "expense",
      frequency: "monthly",
      amount: "473.33",
      source: "category_average",
    });

    // Dedup: the housing typical month is fully explained by the rent —
    // no category_average housing entry may appear.
    expect(
      view.entries.find(
        (e) => e.source === "category_average" && e.categoryId === "cat-housing",
      ),
    ).toBeUndefined();

    expect(view.warnings).toContain("savings_debt_not_projected");
    // Salary income category totals are fully deducted as well — no
    // variable payroll entry.
    expect(
      view.entries.find(
        (e) => e.source === "category_average" && e.type === "income" && e.categoryId === "cat-payroll",
      ),
    ).toBeUndefined();
  });

  it("aggregates VARIABLE income per category from the flow lines (S5)", async () => {
    const { flowLines, useCase } = makeUseCase();
    // Freelance income: varying amounts (unstable → variable), categorized.
    const amounts = [80_000n, 120_000n, 60_000n, 150_000n, 90_000n, 100_000n];
    flowLines.lines.push(
      ...monthlyLines({
        kind: "income",
        merchant: null,
        categoryId: "cat-freelance",
        categoryLabel: "Freelance",
      }).map((l, index) => ({ ...l, amountMinor: amounts[index] ?? 0n })),
    );
    const view = unwrap(
      await useCase.execute({ workspaceId: WS, currency: "PEN", timezone: "UTC" }),
    );
    const freelance = view.entries.find(
      (e) => e.source === "category_average" && e.categoryId === "cat-freelance",
    );
    // mean of 600000/6 = 100000 → "1000.00"
    expect(freelance).toMatchObject({
      type: "income",
      frequency: "monthly",
      amount: "1000.00",
    });
  });

  it("picks the modal category of a merchant group as the entry categoryId", async () => {
    const { flowLines, useCase } = makeUseCase();
    const lines = monthlyLines({
      kind: "expense",
      merchant: "GYM",
      amountMinor: 10_000n,
    });
    // 4 months categorized cat-sport, 2 months a different category.
    flowLines.lines.push(
      ...lines.map((l, index) => ({
        ...l,
        categoryId: index < 4 ? "cat-sport" : "cat-other",
        categoryLabel: index < 4 ? "Deporte" : "Otros",
      })),
    );
    const view = unwrap(
      await useCase.execute({ workspaceId: WS, currency: "PEN", timezone: "UTC" }),
    );
    const gym = view.entries.find((e) => e.concept === "GYM");
    expect(gym?.categoryId).toBe("cat-sport");
  });
});

describe("GetBudgetProjectionUseCase — guardrails (S7)", () => {
  it("answers insufficient_data for an empty workspace — no invented numbers", async () => {
    const { useCase } = makeUseCase();
    const view = unwrap(
      await useCase.execute({ workspaceId: WS, currency: "PEN", timezone: "UTC" }),
    );
    expect(view.insufficientData).toBe(true);
    expect(view.entries).toEqual([]);
    expect(view.warnings).toContain("savings_debt_not_projected");
  });

  it("reports the uncategorized expense ratio and warns above the threshold", async () => {
    const { flowLines, useCase } = makeUseCase();
    // 4 uncategorized vs 1 categorized expense lines → 80%.
    flowLines.lines.push(
      line({ categoryId: null, businessDate: "2026-05-03" }),
      line({ categoryId: null, businessDate: "2026-05-10" }),
      line({ categoryId: null, businessDate: "2026-06-03" }),
      line({ categoryId: null, businessDate: "2026-06-10" }),
      line({ categoryId: "cat-food", businessDate: "2026-06-11" }),
    );
    const view = unwrap(
      await useCase.execute({ workspaceId: WS, currency: "PEN", timezone: "UTC" }),
    );
    expect(view.uncategorizedRatioPercent).toBe(80);
    expect(view.warnings).toContain("high_uncategorized_ratio");
  });

  it("ignores lines outside the completed-months window (INV-PRB-06 — the port query is window-scoped)", async () => {
    const { flowLines } = makeUseCase();
    // Only a running-month (July) line exists: the fake port emulates the
    // window-scoped query by contract, so this line never reaches the
    // composition when outside [from, to]; here we assert the use case
    // passes the window bounds to the port.
    let observed: { from?: string; to?: string } = {};
    const spy = {
      async confirmedFlowLines(
        _ws: unknown,
        _currency: string,
        from: string,
        to: string,
      ): Promise<RecurringFlowLine[]> {
        observed = { from, to };
        return flowLines.lines;
      },
    };
    const useCaseWithSpy = new GetBudgetProjectionUseCase(
      spy,
      new FakeCategoryTotals(),
      clock,
    );
    await useCaseWithSpy.execute({ workspaceId: WS, currency: "PEN", timezone: "UTC" });
    expect(observed).toEqual({ from: "2026-01-01", to: "2026-06-30" });
  });
});
