import { describe, expect, it } from "vitest";

import {
  composeBudgetProjection,
  PROJECTION_UNCATEGORIZED_WARNING_PERCENT,
  type ProjectionFixedFlow,
  type ProjectionCategoryMonth,
} from "./budget-projection.js";

/**
 * Statistical budget projection domain spec (projected-budget T2 —
 * S2/S3/S4/S5/S6/S7/S9): the composition of recurring-flow detection
 * and category elasticity into a non-persisted budget proposal.
 */

function fixedFlow(overrides: Partial<ProjectionFixedFlow> = {}): ProjectionFixedFlow {
  return {
    kind: "expense",
    cadence: "monthly",
    label: "Alquiler",
    typicalAmountMinor: 150_000n,
    occurrences: 6,
    categoryId: "cat-housing",
    ...overrides,
  };
}

function categoryMonth(
  overrides: Partial<ProjectionCategoryMonth> = {},
): ProjectionCategoryMonth {
  return {
    categoryId: "cat-food",
    categoryLabel: "Alimentación",
    month: "2026-01",
    totalMinor: 50_000n,
    ...overrides,
  };
}

function baseInput(overrides: Record<string, unknown> = {}) {
  return {
    currency: "PEN",
    windowMonths: 6,
    fixedFlows: [] as ProjectionFixedFlow[],
    expenseCategoryMonths: [] as ProjectionCategoryMonth[],
    incomeCategoryMonths: [] as ProjectionCategoryMonth[],
    uncategorizedRatioPercent: 0,
    observedMonths: 6,
    ...overrides,
  };
}

describe("composeBudgetProjection — recurring fixed flows (S3, INV-PRB-07)", () => {
  it("projects a monthly-cadence fixed expense as a monthly entry with its median amount", () => {
    const projection = composeBudgetProjection(
      baseInput({ fixedFlows: [fixedFlow()] }),
    );
    expect(projection.insufficientData).toBe(false);
    const entry = projection.entries.find((e) => e.source === "recurring");
    expect(entry).toMatchObject({
      type: "expense",
      categoryId: "cat-housing",
      concept: "Alquiler",
      frequency: "monthly",
      amountMinor: 150_000n,
      source: "recurring",
      sampleSize: 6,
    });
  });

  it("normalizes a weekly fixed flow to its monthly equivalent (×30/7 half-up)", () => {
    // 70.00 weekly → 7000×30/7 = 30000 exactly.
    const projection = composeBudgetProjection(
      baseInput({
        fixedFlows: [
          fixedFlow({ cadence: "weekly", typicalAmountMinor: 7_000n, label: "Limpieza" }),
        ],
      }),
    );
    const entry = projection.entries.find((e) => e.source === "recurring");
    expect(entry).toMatchObject({ frequency: "monthly", amountMinor: 30_000n });
  });

  it("normalizes a biweekly fixed flow to its monthly equivalent (×30/14 half-up)", () => {
    // 100.01 biweekly → 10001×30/14 = 21430.71… half-up → 21431? exact: (10001*30 + 7)/14 = (300030+7)/14 = 300037/14 = 21431.21 → floor 21431.
    const projection = composeBudgetProjection(
      baseInput({
        fixedFlows: [
          fixedFlow({ cadence: "biweekly", typicalAmountMinor: 10_001n }),
        ],
      }),
    );
    const entry = projection.entries.find((e) => e.source === "recurring");
    expect(entry).toMatchObject({ frequency: "monthly", amountMinor: 21_431n });
  });

  it("projects a quarterly fixed flow as an ANNUAL entry with the annualized total (×4)", () => {
    const projection = composeBudgetProjection(
      baseInput({
        fixedFlows: [
          fixedFlow({ cadence: "quarterly", typicalAmountMinor: 30_000n, label: "Seguro trimestral" }),
        ],
      }),
    );
    const entry = projection.entries.find((e) => e.source === "recurring");
    expect(entry).toMatchObject({
      frequency: "annual",
      amountMinor: 120_000n,
      concept: "Seguro trimestral",
    });
  });

  it("projects fixed income flows with type income (S5)", () => {
    const projection = composeBudgetProjection(
      baseInput({
        fixedFlows: [
          fixedFlow({ kind: "income", label: "Nómina ACME", typicalAmountMinor: 450_000n, categoryId: null }),
        ],
      }),
    );
    const entry = projection.entries.find((e) => e.source === "recurring");
    expect(entry).toMatchObject({ type: "income", frequency: "monthly", amountMinor: 450_000n });
  });

  it("never emits saving or debt entries (INV-PRB-09) and declares it openly", () => {
    const projection = composeBudgetProjection(
      baseInput({ fixedFlows: [fixedFlow()] }),
    );
    expect(projection.entries.every((e) => e.type === "income" || e.type === "expense")).toBe(true);
    expect(projection.warnings).toContain("savings_debt_not_projected");
  });

  it("declares confidence and sample size per recurring entry (S6): high at ≥5 occurrences, medium at 3–4", () => {
    const projection = composeBudgetProjection(
      baseInput({
        fixedFlows: [
          fixedFlow({ occurrences: 6, label: "Alquiler" }),
          fixedFlow({ occurrences: 3, label: "Gimnasio", categoryId: "cat-sport" }),
        ],
      }),
    );
    const six = projection.entries.find((e) => e.concept === "Alquiler");
    const three = projection.entries.find((e) => e.concept === "Gimnasio");
    expect(six?.confidence).toBe("high");
    expect(six?.sampleSize).toBe(6);
    expect(three?.confidence).toBe("medium");
    expect(three?.sampleSize).toBe(3);
  });
});

