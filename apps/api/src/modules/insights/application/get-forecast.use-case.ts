import type {
  BalanceQueryPort,
  Clock,
} from "../../ledger/index.js";
import type { FileHasherPort } from "../../receipts/index.js";
import {
  CurrencyCode,
  DomainError,
  Money,
  ok,
  type DomainError as DomainErrorType,
  type Result,
  type WorkspaceId,
} from "../../shared-kernel/index.js";
import {
  dayDiffUtc,
  deriveForecastSeed,
  runMonteCarloForecast,
  FORECAST_TRAJECTORIES,
  type ForecastFixedFlowInput,
  type ForecastVariableGroupInput,
} from "../domain/forecast-engine.js";
import { CADENCE_STEP_DAYS } from "../domain/cadence.js";
import { resolveLookbackWindow } from "../domain/lookback-window.js";
import type { ForecastSnapshotRepositoryPort } from "./ports/forecast-snapshot-repository.port.js";
import type { LedgerHeadQueryPort } from "./ports/ledger-head-query.port.js";
import type {
  RecurringFlowLine,
  RecurringFlowsQueryPort,
} from "./ports/recurring-flows-query.port.js";
import {
  formatRatio,
  toForecastView,
  type ForecastResponse,
  type ForecastView,
  type VariableGroupForecastView,
} from "./forecast.view.js";
import {
  DEFAULT_LOOKBACK_MONTHS,
} from "./get-recurring-flows.use-case.js";
import {
  toRecurringFlowsView,
} from "./recurring-flows.view.js";

export interface GetForecastCommand {
  readonly workspaceId: WorkspaceId;
  readonly currency: string;
  /** Workspace timezone resolved server-side; never client input. */
  readonly timezone: string;
  /** Forecast depth in days — only 30, 60 or 90 are valid (S2/S24). */
  readonly horizonDays?: number;
}

/**
 * Allowed forecast horizons (S2) — 90 added for the low-balance alert
 * rule (financial-diagnosis T17, S24, decision L61: attention when the
 * projection reaches zero within <=90 days). Purely additive: 30/60
 * consumers and their cached snapshots are untouched.
 */
export const FORECAST_HORIZON_DAYS: readonly number[] = [30, 60, 90];
export const DEFAULT_HORIZON_DAYS = 30;

/**
 * Versioned canonical string hashed into `lastTxHash` (S3): the
 * documented derivation is SHA-256 over
 * `tfm-forecast-head:v2|confirmedCount|latestId|revisionCount` — a new
 * confirmed transaction moves the count/id, a void or a revision moves
 * the revision count, so every ledger mutation invalidates the cache.
 * The version bumped v1→v2 when the payload gained the zero-crossing
 * evidence (financial-diagnosis T17, S24): pre-T17 snapshots lack the
 * field, so they must miss the key and recompute rather than serve a
 * stale contract shape. It bumped v2→v3 when the days gained the
 * cumulative income/expense percentile bands (financial-diagnosis T20,
 * S28): pre-T20 snapshots lack those additive fields, so they recompute
 * through the same documented mechanism.
 */
export const FORECAST_HEAD_HASH_INPUT_PREFIX = "tfm-forecast-head:v3";

/**
 * Monte Carlo cash-flow forecast (analytics-insights T2, S2+S3):
 * resolves the snapshot natural key from the ledger head first — a hit
 * returns the stored payload untouched; a miss builds the probabilistic
 * forecast (start balance from the balance read model, fixed flows
 * projected at cadence dates, variable groups sampled from their
 * empirical distributions through a seeded PRNG), persists it via the
 * snapshot port and returns it. Per-currency only, no FX (INV-DIN-06).
 */
export class GetForecastUseCase {
  constructor(
    private readonly flowsQuery: RecurringFlowsQueryPort,
    private readonly balanceQuery: BalanceQueryPort,
    private readonly ledgerHead: LedgerHeadQueryPort,
    private readonly snapshots: ForecastSnapshotRepositoryPort,
    private readonly hasher: FileHasherPort,
    private readonly clock: Clock,
  ) {}

