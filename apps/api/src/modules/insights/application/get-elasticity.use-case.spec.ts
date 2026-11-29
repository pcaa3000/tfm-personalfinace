import { describe, expect, it, vi } from "vitest";

import { WorkspaceId } from "../../shared-kernel/index.js";
import { GetElasticityUseCase } from "./get-elasticity.use-case.js";
import type { CategoryMonthTotalRow } from "./ports/category-monthly-totals.port.js";

const wsResult = WorkspaceId.create("ws-el-1");
if (!wsResult.ok) throw new Error("setup failed");
const ws = wsResult.value;

const clock = (iso: string) => ({ now: () => new Date(iso) });

function row(
  overrides: Partial<CategoryMonthTotalRow> = {},
): CategoryMonthTotalRow {
  return {
    categoryId: "cat-food",
    categoryKey: "food",
    categoryLabel: "Comida",
    nature: "essential",
    month: "2026-08",
    totalMinor: 20_000n,
    transactionCount: 2,
    ...overrides,
  };
}

const baseCommand = {
  workspaceId: ws,
  currency: "EUR",
  timezone: "UTC",
};

function useCaseWith(rows: CategoryMonthTotalRow[]) {
  const query = {
    expenseTotalsPerCategoryMonth: vi.fn(async () => rows),
  };
  const useCase = new GetElasticityUseCase(
    query,
    clock("2026-09-15T12:00:00Z"),
  );
  return { useCase, query };
}

// Fixed clock 2026-09-15 UTC: the default 12-month lookback resolves to
// the last 12 COMPLETE months — the running month (2026-09) never
// enters the series.
const FROM = "2025-09-01";
const TO = "2026-08-31";

