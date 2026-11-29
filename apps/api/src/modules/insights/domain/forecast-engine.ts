const DAY_MS = 86_400_000;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Trajectory count mandated by the probabilistic-forecast spec (S2). */
export const FORECAST_TRAJECTORIES = 1000;

/**
 * Deterministic fixed flow (analytics-insights T2, S2): a `fixed` radar
 * group projected at `cadenceDays` intervals from its last observed
 * occurrence — never sampled.
 */
export interface ForecastFixedFlowInput {
  readonly key: string;
  readonly kind: "income" | "expense";
  /** Step in calendar days derived from the observed cadence band. */
  readonly cadenceDays: number;
  /** Unsigned projected amount per occurrence. */
  readonly amountMinor: bigint;
  /** Last confirmed occurrence, YYYY-MM-DD. */
  readonly lastOccurrenceDate: string;
}

/**
 * Empirical variable group (T2, S2): each horizon day the group fires
 * at most once with probability `occurrences / windowDays`; the amount
 * is a uniform draw over `samplesMinor` — the group's own confirmed
 * amounts, no fitted distribution.
 */
export interface ForecastVariableGroupInput {
  readonly key: string;
  readonly kind: "income" | "expense";
  readonly occurrences: number;
  /** Inclusive calendar-day span of the lookback window. */
  readonly windowDays: number;
  readonly samplesMinor: readonly bigint[];
}

export interface MonteCarloForecastInput {
  /** Days simulated; day i has date `startDate + i` (day 0 is tomorrow). */
  readonly horizonDays: number;
  /** Workspace-local today, YYYY-MM-DD — also the snapshot key date. */
  readonly startDate: string;
  readonly startBalanceMinor: bigint;
  /** Seed reported back to the caller for reproducibility. */
  readonly seed: number;
  readonly trajectories: number;
  readonly fixedFlows: readonly ForecastFixedFlowInput[];
  readonly variableGroups: readonly ForecastVariableGroupInput[];
}

/**
 * Percentile band in minor units for one cumulative flow kind (T20, S28).
 */
export interface ForecastFlowBandMinor {
  readonly p20Minor: bigint;
  readonly p50Minor: bigint;
  readonly p90Minor: bigint;
}

export interface ForecastDayBandMinor {
  readonly date: string;
  readonly p20Minor: bigint;
  readonly p50Minor: bigint;
  readonly p90Minor: bigint;
  /**
   * Cumulative income projected from the simulation start up to and
   * including this day — percentiles across the same trajectories that
   * produce the balance bands (financial-diagnosis T20, S28).
   */
  readonly income: ForecastFlowBandMinor;
  /** Cumulative expense up to and including this day — same trajectories. */
  readonly expense: ForecastFlowBandMinor;
}

export interface ProjectedFixedFlow {
  readonly key: string;
  readonly kind: "income" | "expense";
  readonly cadenceDays: number;
  readonly amountMinor: bigint;
  /** Every projected occurrence inside the horizon, ascending. */
  readonly dates: string[];
}

export interface MonteCarloForecastResult {
  readonly days: ForecastDayBandMinor[];
  /** Trajectories whose balance dipped below zero at least once. */
  readonly negativeTrajectories: number;
  readonly trajectories: number;
  readonly projectedFixedFlows: ProjectedFixedFlow[];
}

function assertIsoDate(iso: string, label: string): void {
  if (!DAY_RE.test(iso) || Number.isNaN(Date.parse(`${iso}T00:00:00Z`))) {
    throw new Error(`invalid ${label} date: ${JSON.stringify(iso)}`);
  }
}

/** Pure UTC calendar math — no timezone drift. */
export function addDaysUtc(isoDate: string, days: number): string {
  assertIsoDate(isoDate, "base");
  return new Date(
    Date.parse(`${isoDate}T00:00:00Z`) + days * DAY_MS,
  )
    .toISOString()
    .slice(0, 10);
}

/** Whole days between two YYYY-MM-DD dates (b − a), signed. */
export function dayDiffUtc(fromIso: string, toIso: string): number {
  assertIsoDate(fromIso, "from");
  assertIsoDate(toIso, "to");
  return Math.round(
    (Date.parse(`${toIso}T00:00:00Z`) -
      Date.parse(`${fromIso}T00:00:00Z`)) /
      DAY_MS,
  );
}

/**
 * FNV-1a 32-bit — deterministic across processes and platforms. The
 * forecast seed is derived from `workspaceId:currency:snapshotDate`, so
 * identical inputs always reproduce identical trajectories (S2).
 */
