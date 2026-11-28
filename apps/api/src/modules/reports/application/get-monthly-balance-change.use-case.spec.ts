import { describe, expect, it, vi } from "vitest";

import { WorkspaceId } from "../../shared-kernel/index.js";
import { PeriodClose } from "../domain/period-close.js";
import type { MonthlyBalanceChangeTotals } from "./ports/monthly-balance-change-report.port.js";
import { GetMonthlyBalanceChangeUseCase } from "./get-monthly-balance-change.use-case.js";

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

const ZERO_TOTALS: MonthlyBalanceChangeTotals = {
  initialBalanceMinor: 0n,
  netBeforeMinor: 0n,
  netWithinMinor: 0n,
};

const baseCommand = {
  workspaceId: ws,
  currency: "EUR",
  timezone: "UTC",
};

function useCaseWith(
  totals: MonthlyBalanceChangeTotals = ZERO_TOTALS,
  closes: PeriodClose[] = [],
  now = "2026-10-15T12:00:00Z",
) {
  const query = {
    balanceChangeTotals: vi.fn(async () => totals),
  };
  const useCase = new GetMonthlyBalanceChangeUseCase(
    closesReturning(closes),
    query,
    clock(now),
  );
  return { useCase, query };
}

describe("GetMonthlyBalanceChangeUseCase", () => {
  it("resolves the previous complete calendar month and queries its exact inclusive bounds", async () => {
    const { useCase, query } = useCaseWith();

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.period).toEqual({
      from: "2026-09-01",
      to: "2026-09-30",
      currency: "EUR",
      periodStatus: "provisional",
    });
    expect(query.balanceChangeTotals).toHaveBeenCalledWith(
      ws,
      "EUR",
      "2026-09-01",
      "2026-09-30",
    );
  });

  it("rolls the previous month across the year boundary", async () => {
    const { useCase, query } = useCaseWith(
      ZERO_TOTALS,
      [],
      "2026-01-10T12:00:00Z",
    );

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.period.from).toBe("2025-12-01");
    expect(result.value.period.to).toBe("2025-12-31");
    expect(query.balanceChangeTotals).toHaveBeenCalledWith(
      ws,
      "EUR",
      "2025-12-01",
      "2025-12-31",
    );
  });

  it("anchors the previous month to the workspace-local calendar date, not to UTC", async () => {
    // 2026-10-01T02:00:00Z is still 2026-09-30 in America/Lima (UTC-5):
    // the running local month is September, so the previous complete
    // month is August — in UTC the same instant already lives in
    // October, where the previous month would be September.
    const { useCase, query } = useCaseWith(
      ZERO_TOTALS,
      [],
      "2026-10-01T02:00:00Z",
    );

    const result = await useCase.execute({
      ...baseCommand,
      timezone: "America/Lima",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.period.from).toBe("2026-08-01");
    expect(result.value.period.to).toBe("2026-08-31");
    expect(query.balanceChangeTotals).toHaveBeenCalledWith(
      ws,
      "EUR",
      "2026-08-01",
      "2026-08-31",
    );
  });

  it("uses the first local day of the month as proof the previous month is complete", async () => {
    // Local 2026-10-01: September just completed — it is the previous
    // month even though not a single October day has passed yet.
    const { useCase } = useCaseWith(ZERO_TOTALS, [], "2026-10-01T12:00:00Z");

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.period.from).toBe("2026-09-01");
    expect(result.value.period.to).toBe("2026-09-30");
  });

  it("marks the period closed when an active close exists for the previous month", async () => {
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
    const { useCase } = useCaseWith(ZERO_TOTALS, [close]);

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.period.periodStatus).toBe("closed");
  });

  it("marks the period provisional when the close of the previous month went stale", async () => {
    const stale = PeriodClose.reconstitute({
      id: "close-1",
      workspaceId: ws,
      currency: "EUR",
      periodStart: "2026-09-01",
      periodEnd: "2026-09-30",
      timezone: "UTC",
      integrityDeclared: true,
      closedAt: new Date("2026-10-01T10:00:00Z"),
      invalidatedAt: new Date("2026-10-02T10:00:00Z"),
      supersededAt: null,
      createdAt: new Date("2026-10-01T10:00:00Z"),
    });
    const { useCase } = useCaseWith(ZERO_TOTALS, [stale]);

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.period.periodStatus).toBe("provisional");
  });

  it("maps the query totals to opening, closing and signed difference", async () => {
    const { useCase } = useCaseWith({
      initialBalanceMinor: 1000_00n,
      netBeforeMinor: 200_00n,
      netWithinMinor: -150_50n,
    });

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.openingBalance).toBe("1200.00");
    expect(result.value.closingBalance).toBe("1049.50");
    expect(result.value.difference).toBe("-150.50");
  });

  it("scopes the query to the requested currency with no consolidation", async () => {
    const { useCase, query } = useCaseWith();

    await useCase.execute({ ...baseCommand, currency: "USD" });

    expect(query.balanceChangeTotals).toHaveBeenCalledWith(
      ws,
      "USD",
      expect.any(String),
      expect.any(String),
    );
  });

  it("rejects an invalid currency without querying", async () => {
    const { useCase, query } = useCaseWith();

    const result = await useCase.execute({ ...baseCommand, currency: "eur" });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("CURRENCY_INVALID_CODE");
    expect(query.balanceChangeTotals).not.toHaveBeenCalled();
  });

  it("rejects an invalid timezone without querying", async () => {
    const { useCase, query } = useCaseWith();

    const result = await useCase.execute({
      ...baseCommand,
      timezone: "not-a-timezone",
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("TIMEZONE_INVALID");
    expect(query.balanceChangeTotals).not.toHaveBeenCalled();
  });
});