describe("composeBudgetProjection — variable category averages (S4)", () => {
  it("projects a variable expense category as a monthly entry at typicalMonthMinor marked category_average", () => {
    // 6 observed months, totals 40000..60000 → mean over padded window.
    const months = [40_000n, 50_000n, 60_000n, 45_000n, 55_000n, 50_000n].map(
      (totalMinor, index) =>
        categoryMonth({ month: `2025-0${index + 1}`, totalMinor }),
    );
    const projection = composeBudgetProjection(
      baseInput({ expenseCategoryMonths: months }),
    );
    const entry = projection.entries.find((e) => e.source === "category_average");
    // mean of 300000/6 = 50000
    expect(entry).toMatchObject({
      type: "expense",
      categoryId: "cat-food",
      concept: "Alimentación",
      frequency: "monthly",
      amountMinor: 50_000n,
      confidence: "high",
      sampleSize: 6,
    });
  });

  it("dedups: subtracts the monthly-normalized fixed entries of the same category (no double counting)", () => {
    // The housing category totals INCLUDE the rent fixed flow:
    // 6 months × 160000 (150000 rent + 10000 variable) → typical 160000,
    // residual after deducting rent 150000 → 10000 variable entry.
    const months = Array.from({ length: 6 }, (_, index) =>
      categoryMonth({
        categoryId: "cat-housing",
        categoryLabel: "Vivienda",
        month: `2025-0${index + 1}`,
        totalMinor: 160_000n,
      }),
    );
    const projection = composeBudgetProjection(
      baseInput({
        fixedFlows: [fixedFlow()],
        expenseCategoryMonths: months,
      }),
    );
    const variable = projection.entries.find(
      (e) => e.source === "category_average" && e.categoryId === "cat-housing",
    );
    expect(variable).toMatchObject({ frequency: "monthly", amountMinor: 10_000n });
  });

  it("drops the category-average entry when the fixed flows fully cover the typical month", () => {
    const months = Array.from({ length: 6 }, (_, index) =>
      categoryMonth({
        categoryId: "cat-housing",
        month: `2025-0${index + 1}`,
        totalMinor: 150_000n,
      }),
    );
    const projection = composeBudgetProjection(
      baseInput({
        fixedFlows: [fixedFlow()],
        expenseCategoryMonths: months,
      }),
    );
    expect(
      projection.entries.find(
        (e) => e.source === "category_average" && e.categoryId === "cat-housing",
      ),
    ).toBeUndefined();
    // the recurring rent entry is still there
    expect(projection.entries.find((e) => e.source === "recurring")).toBeDefined();
  });

  it("dedups annual (quarterly) fixed flows at their monthly provision (annual/12 half-up)", () => {
    // quarterly insurance 30000×4 = 120000 annual → 10000/month provision;
    // category typical 25000 → residual 15000.
    const months = Array.from({ length: 6 }, (_, index) =>
      categoryMonth({
        categoryId: "cat-insurance",
        categoryLabel: "Seguros",
        month: `2025-0${index + 1}`,
        totalMinor: 25_000n,
      }),
    );
    const projection = composeBudgetProjection(
      baseInput({
        fixedFlows: [
          fixedFlow({
            cadence: "quarterly",
            typicalAmountMinor: 30_000n,
            categoryId: "cat-insurance",
            label: "Seguro",
          }),
        ],
        expenseCategoryMonths: months,
      }),
    );
    const variable = projection.entries.find(
      (e) => e.source === "category_average" && e.categoryId === "cat-insurance",
    );
    expect(variable).toMatchObject({ amountMinor: 15_000n });
  });

  it("projects variable income per category symmetrically (S5)", () => {
    const months = Array.from({ length: 6 }, (_, index) => ({
      categoryId: "cat-freelance",
      categoryLabel: "Freelance",
      month: `2025-0${index + 1}`,
      totalMinor: 120_000n,
    }));
    const projection = composeBudgetProjection(
      baseInput({ incomeCategoryMonths: months }),
    );
    const entry = projection.entries.find((e) => e.source === "category_average");
    expect(entry).toMatchObject({
      type: "income",
      categoryId: "cat-freelance",
      concept: "Freelance",
      frequency: "monthly",
      amountMinor: 120_000n,
    });
  });

  it("projects the uncategorized bucket with categoryId null and an honest concept", () => {
    const months = Array.from({ length: 6 }, (_, index) =>
      categoryMonth({
        categoryId: null,
        categoryLabel: null,
        month: `2025-0${index + 1}`,
        totalMinor: 30_000n,
      }),
    );
    const projection = composeBudgetProjection(
      baseInput({ expenseCategoryMonths: months }),
    );
    const entry = projection.entries.find((e) => e.source === "category_average");
    expect(entry).toMatchObject({ categoryId: null, amountMinor: 30_000n });
    expect(entry?.concept.length).toBeGreaterThan(0);
  });

  it("maps elasticity confidence: full coverage → high, sparse coverage → medium/low", () => {
    // 1 observed month in a 6-month window → degraded → medium.
    const sparse = composeBudgetProjection(
      baseInput({
        expenseCategoryMonths: [categoryMonth({ totalMinor: 60_000n })],
      }),
    );
    const entry = sparse.entries.find((e) => e.source === "category_average");
    // typical = 60000/6 = 10000 over the padded window
    expect(entry).toMatchObject({ amountMinor: 10_000n, sampleSize: 1 });
    expect(entry?.confidence).not.toBe("high");
  });
});