export function deriveForecastSeed(input: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * mulberry32 — a small deterministic PRNG; floats are only ever used as
 * thresholds, every money figure stays in bigint minor units.
 */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Nearest-rank percentile over an ascending-sorted sample. */
function percentile(sorted: readonly bigint[], percent: number): bigint {
  const rank = Math.ceil((percent / 100) * sorted.length);
  return sorted[Math.max(0, rank - 1)] ?? 0n;
}

function signed(kind: "income" | "expense", amount: bigint): bigint {
  return kind === "income" ? amount : -amount;
}

/**
 * Monte Carlo cash-flow engine (T2, S2) — domain-pure: same input,
 * same output, no I/O, no clock. Fixed flows enter every trajectory
 * identically at their projected cadence dates; variable groups are
 * sampled per trajectory-day from their own empirical frequency and
 * amounts via the seeded PRNG (call order: trajectory → day → group →
 * Bernoulli → amount pick, so the draw stream is stable).
 */
export function runMonteCarloForecast(
  input: MonteCarloForecastInput,
): MonteCarloForecastResult {
  if (
    !Number.isInteger(input.horizonDays) ||
    input.horizonDays < 1 ||
    !Number.isInteger(input.trajectories) ||
    input.trajectories < 1
  ) {
    throw new Error("horizonDays and trajectories must be positive integers");
  }
  assertIsoDate(input.startDate, "startDate");

  const horizonDays = input.horizonDays;
  const horizonEnd = addDaysUtc(input.startDate, horizonDays);

  // Deterministic layer: net fixed delta per day index + the projected
  // occurrence dates reported back for traceability. The unsigned
  // per-kind amounts feed the cumulative income/expense bands (T20).
  const fixedNet = new Array<bigint>(horizonDays).fill(0n);
  const fixedIncome = new Array<bigint>(horizonDays).fill(0n);
  const fixedExpense = new Array<bigint>(horizonDays).fill(0n);
  const projectedFixedFlows = input.fixedFlows.map<ProjectedFixedFlow>(
    (flow) => {
      const dates: string[] = [];
      let next = addDaysUtc(flow.lastOccurrenceDate, flow.cadenceDays);
      while (next <= horizonEnd) {
        dates.push(next);
        const index = dayDiffUtc(input.startDate, next) - 1;
        if (index >= 0 && index < horizonDays) {
          fixedNet[index] = (fixedNet[index] ?? 0n) + signed(flow.kind, flow.amountMinor);
          if (flow.kind === "income") {
            fixedIncome[index] = (fixedIncome[index] ?? 0n) + flow.amountMinor;
          } else {
            fixedExpense[index] = (fixedExpense[index] ?? 0n) + flow.amountMinor;
          }
        }
        next = addDaysUtc(next, flow.cadenceDays);
      }
      return {
        key: flow.key,
        kind: flow.kind,
        cadenceDays: flow.cadenceDays,
        amountMinor: flow.amountMinor,
        dates,
      };
    },
  );

  // Stochastic layer: one Bernoulli draw per group per day; on a hit, a
  // uniform pick over the group's empirical amounts.
  const groups = input.variableGroups.map((group) => ({
    ...group,
    probability:
      group.windowDays > 0
        ? Math.min(1, group.occurrences / group.windowDays)
        : 0,
  }));

  const rng = mulberry32(input.seed);
  const columns: bigint[][] = Array.from({ length: horizonDays }, () => []);
  const incomeColumns: bigint[][] = Array.from({ length: horizonDays }, () => []);
  const expenseColumns: bigint[][] = Array.from({ length: horizonDays }, () => []);
  let negativeTrajectories = 0;

  for (let t = 0; t < input.trajectories; t += 1) {
    let balance = input.startBalanceMinor;
    let dipped = false;
    // Per-trajectory cumulative unsigned flow totals (T20, S28): reset
    // for every trajectory, accumulated day by day from the same fixed
    // occurrences and sampled hits that move the balance.
    let cumulativeIncome = 0n;
    let cumulativeExpense = 0n;
    const column = columns;
    for (let day = 0; day < horizonDays; day += 1) {
      let delta = fixedNet[day] ?? 0n;
      let dayIncome = fixedIncome[day] ?? 0n;
      let dayExpense = fixedExpense[day] ?? 0n;
      for (const group of groups) {
        if (group.samplesMinor.length === 0) {
          continue;
        }
        if (rng() < group.probability) {
          const pick =
            group.samplesMinor[
              Math.floor(rng() * group.samplesMinor.length)
            ] ?? 0n;
          delta += signed(group.kind, pick);
          if (group.kind === "income") {
            dayIncome += pick;
          } else {
            dayExpense += pick;
          }
        }
      }
      balance += delta;
      cumulativeIncome += dayIncome;
      cumulativeExpense += dayExpense;
      if (balance < 0n) {
        dipped = true;
      }
      column[day]?.push(balance);
      incomeColumns[day]?.push(cumulativeIncome);
      expenseColumns[day]?.push(cumulativeExpense);
    }
    if (dipped) {
      negativeTrajectories += 1;
    }
  }

  const flowBand = (samples: readonly bigint[]): ForecastFlowBandMinor => {
    const sorted = [...samples].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    return {
      p20Minor: percentile(sorted, 20),
      p50Minor: percentile(sorted, 50),
      p90Minor: percentile(sorted, 90),
    };
  };

  const days = columns.map<ForecastDayBandMinor>((balances, index) => {
    const sorted = [...balances].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    return {
      date: addDaysUtc(input.startDate, index + 1),
      p20Minor: percentile(sorted, 20),
      p50Minor: percentile(sorted, 50),
      p90Minor: percentile(sorted, 90),
      income: flowBand(incomeColumns[index] ?? []),
      expense: flowBand(expenseColumns[index] ?? []),
    };
  });

  return {
    days,
    negativeTrajectories,
    trajectories: input.trajectories,
    projectedFixedFlows,
  };
}
