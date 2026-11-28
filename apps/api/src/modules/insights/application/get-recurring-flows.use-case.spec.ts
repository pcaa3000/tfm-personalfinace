import { describe, expect, it, vi } from "vitest";

import { WorkspaceId } from "../../shared-kernel/index.js";
import type { RecurringFlowLine } from "./ports/recurring-flows-query.port.js";
import { GetRecurringFlowsUseCase } from "./get-recurring-flows.use-case.js";

const wsResult = WorkspaceId.create("ws-ins-1");
if (!wsResult.ok) throw new Error("setup failed");
const ws = wsResult.value;

const clock = (iso: string) => ({ now: () => new Date(iso) });

let seq = 0;
function line(overrides: Partial<RecurringFlowLine> = {}): RecurringFlowLine {
  seq += 1;
  return {
    transactionId: `tx-ins-${seq}`,
    kind: "expense",
    merchant: "cafe central",
    categoryId: "cat-cafe",
    categoryLabel: "Café",
    categoryKey: "cafe",
    amountMinor: 500n,
    businessDate: "2026-08-01",
    ...overrides,
  };
}

const baseCommand = {
  workspaceId: ws,
  currency: "EUR",
  timezone: "UTC",
};

function useCaseWith(lines: RecurringFlowLine[]) {
  const query = {
    confirmedFlowLines: vi.fn(async () => lines),
  };
  const useCase = new GetRecurringFlowsUseCase(
    query,
    clock("2026-09-15T12:00:00Z"),
  );
  return { useCase, query };
}

// Window for the fixed clock (2026-09-15 UTC): the default 12-month
// lookback resolves to [2025-09-15, 2026-09-15].
const DEFAULT_FROM = "2025-09-15";
const TO = "2026-09-15";

function everyDays(
  start: string,
  stepDays: number,
  count: number,
): string[] {
  const base = Date.parse(`${start}T00:00:00Z`);
  return Array.from({ length: count }, (_, index) =>
    new Date(base + index * stepDays * 86_400_000)
      .toISOString()
      .slice(0, 10),
  );
}

function series(
  dates: readonly string[],
  overrides: Partial<RecurringFlowLine> = {},
): RecurringFlowLine[] {
  return dates.map((businessDate, index) =>
    line({
      transactionId: `tx-${overrides.merchant ?? "m"}-${index}`,
      businessDate,
      ...overrides,
    }),
  );
}

