import { describe, expect, it, vi } from "vitest";

import { WorkspaceId } from "../../shared-kernel/index.js";
import { PeriodClose } from "../domain/period-close.js";
import type { WeeklyCashFlowDayTotals } from "./ports/weekly-cash-flow-report.port.js";
import { GetWeeklyCashFlowUseCase } from "./get-weekly-cash-flow.use-case.js";

const wsResult = WorkspaceId.create("ws-1");
if (!wsResult.ok) throw new Error("setup failed");
const ws = wsResult.value;

const clock = (iso: string) => ({ now: () => new Date(iso) });

function closesReturning(stored: PeriodClose[]) {
  return {
    async findActiveByPeriod(
      workspaceId: WorkspaceId,
      currency: string,
      periodStart: string,
    ) {
      return (
        stored.find(
          (c) =>
            c.workspaceId.equals(workspaceId) &&
            c.currency === currency &&
            c.periodStart === periodStart &&
            c.supersededAt === null,
        ) ?? null
      );
    },
  };
}

function row(
  businessDate: string,
  incomeMinor: bigint,
  expenseMinor: bigint,
): WeeklyCashFlowDayTotals {
  return { businessDate, incomeMinor, expenseMinor };
}

const baseCommand = {
  workspaceId: ws,
  currency: "EUR",
  year: 2026,
  month: 10,
  timezone: "UTC",
};

function useCaseWith(
  rows: WeeklyCashFlowDayTotals[],
  closes: PeriodClose[] = [],
  now = "2026-10-15T12:00:00Z",
) {
  const query = {
    dailyTotals: vi.fn(async () => rows),
  };
  const useCase = new GetWeeklyCashFlowUseCase(
    closesReturning(closes),
    query,
    clock(now),
  );
  return { useCase, query };
}

describe("GetWeeklyCashFlowUseCase", () => {
  it("resolves a running month to the rolling 30-day window and queries its exact bounds", async () => {
    const { useCase, query } = useCaseWith([]);

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.period).toEqual({
      from: "2026-09-16",
      to: "2026-10-15",
      currency: "EUR",
      periodStatus: "provisional",
    });
    expect(query.dailyTotals).toHaveBeenCalledWith(
      ws,
      "EUR",
      "2026-09-16",
      "2026-10-15",
    );
  });

  it("returns five Monday-Sunday buckets for the rolling window with clipped ends flagged partial", async () => {
    const { useCase } = useCaseWith([
      row("2026-09-16", 100_00n, 40_00n),
      row("2026-10-15", 0n, 5_00n),
    ]);

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.weeks).toHaveLength(5);
    expect(result.value.weeks[0]).toEqual({
      from: "2026-09-16",
      to: "2026-09-20",
      income: "100.00",
      expense: "40.00",
      netFlow: "60.00",
      isPartial: true,
    });
    expect(result.value.weeks[4]).toEqual({
      from: "2026-10-12",
      to: "2026-10-15",
      income: "0.00",
      expense: "5.00",
      netFlow: "-5.00",
      isPartial: true,
    });
    expect(
      result.value.weeks.slice(1, 4).every((week) => !week.isPartial),
    ).toBe(true);
  });

  it("zero-fills buckets without transactions", async () => {
    const { useCase } = useCaseWith([]);

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.weeks.length).toBeGreaterThan(0);
    for (const week of result.value.weeks) {
      expect(week.income).toBe("0.00");
      expect(week.expense).toBe("0.00");
      expect(week.netFlow).toBe("0.00");
    }
  });

  it("uses the full calendar month for a finished month without close", async () => {
    const { useCase, query } = useCaseWith([]);

    const result = await useCase.execute({ ...baseCommand, month: 9 });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.period).toEqual({
      from: "2026-09-01",
      to: "2026-09-30",
      currency: "EUR",
      periodStatus: "provisional",
    });
    expect(query.dailyTotals).toHaveBeenCalledWith(
      ws,
      "EUR",
      "2026-09-01",
      "2026-09-30",
    );
    expect(result.value.weeks[0]?.from).toBe("2026-09-01");
    expect(result.value.weeks.at(-1)?.to).toBe("2026-09-30");
  });

  it("marks the period closed when an active close exists", async () => {
    const close = PeriodClose.reconstitute({
      id: "close-1",
      workspaceId: ws,
      currency: "EUR",
      periodStart: "2026-09-01",
      periodEnd: "2026-09-30",
      timezone: "UTC",
      integrityDeclared: true,
      closedAt: new Date("2026-10-01T10:00:00Z"),
      invalidatedAt: null,
      supersededAt: null,
      createdAt: new Date("2026-10-01T10:00:00Z"),
    });
    const { useCase } = useCaseWith([], [close]);

    const result = await useCase.execute({ ...baseCommand, month: 9 });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.period.periodStatus).toBe("closed");
  });

  it("propagates period resolution errors without querying", async () => {
    const { useCase, query } = useCaseWith([]);

    const result = await useCase.execute({ ...baseCommand, currency: "eur" });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("CURRENCY_INVALID_CODE");
    expect(query.dailyTotals).not.toHaveBeenCalled();
  });

  it("scopes the query to the requested currency with no consolidation", async () => {
    const { useCase, query } = useCaseWith([]);

    await useCase.execute({ ...baseCommand, currency: "USD" });

    expect(query.dailyTotals).toHaveBeenCalledWith(
      ws,
      "USD",
      expect.any(String),
      expect.any(String),
    );
  });
});