  async execute(
    command: GetForecastCommand,
  ): Promise<Result<ForecastResponse, DomainErrorType>> {
    const currency = CurrencyCode.create(command.currency);
    if (!currency.ok) {
      return currency;
    }
    const code = currency.value.code;

    const horizonDays = command.horizonDays ?? DEFAULT_HORIZON_DAYS;
    if (
      !Number.isInteger(horizonDays) ||
      !FORECAST_HORIZON_DAYS.includes(horizonDays)
    ) {
      return {
        ok: false,
        error: new DomainError(
          "HORIZON_INVALID",
          `horizonDays must be one of ${FORECAST_HORIZON_DAYS.join(", ")}`,
        ),
      };
    }

    const window = resolveLookbackWindow(
      this.clock.now(),
      command.timezone,
      DEFAULT_LOOKBACK_MONTHS,
    );
    if (!window.ok) {
      return window;
    }
    const snapshotDate = window.value.to;

    // S3 key: ledger-head hash + horizon (R1-1/R3).
    const head = await this.ledgerHead.head(command.workspaceId, code);
    const hashInput =
      `${FORECAST_HEAD_HASH_INPUT_PREFIX}|${head.confirmedCount}|` +
      `${head.latestConfirmedTransactionId ?? "none"}|${head.revisionCount}|` +
      `h${horizonDays}`;
    const lastTxHash = this.hasher.sha256Hex(
      new TextEncoder().encode(hashInput),
    );
    const key = {
      workspaceId: command.workspaceId,
      currency: code,
      snapshotDate,
      lastTxHash,
    };

    const stored = await this.snapshots.find(key);
    if (stored) {
      const cachedForecast = stored.payload as ForecastView;
      // Pre-fix horizon-agnostic payloads fall through to a recompute.
      if (cachedForecast.horizonDays === horizonDays) {
        return ok({
          cached: true,
          forecast: cachedForecast,
        });
      }
    }

    const lines = await this.flowsQuery.confirmedFlowLines(
      command.workspaceId,
      code,
      window.value.from,
      window.value.to,
    );
    const radar = toRecurringFlowsView(
      code,
      window.value,
      DEFAULT_LOOKBACK_MONTHS,
      lines,
    );

    const totals = await this.balanceQuery.sumByCurrency(
      command.workspaceId,
    );
    const row = totals.find((item) => item.currency === code);
    const startBalanceMinor = row
      ? row.initialBalanceMinor + row.incomeMinor - row.expenseMinor
      : 0n;

    const lineById = new Map<string, RecurringFlowLine>(
      lines.map((line) => [line.transactionId, line]),
    );
    const windowDays =
      dayDiffUtc(window.value.from, window.value.to) + 1;

    const fixedFlows: ForecastFixedFlowInput[] = [];
    const variableGroups: ForecastVariableGroupInput[] = [];
    const variableViews: VariableGroupForecastView[] = [];

    for (const group of radar.groups) {
      const groupLines = group.transactionIds
        .map((id) => lineById.get(id))
        .filter((line): line is RecurringFlowLine => line !== undefined);
      if (group.classification === "fixed") {
        const cadenceDays =
          group.cadence === "irregular"
            ? undefined
            : CADENCE_STEP_DAYS[group.cadence];
        const amount = Money.create(group.typicalAmount, code);
        const lastDate = groupLines
          .map((line) => line.businessDate)
          .sort()
          .at(-1);
        if (cadenceDays === undefined || !amount.ok || !lastDate) {
          continue;
        }
        fixedFlows.push({
          key: group.key,
          kind: group.kind,
          cadenceDays,
          amountMinor: amount.value.minorUnits,
          lastOccurrenceDate: lastDate,
        });
        continue;
      }
      variableGroups.push({
        key: group.key,
        kind: group.kind,
        occurrences: group.occurrences,
        windowDays,
        samplesMinor: groupLines.map((line) => line.amountMinor),
      });
      variableViews.push({
        key: group.key,
        kind: group.kind,
        occurrences: group.occurrences,
        windowDays,
        dailyProbability: formatRatio(group.occurrences, windowDays),
      });
    }

    const seed = deriveForecastSeed(
      `${command.workspaceId.value}:${code}:${snapshotDate}`,
    );
    const result = runMonteCarloForecast({
      horizonDays,
      startDate: snapshotDate,
      startBalanceMinor,
      seed,
      trajectories: FORECAST_TRAJECTORIES,
      fixedFlows,
      variableGroups,
    });

    const forecast = toForecastView({
      currency: code,
      snapshotDate,
      horizonDays,
      seed,
      lastTxHash,
      window: window.value,
      lookbackMonths: DEFAULT_LOOKBACK_MONTHS,
      startBalanceMinor,
      groups: radar.groups,
      variableGroups: variableViews,
      result,
    });

    await this.snapshots.save({ ...key, payload: forecast });
    return ok({ cached: false, forecast });
  }
}