describe("GetElasticityUseCase", () => {
  it("echoes currency, the completed-months window and lookbackMonths with an empty category list", async () => {
    const { useCase, query } = useCaseWith([]);

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toEqual({
      currency: "EUR",
      window: { from: FROM, to: TO },
      lookbackMonths: 12,
      categories: [],
    });
    expect(query.expenseTotalsPerCategoryMonth).toHaveBeenCalledWith(
      ws,
      "EUR",
      FROM,
      TO,
    );
  });

  it("rejects an invalid currency before touching the port", async () => {
    const { useCase, query } = useCaseWith([]);

    const result = await useCase.execute({
      ...baseCommand,
      currency: "EU",
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("CURRENCY_INVALID_CODE");
    expect(
      query.expenseTotalsPerCategoryMonth,
    ).not.toHaveBeenCalled();
  });

  it.each([0, 121, 1.5, -3])(
    "rejects lookbackMonths %s as LOOKBACK_INVALID",
    async (lookbackMonths) => {
      const { useCase, query } = useCaseWith([]);

      const result = await useCase.execute({
        ...baseCommand,
        lookbackMonths,
      });

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe("LOOKBACK_INVALID");
      expect(
        query.expenseTotalsPerCategoryMonth,
      ).not.toHaveBeenCalled();
    },
  );

  it("rejects an invalid timezone as TIMEZONE_INVALID", async () => {
    const { useCase, query } = useCaseWith([]);

    const result = await useCase.execute({
      ...baseCommand,
      timezone: "Mars/Olympus",
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("TIMEZONE_INVALID");
    expect(
      query.expenseTotalsPerCategoryMonth,
    ).not.toHaveBeenCalled();
  });

  it("honours an explicit lookbackMonths in the window and the view", async () => {
    const { useCase, query } = useCaseWith([]);

    const result = await useCase.execute({
      ...baseCommand,
      lookbackMonths: 3,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // 3 complete months before 2026-09: Jun/Jul/Aug 2026.
    expect(result.value.window).toEqual({
      from: "2026-06-01",
      to: "2026-08-31",
    });
    expect(result.value.lookbackMonths).toBe(3);
    expect(query.expenseTotalsPerCategoryMonth).toHaveBeenCalledWith(
      ws,
      "EUR",
      "2026-06-01",
      "2026-08-31",
    );
  });

  it("classifies a flat 12-month category as rigid with full confidence and zero cut ceiling", async () => {
    const months = [
      "2025-09",
      "2025-10",
      "2025-11",
      "2025-12",
      "2026-01",
      "2026-02",
      "2026-03",
      "2026-04",
      "2026-05",
      "2026-06",
      "2026-07",
      "2026-08",
    ];
    const { useCase } = useCaseWith(
      months.map((month) => row({ month, totalMinor: 20_000n })),
    );

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.categories).toEqual([
      {
        categoryId: "cat-food",
        key: "food",
        label: "Comida",
        nature: "essential",
        elasticity: "rigid",
        confidence: "full",
        flexibility: "0.00",
        suggestedCutCeiling: "0.00",
        typicalMonth: "200.00",
        minMonth: "200.00",
        maxMonth: "200.00",
        monthsObserved: 12,
        monthsInWindow: 12,
        months: months.map((month) => ({ month, total: "200.00" })),
      },
    ]);
  });

  it("classifies a single-month intermittent category as flexible with degraded confidence", async () => {
    const { useCase } = useCaseWith([
      row({
        categoryId: "cat-travel",
        categoryKey: "travel",
        categoryLabel: "Viajes",
        nature: "discretionary",
        month: "2026-03",
        totalMinor: 24_000n,
        transactionCount: 1,
      }),
    ]);

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.categories).toEqual([
      {
        categoryId: "cat-travel",
        key: "travel",
        label: "Viajes",
        nature: "discretionary",
        elasticity: "flexible",
        confidence: "degraded",
        flexibility: "331.66",
        suggestedCutCeiling: "20.00",
        typicalMonth: "20.00",
        minMonth: "0.00",
        maxMonth: "240.00",
        monthsObserved: 1,
        monthsInWindow: 12,
        months: [{ month: "2026-03", total: "240.00" }],
      },
    ]);
  });

  it("classifies a moderately varying category as semi_flexible", async () => {
    const { useCase } = useCaseWith([
      row({ month: "2026-07", totalMinor: 11_000n }),
      row({ month: "2026-08", totalMinor: 9_000n }),
    ]);

    const result = await useCase.execute({
      ...baseCommand,
      lookbackMonths: 2,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const category = result.value.categories[0];
    expect(category?.elasticity).toBe("semi_flexible");
    expect(category?.confidence).toBe("full");
    expect(category?.flexibility).toBe("10.00");
    expect(category?.typicalMonth).toBe("100.00");
    expect(category?.suggestedCutCeiling).toBe("10.00");
  });

  it("folds NULL-category and uncategorized-nature rows into one uncategorized bucket", async () => {
    const { useCase } = useCaseWith([
      row({
        categoryId: null,
        categoryKey: null,
        categoryLabel: null,
        nature: null,
        month: "2026-07",
        totalMinor: 5_000n,
      }),
      row({
        categoryId: "cat-sys-uncat",
        categoryKey: "uncategorized",
        categoryLabel: "Sin categorizar",
        nature: "uncategorized",
        month: "2026-08",
        totalMinor: 3_000n,
      }),
    ]);

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.categories).toHaveLength(1);
    const bucket = result.value.categories[0];
    expect(bucket?.categoryId).toBeNull();
    expect(bucket?.key).toBe("uncategorized");
    expect(bucket?.nature).toBe("uncategorized");
    expect(bucket?.monthsObserved).toBe(2);
    expect(bucket?.months).toEqual([
      { month: "2026-07", total: "50.00" },
      { month: "2026-08", total: "30.00" },
    ]);
  });

  it("orders flexible first, then semi_flexible, then rigid, breaking ties by suggested cut descending", async () => {
    const { useCase } = useCaseWith([
      // rigid, 12 flat months
      ...[
        "2025-09",
        "2025-10",
        "2025-11",
        "2025-12",
        "2026-01",
        "2026-02",
        "2026-03",
        "2026-04",
        "2026-05",
        "2026-06",
        "2026-07",
        "2026-08",
      ].map((month) =>
        row({
          categoryId: "cat-rent",
          categoryKey: "rent",
          categoryLabel: "Alquiler",
          month,
          totalMinor: 90_000n,
        }),
      ),
      // flexible, single big month
      row({
        categoryId: "cat-travel",
        categoryKey: "travel",
        categoryLabel: "Viajes",
        month: "2026-02",
        totalMinor: 24_000n,
      }),
      // flexible too, with a higher suggested cut (60000/12 = 5000 >
      // travel's 2000) — wins the same-elasticity tie-break.
      row({
        categoryId: "cat-gadgets",
        categoryKey: "gadgets",
        categoryLabel: "Gadgets",
        month: "2026-05",
        totalMinor: 60_000n,
      }),
      // semi_flexible: 10 months at 100.00 + 200.00 + 50.00 →
      // CV 30.72% (domain case), full 12-month coverage.
      ...[
        "2025-09",
        "2025-10",
        "2025-11",
        "2025-12",
        "2026-01",
        "2026-02",
        "2026-03",
        "2026-04",
        "2026-05",
        "2026-06",
      ].map((month) =>
        row({
          categoryId: "cat-food",
          categoryKey: "food",
          categoryLabel: "Comida",
          month,
          totalMinor: 10_000n,
        }),
      ),
      row({
        categoryId: "cat-food",
        categoryKey: "food",
        categoryLabel: "Comida",
        month: "2026-07",
        totalMinor: 20_000n,
      }),
      row({
        categoryId: "cat-food",
        categoryKey: "food",
        categoryLabel: "Comida",
        month: "2026-08",
        totalMinor: 5_000n,
      }),
    ]);

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.categories.map((c) => c.key)).toEqual([
      "gadgets",
      "travel",
      "food",
      "rent",
    ]);
    expect(
      result.value.categories.map((c) => c.elasticity),
    ).toEqual(["flexible", "flexible", "semi_flexible", "rigid"]);
    // The flexible tie-break is the suggested cut, descending.
    expect(result.value.categories[0]?.suggestedCutCeiling).toBe("50.00");
    expect(result.value.categories[1]?.suggestedCutCeiling).toBe("20.00");
  });
});
