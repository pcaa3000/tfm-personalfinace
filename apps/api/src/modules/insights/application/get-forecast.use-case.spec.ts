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
// v2→v3 (T20, S28): pre-T20 payloads lack the income/expense cumulative
// bands, so they must miss the key and recompute — same documented
// mechanism as the v1→v2 zero-crossing bump.
const HEAD_INPUT = "tfm-forecast-head:v3|3|tx-head-3|1";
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
        lastTxHash: "h:tfm-forecast-head:v3|2|tx-head-2|2|h30",
      }),
    );
    expect(result.value.forecast.lastTxHash).toBe(
      "h:tfm-forecast-head:v3|2|tx-head-2|2|h30",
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
    // 2026-10-01 is day 16 of the horizon. Strict shape incl. the
    // additive T20 bands: income is still zero before the salary hits.
    expect(forecast.days[14]).toEqual({
      date: "2026-09-30",
      p20: "1000.00",
      p50: "1000.00",
      p90: "1000.00",
      income: { p20: "0.00", p50: "0.00", p90: "0.00" },
      expense: { p20: "0.00", p50: "0.00", p90: "0.00" },
    });
    expect(forecast.days[15]).toEqual({
      date: "2026-10-01",
      p20: "4000.00",
      p50: "4000.00",
      p90: "4000.00",
      income: { p20: "3000.00", p50: "3000.00", p90: "3000.00" },
      expense: { p20: "0.00", p50: "0.00", p90: "0.00" },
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
        income: { p20: "0.00", p50: "0.00", p90: "0.00" },
        expense: { p20: "0.00", p50: "0.00", p90: "0.00" },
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

describe("GetForecastUseCase zero-crossing evidence (T17, S24, L61)", () => {
  /** Monthly fixed expense — occurrences exactly 30d apart ending on the snapshot date. */
  function monthlyExpenseLines(amountMinor: bigint): RecurringFlowLine[] {
    return ["2026-05-18", "2026-06-17", "2026-07-17", "2026-08-16", "2026-09-15"].map(
      (businessDate, index) =>
        line({
          transactionId: `tx-rent-${index}`,
          kind: "expense",
          merchant: "rent",
          amountMinor,
          businessDate,
        }),
    );
  }

  /** Weekly fixed expense — occurrences exactly 7d apart ending 2026-09-09. */
  function weeklyExpenseLines(amountMinor: bigint): RecurringFlowLine[] {
    return ["2026-08-12", "2026-08-19", "2026-08-26", "2026-09-02", "2026-09-09"].map(
      (businessDate, index) =>
        line({
          transactionId: `tx-week-${index}`,
          kind: "expense",
          merchant: "market",
          amountMinor,
          businessDate,
        }),
    );
  }

  function totalsFor(balanceMinor: bigint): CurrencyTotals[] {
    return [
      {
        currency: "EUR",
        initialBalanceMinor: balanceMinor,
        incomeMinor: 0n,
        expenseMinor: 0n,
      },
    ];
  }

  it("accepts a 90-day horizon end-to-end (L61 needs <=90 day visibility)", async () => {
    const { useCase } = makeUseCase({ totals: totalsFor(100_000n) });

    const result = await useCase.execute({ ...baseCommand, horizonDays: 90 });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.forecast.horizonDays).toBe(90);
    expect(result.value.forecast.days).toHaveLength(90);
  });

  it("detects a crossing exactly at day 30 when the balance lands on zero", async () => {
    // Monthly 100.00 expense, first hit at day 30; start 100.00 → exactly 0.00.
    const { useCase } = makeUseCase({
      lines: monthlyExpenseLines(10_000n),
      totals: totalsFor(10_000n),
    });

    const result = await useCase.execute({ ...baseCommand, horizonDays: 30 });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.forecast.days[29]?.p50).toBe("0.00");
    expect(result.value.forecast.zeroCrossing).toEqual({
      band: "p50",
      currency: "EUR",
      date: "2026-10-15",
      daysAhead: 30,
    });
  });

  it("detects a crossing exactly at day 29 through the real engine", async () => {
    // Weekly 30.00 expense hitting days 1/8/15/22/29; start 130.00 →
    // 10.00 after the day-22 hit, -20.00 after the day-29 hit.
    const { useCase } = makeUseCase({
      lines: weeklyExpenseLines(3_000n),
      totals: totalsFor(13_000n),
    });

    const result = await useCase.execute({ ...baseCommand, horizonDays: 30 });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.forecast.days[27]?.p50).toBe("10.00");
    expect(result.value.forecast.days[28]?.p50).toBe("-20.00");
    expect(result.value.forecast.zeroCrossing).toEqual({
      band: "p50",
      currency: "EUR",
      date: "2026-10-14",
      daysAhead: 29,
    });
  });

  it("detects a crossing exactly at day 90 inside a 90-day horizon", async () => {
    // Monthly 40.00 expense hitting days 30/60/90; start 100.00 →
    // 60/20/-20 — the p50 first reaches zero or below on day 90.
    const { useCase } = makeUseCase({
      lines: monthlyExpenseLines(4_000n),
      totals: totalsFor(10_000n),
    });

    const result = await useCase.execute({ ...baseCommand, horizonDays: 90 });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.forecast.days[89]?.p50).toBe("-20.00");
    expect(result.value.forecast.zeroCrossing).toEqual({
      band: "p50",
      currency: "EUR",
      date: "2026-12-14",
      daysAhead: 90,
    });
  });

  it("caps the evidence at the horizon — the same data in a 60-day horizon reports no crossing", async () => {
    const { useCase } = makeUseCase({
      lines: monthlyExpenseLines(4_000n),
      totals: totalsFor(10_000n),
    });

    const result = await useCase.execute({ ...baseCommand, horizonDays: 60 });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Positive at day 60 (20.00); the day-90 hit is beyond this horizon.
    expect(result.value.forecast.days[59]?.p50).toBe("20.00");
    expect(result.value.forecast.zeroCrossing).toBeNull();
  });

  it("reports null when the balance is still positive at day 90 — a day-91+ crossing is out of scope", async () => {
    // Monthly 30.00 expense; start 100.00 → 70/40/10 at days 30/60/90.
    const { useCase } = makeUseCase({
      lines: monthlyExpenseLines(3_000n),
      totals: totalsFor(10_000n),
    });

    const result = await useCase.execute({ ...baseCommand, horizonDays: 90 });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.forecast.days[89]?.p50).toBe("10.00");
    expect(result.value.forecast.zeroCrossing).toBeNull();
  });

  it("reports the crossing key present and null when the central projection never reaches zero", async () => {
    const { useCase } = makeUseCase({
      lines: salaryLines(),
      totals: totalsFor(100_000n),
    });

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect("zeroCrossing" in result.value.forecast).toBe(true);
    expect(result.value.forecast.zeroCrossing).toBeNull();
  });

  it("reports daysAhead 0 when the start balance is already at or below zero", async () => {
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
    expect(result.value.forecast.zeroCrossing).toEqual({
      band: "p50",
      currency: "EUR",
      date: SNAPSHOT_DATE,
      daysAhead: 0,
    });
  });

  it("never mixes bands — a pessimistic p20 dip with a positive central projection is not a crossing", async () => {
    // Irregularly-spaced variable expense of 150.00 (6 occurrences in
    // the 366-day window, ~1.6% daily probability): a minority of
    // trajectories dip below the 100.00 start — enough to push p20
    // negative while the central p50 stays positive.
    const dates = [
      "2025-11-04", "2026-01-19", "2026-03-02", "2026-05-27",
      "2026-07-08", "2026-09-01",
    ];
    const { useCase } = makeUseCase({
      lines: dates.map((businessDate, index) =>
        line({
          transactionId: `tx-var-cross-${index}`,
          merchant: "caprichos",
          amountMinor: 15_000n,
          businessDate,
        }),
      ),
      totals: totalsFor(10_000n),
    });

    const result = await useCase.execute({ ...baseCommand, horizonDays: 30 });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const forecast = result.value.forecast;
    // The scenario must actually exhibit band separation, otherwise the
    // test proves nothing: p20 dipped below zero, p50 never did.
    const lastDay = forecast.days[29];
    expect(dec(lastDay?.p20 ?? "0")).toBeLessThan(0);
    expect(dec(lastDay?.p50 ?? "0")).toBeGreaterThan(0);
    for (const day of forecast.days) {
      expect(dec(day.p50)).toBeGreaterThan(0);
    }
    expect(forecast.zeroCrossing).toBeNull();
  });

  it("carries the requested currency in the evidence", async () => {
    const { useCase } = makeUseCase({
      lines: [],
      totals: [
        {
          currency: "PEN",
          initialBalanceMinor: -1_000n,
          incomeMinor: 0n,
          expenseMinor: 0n,
        },
      ],
    });

    const result = await useCase.execute({ ...baseCommand, currency: "PEN" });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.forecast.zeroCrossing?.currency).toBe("PEN");
  });
});