describe("composeBudgetProjection — guardrails (S7, INV-PRB-08)", () => {
  it("answers insufficient_data with zero history — no invented numbers", () => {
    const projection = composeBudgetProjection(
      baseInput({ observedMonths: 0 }),
    );
    expect(projection.insufficientData).toBe(true);
    expect(projection.entries).toEqual([]);
  });

  it("is never insufficient when at least one month carries data", () => {
    const projection = composeBudgetProjection(
      baseInput({
        observedMonths: 1,
        expenseCategoryMonths: [categoryMonth()],
      }),
    );
    expect(projection.insufficientData).toBe(false);
  });

  it("warns when the uncategorized ratio exceeds the documented threshold", () => {
    expect(PROJECTION_UNCATEGORIZED_WARNING_PERCENT).toBe(30);
    const projection = composeBudgetProjection(
      baseInput({
        uncategorizedRatioPercent: 31,
        expenseCategoryMonths: [categoryMonth()],
      }),
    );
    expect(projection.warnings).toContain("high_uncategorized_ratio");

    const clean = composeBudgetProjection(
      baseInput({
        uncategorizedRatioPercent: 30,
        expenseCategoryMonths: [categoryMonth()],
      }),
    );
    expect(clean.warnings).not.toContain("high_uncategorized_ratio");
  });

  it("caps every confidence at low and warns over a short 1–2 month window", () => {
    const projection = composeBudgetProjection(
      baseInput({
        windowMonths: 2,
        observedMonths: 2,
        fixedFlows: [fixedFlow({ occurrences: 6 })],
      }),
    );
    expect(projection.warnings).toContain("short_history");
    expect(
      projection.entries.every((e) => e.confidence === "low"),
    ).toBe(true);
  });

  it("caps confidence at low when the data covers only 1–2 months of a longer window", () => {
    const projection = composeBudgetProjection(
      baseInput({
        observedMonths: 2,
        fixedFlows: [fixedFlow({ occurrences: 8, cadence: "weekly" })],
      }),
    );
    expect(projection.warnings).toContain("short_history");
    expect(
      projection.entries.every((e) => e.confidence === "low"),
    ).toBe(true);
  });
});

describe("composeBudgetProjection — shape and determinism", () => {
  it("sorts entries deterministically: expenses before income, amount descending", () => {
    const projection = composeBudgetProjection(
      baseInput({
        fixedFlows: [
          fixedFlow({ kind: "income", label: "Nómina", typicalAmountMinor: 450_000n, categoryId: null }),
          fixedFlow({ label: "Alquiler", typicalAmountMinor: 150_000n }),
          fixedFlow({ label: "Gimnasio", typicalAmountMinor: 5_000n, categoryId: "cat-sport" }),
        ],
      }),
    );
    const types = projection.entries.map((e) => e.type);
    expect(types.indexOf("income")).toBeGreaterThan(types.indexOf("expense"));
    const expenses = projection.entries.filter((e) => e.type === "expense");
    expect(expenses[0]?.amountMinor).toBeGreaterThanOrEqual(
      expenses[expenses.length - 1]?.amountMinor ?? 0n,
    );
  });

  it("carries the currency and window size on the projection", () => {
    const projection = composeBudgetProjection(baseInput());
    expect(projection.currency).toBe("PEN");
    expect(projection.windowMonths).toBe(6);
    expect(projection.uncategorizedRatioPercent).toBe(0);
  });
});