describe("GetRecurringFlowsUseCase", () => {
  it("classifies a monthly salary as fixed income with cadence monthly", async () => {
    const { useCase } = useCaseWith(
      series(everyDays("2026-03-15", 30, 6), {
        kind: "income",
        merchant: "acme corp",
        amountMinor: 300_000n,
      }),
    );

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.currency).toBe("EUR");
    expect(result.value.window).toEqual({ from: DEFAULT_FROM, to: TO });
    expect(result.value.lookbackMonths).toBe(12);
    expect(result.value.groups).toEqual([
      {
        groupKind: "merchant",
        key: "acme corp",
        label: "acme corp",
        kind: "income",
        classification: "fixed",
        cadence: "monthly",
        typicalAmount: "3000.00",
        occurrences: 6,
        transactionIds: [
          "tx-acme corp-0",
          "tx-acme corp-1",
          "tx-acme corp-2",
          "tx-acme corp-3",
          "tx-acme corp-4",
          "tx-acme corp-5",
        ],
      },
    ]);
  });

  it("reads the default 12-month lookback window ending on the workspace-local today", async () => {
    const { useCase, query } = useCaseWith([]);

    await useCase.execute(baseCommand);

    expect(query.confirmedFlowLines).toHaveBeenCalledWith(
      ws,
      "EUR",
      DEFAULT_FROM,
      TO,
    );
  });

  it("honours a custom lookbackMonths window", async () => {
    const { useCase, query } = useCaseWith([]);

    const result = await useCase.execute({
      ...baseCommand,
      lookbackMonths: 6,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.lookbackMonths).toBe(6);
    expect(result.value.window).toEqual({ from: "2026-03-15", to: TO });
    expect(query.confirmedFlowLines).toHaveBeenCalledWith(
      ws,
      "EUR",
      "2026-03-15",
      TO,
    );
  });

  it("classifies a weekly charge as fixed with cadence weekly", async () => {
    const { useCase } = useCaseWith(
      series(everyDays("2026-07-01", 7, 5), {
        merchant: "gimnasio",
        amountMinor: 1_500n,
      }),
    );

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.groups).toEqual([
      expect.objectContaining({
        key: "gimnasio",
        kind: "expense",
        classification: "fixed",
        cadence: "weekly",
        typicalAmount: "15.00",
        occurrences: 5,
      }),
    ]);
  });

  it("classifies a biweekly charge as fixed with cadence biweekly", async () => {
    const { useCase } = useCaseWith(
      series(everyDays("2026-05-01", 14, 4), {
        merchant: "limpieza",
        amountMinor: 4_000n,
      }),
    );

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.groups).toEqual([
      expect.objectContaining({
        key: "limpieza",
        classification: "fixed",
        cadence: "biweekly",
      }),
    ]);
  });

  it("classifies a quarterly charge as fixed with cadence quarterly", async () => {
    const { useCase } = useCaseWith(
      series(
        ["2025-12-01", "2026-03-01", "2026-05-30", "2026-08-28"],
        { merchant: "seguro trimestral", amountMinor: 9_000n },
      ),
    );

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.groups).toEqual([
      expect.objectContaining({
        key: "seguro trimestral",
        classification: "fixed",
        cadence: "quarterly",
      }),
    ]);
  });

  it("keeps cadence but classifies variable when amounts are unstable (max > 1.30 x min)", async () => {
    const { useCase } = useCaseWith(
      series(everyDays("2026-03-15", 30, 6), {
        merchant: "restaurante",
        amountMinor: 1_000n,
      }).map((l, index) => ({
        ...l,
        // 10.00 vs 20.00 — a regular rhythm with unstable amounts.
        amountMinor: index % 2 === 0 ? 1_000n : 2_000n,
      })),
    );

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.groups).toEqual([
      expect.objectContaining({
        key: "restaurante",
        classification: "variable",
        cadence: "monthly",
      }),
    ]);
  });

  it("admits fixed at exactly max = 1.30 x min and rejects one minor unit above", async () => {
    const { useCase } = useCaseWith([
      ...series(everyDays("2026-06-01", 30, 3), {
        merchant: "stable-edge",
        amountMinor: 1_000n,
      }),
      // Same merchant, one charge at exactly 1.30x — still fixed.
      line({
        transactionId: "tx-edge-ok",
        merchant: "stable-edge",
        amountMinor: 1_300n,
        businessDate: "2026-09-01",
      }),
      ...series(everyDays("2026-06-01", 30, 3), {
        merchant: "unstable-edge",
        amountMinor: 1_000n,
      }),
      // Same merchant, one charge at 1.301x — just past the boundary.
      line({
        transactionId: "tx-edge-fail",
        merchant: "unstable-edge",
        amountMinor: 1_301n,
        businessDate: "2026-09-01",
      }),
    ]);

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const byKey = new Map(
      result.value.groups.map((g) => [g.key, g.classification]),
    );
    expect(byKey.get("stable-edge")).toBe("fixed");
    expect(byKey.get("unstable-edge")).toBe("variable");
  });

  it("classifies irregular dates as variable with cadence irregular", async () => {
    const { useCase } = useCaseWith(
      series(
        ["2026-01-05", "2026-02-28", "2026-04-01", "2026-05-20", "2026-08-02"],
        { merchant: "caprichos", amountMinor: 2_000n },
      ),
    );

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.groups).toEqual([
      expect.objectContaining({
        key: "caprichos",
        classification: "variable",
        cadence: "irregular",
      }),
    ]);
  });

  it("never classifies a group with fewer than three occurrences as fixed", async () => {
    const { useCase } = useCaseWith(
      series(everyDays("2026-08-01", 7, 2), {
        merchant: "gimnasio",
        amountMinor: 1_500n,
      }),
    );

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.groups).toEqual([
      expect.objectContaining({
        key: "gimnasio",
        classification: "variable",
        occurrences: 2,
      }),
    ]);
  });

  it("reports a single-occurrence group as variable/irregular", async () => {
    const { useCase } = useCaseWith([
      line({ transactionId: "tx-solo", merchant: "una vez", amountMinor: 900n }),
    ]);

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.groups).toEqual([
      expect.objectContaining({
        key: "una vez",
        classification: "variable",
        cadence: "irregular",
        occurrences: 1,
      }),
    ]);
  });

  it("falls back to the category key when merchant is NULL", async () => {
    const { useCase } = useCaseWith(
      series(everyDays("2026-05-10", 30, 4), {
        merchant: null,
        categoryId: "cat-renta",
        categoryLabel: "Renta",
        amountMinor: 80_000n,
      }),
    );

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.groups).toEqual([
      expect.objectContaining({
        groupKind: "category",
        key: "cat-renta",
        label: "Renta",
        classification: "fixed",
        cadence: "monthly",
        typicalAmount: "800.00",
      }),
    ]);
  });

  it("keeps income and expense groups separate for the same key", async () => {
    const { useCase } = useCaseWith([
      ...series(everyDays("2026-05-15", 30, 4), {
        kind: "income",
        merchant: "acme corp",
        amountMinor: 300_000n,
      }),
      ...series(everyDays("2026-05-15", 30, 4), {
        kind: "expense",
        merchant: "acme corp",
        amountMinor: 5_000n,
      }),
    ]);

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.groups.map((g) => [g.key, g.kind])).toEqual([
      ["acme corp", "expense"],
      ["acme corp", "income"],
    ]);
  });

  it("emits typicalAmount as a decimal string — the half-up median for an even count", async () => {
    const { useCase } = useCaseWith([
      line({ transactionId: "tx-m1", amountMinor: 50n }),
      line({
        transactionId: "tx-m2",
        amountMinor: 51n,
        businessDate: "2026-08-05",
      }),
    ]);

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Median of 50/51 = 25.5+25.5 → half-up 51 minor units = 0.51.
    expect(result.value.groups[0]?.typicalAmount).toBe("0.51");
  });

  it("sorts groups deterministically — expense before income, then occurrences desc, then key", async () => {
    const { useCase } = useCaseWith([
      ...series(everyDays("2026-05-15", 30, 5), {
        kind: "income",
        merchant: "acme corp",
        amountMinor: 300_000n,
      }),
      ...series(everyDays("2026-06-01", 30, 3), {
        kind: "expense",
        merchant: "beta sub",
        amountMinor: 999n,
      }),
      ...series(everyDays("2026-05-15", 30, 4), {
        kind: "expense",
        merchant: "alpha rent",
        amountMinor: 80_000n,
      }),
    ]);

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.groups.map((g) => g.key)).toEqual([
      "alpha rent",
      "beta sub",
      "acme corp",
    ]);
  });

  it("returns an empty group list when no confirmed flows exist", async () => {
    const { useCase } = useCaseWith([]);

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.groups).toEqual([]);
  });

  it("rejects an invalid timezone without querying", async () => {
    const { useCase, query } = useCaseWith([line()]);

    const result = await useCase.execute({
      ...baseCommand,
      timezone: "Mars/Olympus",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("TIMEZONE_INVALID");
    }
    expect(query.confirmedFlowLines).not.toHaveBeenCalled();
  });

  it("rejects an invalid currency without querying", async () => {
    const { useCase, query } = useCaseWith([line()]);

    const result = await useCase.execute({
      ...baseCommand,
      currency: "EU",
    });

    expect(result.ok).toBe(false);
    expect(query.confirmedFlowLines).not.toHaveBeenCalled();
  });

  it("rejects a non-positive lookbackMonths without querying", async () => {
    const { useCase, query } = useCaseWith([line()]);

    const result = await useCase.execute({
      ...baseCommand,
      lookbackMonths: 0,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("LOOKBACK_INVALID");
    }
    expect(query.confirmedFlowLines).not.toHaveBeenCalled();
  });
});
