import { describe, expect, it, vi } from "vitest";

import type { Clock, CurrencyTotals } from "../../ledger/index.js";
import { DomainError, WorkspaceId, err } from "../../shared-kernel/index.js";
import type { ForecastSnapshot } from "./ports/forecast-snapshot-repository.port.js";
import type { LedgerHead } from "./ports/ledger-head-query.port.js";
import type { RecurringFlowLine } from "./ports/recurring-flows-query.port.js";
import { GetForecastUseCase } from "./get-forecast.use-case.js";

const wsResult = WorkspaceId.create("ws-fc-1");
if (!wsResult.ok) throw new Error("setup failed");
const ws = wsResult.value;

const clock = (iso: string): Clock => ({ now: () => new Date(iso) });

let seq = 0;
function line(overrides: Partial<RecurringFlowLine> = {}): RecurringFlowLine {
  seq += 1;
  return {
    transactionId: `tx-fc-${seq}`,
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

// Fixed clock 2026-09-15 UTC: snapshotDate 2026-09-15, lookback window
// [2025-09-15, 2026-09-15] — 366 inclusive days.
const SNAPSHOT_DATE = "2026-09-15";
const WINDOW = { from: "2025-09-15", to: "2026-09-15" };
const WINDOW_DAYS = 366;

const HEAD: LedgerHead = {
  confirmedCount: 3,
  latestConfirmedTransactionId: "tx-head-3",
  revisionCount: 1,
};

// Documented derivation (S3): the cache-key hash is the SHA-256 of this
// canonical ledger-head string — a new confirmed transaction changes
// confirmedCount/latestId, a void or a revision changes revisionCount.
const HEAD_INPUT = "tfm-forecast-head:v1|3|tx-head-3|1";
const EXPECTED_HASH = `h:${HEAD_INPUT}|h30`; // horizon in key (R1-1/R3)

const START_TOTALS: CurrencyTotals = {
  currency: "EUR",
  initialBalanceMinor: 100_000n,
  incomeMinor: 0n,
  expenseMinor: 0n,
};

function makeUseCase(options: {
  lines?: RecurringFlowLine[];
  totals?: CurrencyTotals[];
  head?: LedgerHead;
  snapshot?: ForecastSnapshot | null;
  now?: string;
}) {
  const flowsQuery = {
    confirmedFlowLines: vi.fn(async () => options.lines ?? []),
  };
  const balanceQuery = {
    sumByCurrency: vi.fn(async () => options.totals ?? []),
  };
  const ledgerHead = {
    head: vi.fn(async () => options.head ?? HEAD),
  };
  const snapshots = {
    find: vi.fn(async () => options.snapshot ?? null),
    save: vi.fn(async () => undefined),
  };
  const hasher = {
    sha256Hex: vi.fn(
      (bytes: Uint8Array) => `h:${new TextDecoder().decode(bytes)}`,
    ),
  };
  const useCase = new GetForecastUseCase(
    flowsQuery,
    balanceQuery,
    ledgerHead,
    snapshots,
    hasher,
    clock(options.now ?? "2026-09-15T12:00:00Z"),
  );
  return { useCase, flowsQuery, balanceQuery, ledgerHead, snapshots, hasher };
}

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

/** Monthly fixed salary of 3000.00 — 4 stable occurrences 30d apart. */
function salaryLines(): RecurringFlowLine[] {
  return series(everyDays("2026-06-03", 30, 4), {
    kind: "income",
    merchant: "acme corp",
    amountMinor: 300_000n,
  });
}

function dec(value: string): number {
  return Number.parseFloat(value);
}

describe("GetForecastUseCase", () => {
  it("returns the stored snapshot payload marked cached:true without recomputing", async () => {
    const payload = { sentinel: "stored-forecast", days: [], horizonDays: 30 };
    const snapshot: ForecastSnapshot = {
      workspaceId: ws,
      currency: "EUR",
      snapshotDate: SNAPSHOT_DATE,
      lastTxHash: EXPECTED_HASH,
      payload,
      createdAt: new Date("2026-09-15T12:00:00Z"),
    };
    const { useCase, flowsQuery, balanceQuery, snapshots } = makeUseCase({
      snapshot,
      lines: salaryLines(),
    });

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.cached).toBe(true);
    expect(result.value.forecast).toEqual(payload);
    // The natural key is derived from the ledger head before the lookup.
    expect(snapshots.find).toHaveBeenCalledWith({
      workspaceId: ws,
      currency: "EUR",
      snapshotDate: SNAPSHOT_DATE,
      lastTxHash: EXPECTED_HASH,
    });
    // No recompute on a hit — the radar and balance reads never ran.
    expect(flowsQuery.confirmedFlowLines).not.toHaveBeenCalled();
    expect(balanceQuery.sumByCurrency).not.toHaveBeenCalled();
    expect(snapshots.save).not.toHaveBeenCalled();
  });

  it("does not serve a 30-day snapshot for a 60-day request (R1-1/R3 horizon in key)", async () => {
    const { useCase, snapshots } = makeUseCase({
      snapshot: {
        workspaceId: ws,
        currency: "EUR",
        snapshotDate: SNAPSHOT_DATE,
        lastTxHash: EXPECTED_HASH,
        payload: { horizonDays: 30, days: [] },
        createdAt: new Date(),
      },
      lines: salaryLines(),
      totals: [START_TOTALS],
    });

    const result = await useCase.execute({ ...baseCommand, horizonDays: 60 });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.forecast.horizonDays).toBe(60);
    // Horizon-aware hash + payload guard force a recompute.
    expect(snapshots.find).toHaveBeenCalledWith(
      expect.objectContaining({ lastTxHash: `h:${HEAD_INPUT}|h60` }),
    );
    expect(result.value.forecast.days.length).toBe(60);
  });

  it("computes, persists and returns cached:false on a snapshot miss", async () => {
    const { useCase, snapshots } = makeUseCase({
      lines: salaryLines(),
      totals: [START_TOTALS],
    });

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.cached).toBe(false);
    expect(snapshots.save).toHaveBeenCalledTimes(1);
    expect(snapshots.save).toHaveBeenCalledWith({
      workspaceId: ws,
      currency: "EUR",
      snapshotDate: SNAPSHOT_DATE,
      lastTxHash: EXPECTED_HASH,
      payload: result.value.forecast,
    });
  });

  it("derives lastTxHash from the ledger-head aggregates (count | latest id | revisions)", async () => {
    const { useCase, hasher } = makeUseCase({ totals: [START_TOTALS] });

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const encoded = hasher.sha256Hex.mock.calls[0]?.[0];
    expect(new TextDecoder().decode(encoded)).toBe(`${HEAD_INPUT}|h30`);
    expect(result.value.forecast.lastTxHash).toBe(EXPECTED_HASH);
  });

  it("invalidates the key when the ledger head changes (void/revision bump)", async () => {
    const { useCase, snapshots } = makeUseCase({
      head: { confirmedCount: 2, latestConfirmedTransactionId: "tx-head-2", revisionCount: 2 },
      totals: [START_TOTALS],
    });

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(snapshots.find).toHaveBeenCalledWith(
      expect.objectContaining({
        lastTxHash: "h:tfm-forecast-head:v1|2|tx-head-2|2|h30",
      }),
    );
    expect(result.value.forecast.lastTxHash).toBe(
      "h:tfm-forecast-head:v1|2|tx-head-2|2|h30",
    );
  });

  it("uses the workspace-local today as snapshotDate (timezone-aware)", async () => {
    const { useCase, snapshots } = makeUseCase({
      // 2026-09-15T02:00Z is still 2026-09-14 in America/Lima.
      now: "2026-09-15T02:00:00Z",
      totals: [START_TOTALS],
    });

    const result = await useCase.execute({
      ...baseCommand,
      timezone: "America/Lima",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.forecast.snapshotDate).toBe("2026-09-14");
    expect(snapshots.find).toHaveBeenCalledWith(
      expect.objectContaining({ snapshotDate: "2026-09-14" }),
    );
  });

  it("reports full input traceability — horizon, seed, trajectories, start balance, groups", async () => {
    const { useCase } = makeUseCase({
      lines: salaryLines(),
      totals: [START_TOTALS],
    });

    const result = await useCase.execute({ ...baseCommand, horizonDays: 30 });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const forecast = result.value.forecast;
    expect(forecast.currency).toBe("EUR");
    expect(forecast.snapshotDate).toBe(SNAPSHOT_DATE);
    expect(forecast.horizonDays).toBe(30);
    expect(forecast.trajectories).toBe(1000);
    expect(typeof forecast.seed).toBe("number");
    expect(forecast.startBalance).toBe("1000.00");
    expect(forecast.window).toEqual(WINDOW);
    expect(forecast.lookbackMonths).toBe(12);
    expect(forecast.groups).toEqual([
      expect.objectContaining({
        key: "acme corp",
        kind: "income",
        classification: "fixed",
        cadence: "monthly",
      }),
    ]);
  });

  it("is deterministic — the same inputs produce the same seed and bands", async () => {
    // Salary (fixed) + an unstable-amount expense group (variable, so
    // the seeded PRNG path is exercised too — not just the projections).
    const lines = [
      ...salaryLines(),
      ...["2026-06-20", "2026-07-19", "2026-08-05", "2026-09-11"].map(
        (businessDate, index) =>
          line({
            transactionId: `tx-var-${index}`,
            merchant: "caprichos",
            amountMinor: index % 2 === 0 ? 4_000n : 6_000n,
            businessDate,
          }),
      ),
    ];
    const first = makeUseCase({ lines, totals: [START_TOTALS] });
    const second = makeUseCase({ lines, totals: [START_TOTALS] });

    const a = await first.useCase.execute(baseCommand);
    const b = await second.useCase.execute(baseCommand);

    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(a.value.forecast).toEqual(b.value.forecast);
  });

  it("projects a fixed monthly income deterministically at its cadence dates", async () => {
    const { useCase } = makeUseCase({
      lines: salaryLines(),
      totals: [START_TOTALS],
    });

    const result = await useCase.execute({ ...baseCommand, horizonDays: 30 });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const forecast = result.value.forecast;
    expect(forecast.fixedProjections).toEqual([
      {
        key: "acme corp",
        kind: "income",
        cadenceDays: 30,
        amount: "3000.00",
        // Last occurrence 2026-09-01 + 30 days; +30 again lands past the
        // 30-day horizon (2026-10-15 is day 30, next hit is 2026-10-31).
        dates: ["2026-10-01"],
      },
    ]);
    // 2026-10-01 is day 16 of the horizon.
    expect(forecast.days[14]).toEqual({
      date: "2026-09-30",
      p20: "1000.00",
      p50: "1000.00",
      p90: "1000.00",
    });
    expect(forecast.days[15]).toEqual({
      date: "2026-10-01",
      p20: "4000.00",
      p50: "4000.00",
      p90: "4000.00",
    });
    expect(forecast.days[29]?.p50).toBe("4000.00");
    expect(forecast.negativeTrajectories).toBe(0);
    expect(forecast.probabilityBelowZero).toBe("0.0000");
  });

  it("projects two salary occurrences inside a 60-day horizon", async () => {
    const { useCase } = makeUseCase({
      lines: salaryLines(),
      totals: [START_TOTALS],
    });

    const result = await useCase.execute({ ...baseCommand, horizonDays: 60 });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const forecast = result.value.forecast;
    expect(forecast.days).toHaveLength(60);
    expect(forecast.fixedProjections[0]?.dates).toEqual([
      "2026-10-01",
      "2026-10-31",
    ]);
    // 2026-10-31 is day 46: start + 2 salaries.
    expect(forecast.days[44]?.p50).toBe("4000.00");
    expect(forecast.days[45]?.p50).toBe("7000.00");
  });

  it("samples variable expenses from their empirical frequency and amounts", async () => {
    // Monthly-ish timing but unstable amounts (6000.00 > 1.30 x
    // 4000.00) keep the group variable — the engine samples it, never
    // projects it. Samples big enough that a single event dips a
    // 1000.00 start below zero.
    const dates = everyDays("2025-10-05", 30, 12);
    const { useCase } = makeUseCase({
      lines: dates.map((businessDate, index) =>
        line({
          transactionId: `tx-cap-${index}`,
          merchant: "caprichos",
          amountMinor: index % 2 === 0 ? 400_000n : 600_000n,
          businessDate,
        }),
      ),
      totals: [START_TOTALS],
    });

    const result = await useCase.execute({ ...baseCommand, horizonDays: 30 });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const forecast = result.value.forecast;
    expect(forecast.variableGroups).toEqual([
      {
        key: "caprichos",
        kind: "expense",
        occurrences: 12,
        windowDays: WINDOW_DAYS,
        // 12 events / 366 days, 4-decimal half-up.
        dailyProbability: "0.0328",
      },
    ]);
    expect(forecast.fixedProjections).toEqual([]);
    // Expense-only simulation: bands never exceed the start balance and
    // every percentile is non-increasing over the horizon.
    for (const [index, day] of forecast.days.entries()) {
      expect(dec(day.p20)).toBeLessThanOrEqual(dec(day.p50));
      expect(dec(day.p50)).toBeLessThanOrEqual(dec(day.p90));
      expect(dec(day.p90)).toBeLessThanOrEqual(1000);
      if (index > 0) {
        const prev = forecast.days[index - 1];
        expect(dec(day.p50)).toBeLessThanOrEqual(dec(prev?.p50 ?? "0"));
      }
    }
    // 4000.00/6000.00 expenses on a 1000.00 start: any sampled event
    // dips that trajectory below zero.
    expect(forecast.negativeTrajectories).toBeGreaterThan(0);
    expect(dec(forecast.probabilityBelowZero)).toBeGreaterThan(0);
    expect(dec(forecast.probabilityBelowZero)).toBeLessThanOrEqual(1);
  });

  it("returns flat bands at the start balance when history is empty", async () => {
    const { useCase } = makeUseCase({ lines: [], totals: [START_TOTALS] });

    const result = await useCase.execute({ ...baseCommand, horizonDays: 30 });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const forecast = result.value.forecast;
    expect(forecast.startBalance).toBe("1000.00");
    expect(forecast.groups).toEqual([]);
    expect(forecast.fixedProjections).toEqual([]);
    expect(forecast.variableGroups).toEqual([]);
    expect(forecast.days).toHaveLength(30);
    for (const day of forecast.days) {
      expect(day).toEqual({
        date: day.date,
        p20: "1000.00",
        p50: "1000.00",
        p90: "1000.00",
      });
    }
    expect(forecast.negativeTrajectories).toBe(0);
    expect(forecast.probabilityBelowZero).toBe("0.0000");
  });

  it("reports every trajectory negative when the start balance is already below zero", async () => {
    const { useCase } = makeUseCase({
      lines: [],
      totals: [
        {
          currency: "EUR",
          initialBalanceMinor: -50_000n,
          incomeMinor: 0n,
          expenseMinor: 0n,
        },
      ],
    });

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.forecast.startBalance).toBe("-500.00");
    expect(result.value.forecast.negativeTrajectories).toBe(1000);
    expect(result.value.forecast.probabilityBelowZero).toBe("1.0000");
  });

  it("starts at 0.00 when the workspace holds no row for the currency", async () => {
    const { useCase } = makeUseCase({
      lines: [],
      totals: [
        {
          currency: "USD",
          initialBalanceMinor: 7_000n,
          incomeMinor: 0n,
          expenseMinor: 0n,
        },
      ],
    });

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.forecast.startBalance).toBe("0.00");
  });

  it("keeps the variable event probability at most one event per group per day", async () => {
    // One single-occurrence variable group — frequency 1/366/day.
    const { useCase } = makeUseCase({
      lines: [
        line({ transactionId: "tx-solo", merchant: "una vez", amountMinor: 900n }),
      ],
      totals: [START_TOTALS],
    });

    const result = await useCase.execute({ ...baseCommand, horizonDays: 30 });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const forecast = result.value.forecast;
    expect(forecast.variableGroups[0]).toEqual(
      expect.objectContaining({
        occurrences: 1,
        windowDays: WINDOW_DAYS,
        dailyProbability: "0.0027",
      }),
    );
    // A single 9.00 event at most: the worst band is start − 9.00.
    expect(dec(forecast.days[29]?.p20 ?? "0")).toBeGreaterThanOrEqual(991);
  });

  it.each([
    ["45", 45],
    ["0", 0],
    ["15", 15],
    ["a non-integer", 1.5],
  ])("rejects horizonDays=%s without touching the ledger", async (_label, horizonDays) => {
    const { useCase, ledgerHead } = makeUseCase({});

    const result = await useCase.execute({ ...baseCommand, horizonDays });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBeInstanceOf(DomainError);
      expect(result.error.code).toBe("HORIZON_INVALID");
    }
    expect(ledgerHead.head).not.toHaveBeenCalled();
  });

  it("defaults horizonDays to 30 when omitted", async () => {
    const { useCase } = makeUseCase({ totals: [START_TOTALS] });

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.forecast.horizonDays).toBe(30);
    expect(result.value.forecast.days).toHaveLength(30);
  });

  it("rejects an invalid currency without querying", async () => {
    const { useCase, ledgerHead } = makeUseCase({});

    const result = await useCase.execute({ ...baseCommand, currency: "EU" });

    expect(result.ok).toBe(false);
    expect(ledgerHead.head).not.toHaveBeenCalled();
  });

  it("rejects an invalid timezone without querying", async () => {
    const { useCase, ledgerHead } = makeUseCase({});

    const result = await useCase.execute({
      ...baseCommand,
      timezone: "Mars/Olympus",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("TIMEZONE_INVALID");
    }
    expect(ledgerHead.head).not.toHaveBeenCalled();
  });

  it("keeps income and expense variable groups signed correctly", async () => {
    // One variable income (big) + one variable expense (big) — bands
    // must be able to move in BOTH directions from the start.
    const dates = everyDays("2025-10-05", 30, 12);
    // Unstable amounts (1000.00 > 1.30 x 700.00) keep both groups variable.
    const jitter = (index: number) => (index % 2 === 0 ? 70_000n : 100_000n);
    const { useCase } = makeUseCase({
      lines: [
        ...dates.map((businessDate, index) =>
          line({
            transactionId: `tx-fre-${index}`,
            kind: "income",
            merchant: "freelance",
            amountMinor: jitter(index),
            businessDate,
          }),
        ),
        ...dates.map((businessDate, index) =>
          line({
            transactionId: `tx-cap2-${index}`,
            kind: "expense",
            merchant: "caprichos",
            amountMinor: jitter(index),
            businessDate,
          }),
        ),
      ],
      totals: [START_TOTALS],
    });

    const result = await useCase.execute({ ...baseCommand, horizonDays: 30 });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const last = result.value.forecast.days[29];
    expect(dec(last?.p20 ?? "0")).toBeLessThan(1000);
    expect(dec(last?.p90 ?? "0")).toBeGreaterThan(1000);
  });

  it("propagates nothing on a snapshot hit even when the use case would fail validation afterwards", async () => {
    // Guard: the cache key (and therefore the hit) is resolved before
    // the radar read — a stored payload short-circuits the compute path.
    const { useCase, snapshots } = makeUseCase({
      snapshot: {
        workspaceId: ws,
        currency: "EUR",
        snapshotDate: SNAPSHOT_DATE,
        lastTxHash: EXPECTED_HASH,
        payload: { cached: "payload", horizonDays: 30 },
        createdAt: new Date(),
      },
    });

    const result = await useCase.execute({ ...baseCommand, horizonDays: 30 });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.forecast).toEqual({ cached: "payload", horizonDays: 30 });
    expect(snapshots.save).not.toHaveBeenCalled();
  });
});

describe("GetForecastUseCase horizon boundary", () => {
  it("accepts exactly 30 and 60 days", async () => {
    for (const horizonDays of [30, 60]) {
      const { useCase } = makeUseCase({ totals: [START_TOTALS] });
      const result = await useCase.execute({ ...baseCommand, horizonDays });
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.forecast.days).toHaveLength(horizonDays);
      }
    }
  });

  it("returns a DomainError (not a throw) for an out-of-set horizon", async () => {
    const { useCase } = makeUseCase({});
    const result = await useCase.execute({ ...baseCommand, horizonDays: 31 });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(err(result.error).ok).toBe(false);
      expect(result.error.code).toBe("HORIZON_INVALID");
    }
  });
});