describe("GetForecastUseCase income/expense cumulative bands (T20, S28)", () => {
  const NON_NEGATIVE_DECIMAL = /^\d+\.\d{2}$/;

  function expectWellFormedBands(forecast: {
    days: readonly {
      date: string;
      income?: { p20: string; p50: string; p90: string };
      expense?: { p20: string; p50: string; p90: string };
    }[];
  }) {
    for (const day of forecast.days) {
      expect(day.income).toBeDefined();
      expect(day.expense).toBeDefined();
      for (const band of [day.income, day.expense]) {
        expect(band?.p20).toMatch(NON_NEGATIVE_DECIMAL);
        expect(band?.p50).toMatch(NON_NEGATIVE_DECIMAL);
        expect(band?.p90).toMatch(NON_NEGATIVE_DECIMAL);
        expect(dec(band?.p20 ?? "0")).toBeLessThanOrEqual(dec(band?.p50 ?? "0"));
        expect(dec(band?.p50 ?? "0")).toBeLessThanOrEqual(dec(band?.p90 ?? "0"));
      }
    }
  }

  it.each([30, 60, 90])(
    "exposes well-formed income/expense bands on every day of a %d-day horizon",
    async (horizonDays) => {
      const { useCase } = makeUseCase({
        lines: salaryLines(),
        totals: [START_TOTALS],
      });

      const result = await useCase.execute({ ...baseCommand, horizonDays });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      const forecast = result.value.forecast;
      expect(forecast.days).toHaveLength(horizonDays);
      expectWellFormedBands(forecast);
    },
  );

  it("accumulates the fixed salary exactly at its cadence date — deterministic income bands", async () => {
    const { useCase } = makeUseCase({
      lines: salaryLines(),
      totals: [START_TOTALS],
    });

    const result = await useCase.execute({ ...baseCommand, horizonDays: 30 });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const forecast = result.value.forecast;
    // The salary hits once on 2026-10-01 (day 16, index 15): before that
    // the cumulative income is exactly zero everywhere; from that day on
    // it is exactly 3000.00 in every band — the fixed flow enters every
    // trajectory identically.
    expect(forecast.days[14]?.income).toEqual({ p20: "0.00", p50: "0.00", p90: "0.00" });
    expect(forecast.days[15]?.income).toEqual({
      p20: "3000.00",
      p50: "3000.00",
      p90: "3000.00",
    });
    expect(forecast.days[29]?.income).toEqual({
      p20: "3000.00",
      p50: "3000.00",
      p90: "3000.00",
    });
    // No expense flow exists: the expense band is exactly zero all along.
    for (const day of forecast.days) {
      expect(day.expense).toEqual({ p20: "0.00", p50: "0.00", p90: "0.00" });
    }
    // PRESERVE inside the same scenario: the balance bands are untouched.
    expect(forecast.days[15]).toMatchObject({
      date: "2026-10-01",
      p20: "4000.00",
      p50: "4000.00",
      p90: "4000.00",
    });
  });

  it("keeps income and expense isolated — a fixed expense accumulates in the expense band only", async () => {
    // Monthly 100.00 expense with occurrences ending on the snapshot
    // date: first hit at day 30 (2026-10-15).
    const lines = ["2026-05-18", "2026-06-17", "2026-07-17", "2026-08-16", "2026-09-15"].map(
      (businessDate, index) =>
        line({
          transactionId: `tx-iso-rent-${index}`,
          kind: "expense",
          merchant: "rent",
          amountMinor: 10_000n,
          businessDate,
        }),
    );
    const { useCase } = makeUseCase({ lines, totals: [START_TOTALS] });

    const result = await useCase.execute({ ...baseCommand, horizonDays: 30 });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const forecast = result.value.forecast;
    expect(forecast.days[28]?.expense).toEqual({ p20: "0.00", p50: "0.00", p90: "0.00" });
    expect(forecast.days[29]?.expense).toEqual({
      p20: "100.00",
      p50: "100.00",
      p90: "100.00",
    });
    for (const day of forecast.days) {
      expect(day.income).toEqual({ p20: "0.00", p50: "0.00", p90: "0.00" });
    }
  });

  it("reports exact zero bands when the history is empty — no fabricated flow", async () => {
    const { useCase } = makeUseCase({ lines: [], totals: [START_TOTALS] });

    const result = await useCase.execute({ ...baseCommand, horizonDays: 30 });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const forecast = result.value.forecast;
    expect(forecast.days).toHaveLength(30);
    for (const day of forecast.days) {
      expect(day.income).toEqual({ p20: "0.00", p50: "0.00", p90: "0.00" });
      expect(day.expense).toEqual({ p20: "0.00", p50: "0.00", p90: "0.00" });
    }
  });

  it("reflects sampled variable expenses in cumulative, ordered, non-decreasing expense bands", async () => {
    // Same variable-expense scenario as the balance sampling spec:
    // 12 occurrences in the 366-day window, amounts 4000.00/6000.00.
    const dates = everyDays("2025-10-05", 30, 12);
    const { useCase } = makeUseCase({
      lines: dates.map((businessDate, index) =>
        line({
          transactionId: `tx-cap-cum-${index}`,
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
    expectWellFormedBands(forecast);
    // No income exists in this scenario.
    for (const day of forecast.days) {
      expect(day.income).toEqual({ p20: "0.00", p50: "0.00", p90: "0.00" });
    }
    // Cumulative semantics: the marginal percentile bands never decrease
    // across days, and the scenario must actually exhibit spread.
    for (const [index, day] of forecast.days.entries()) {
      if (index === 0) continue;
      const previous = forecast.days[index - 1];
      for (const band of ["p20", "p50", "p90"] as const) {
        expect(dec(day.expense?.[band] ?? "0")).toBeGreaterThanOrEqual(
          dec(previous?.expense?.[band] ?? "0"),
        );
      }
    }
    const last = forecast.days[29];
    expect(dec(last?.expense?.p90 ?? "0")).toBeGreaterThan(0);
    expect(dec(last?.expense?.p90 ?? "0")).toBeGreaterThan(dec(last?.expense?.p20 ?? "0"));
  });

  it("is deterministic — the income/expense bands reproduce exactly with the same inputs", async () => {
    const lines = [
      ...salaryLines(),
      ...["2026-06-20", "2026-07-19", "2026-08-05", "2026-09-11"].map(
        (businessDate, index) =>
          line({
            transactionId: `tx-var-det-${index}`,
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
    expect(a.value.forecast.days.map((day) => [day.income, day.expense])).toEqual(
      b.value.forecast.days.map((day) => [day.income, day.expense]),
    );
  });
});
