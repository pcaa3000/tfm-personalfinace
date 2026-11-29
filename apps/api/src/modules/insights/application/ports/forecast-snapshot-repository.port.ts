import type { WorkspaceId } from "../../../shared-kernel/index.js";

/**
 * Natural key of a forecast snapshot (analytics-insights T1, S3): the
 * forecast payload cached for one workspace+currency+day is valid only
 * while the hash of the last confirmed transaction matches — a new
 * confirmed or voided transaction changes the hash and implicitly
 * invalidates every earlier key, so no explicit eviction exists.
 */
export interface ForecastSnapshotKey {
  readonly workspaceId: WorkspaceId;
  readonly currency: string;
  /** The local calendar day the forecast was computed for, YYYY-MM-DD. */
  readonly snapshotDate: string;
  /** Hash of the ledger head the payload was computed from. */
  readonly lastTxHash: string;
}

export interface ForecastSnapshot extends ForecastSnapshotKey {
  /** Verified structured forecast output — decimal strings, never floats. */
  readonly payload: unknown;
  readonly createdAt: Date;
}

/**
 * Repository port for the on-demand forecast cache (T1, S3): `find` is
 * the cache-hit read and `save` upserts by the natural key. No
 * worker/queue dependency — the forecast use case recomputes
 * synchronously on a miss.
 */
export interface ForecastSnapshotRepositoryPort {
  find(key: ForecastSnapshotKey): Promise<ForecastSnapshot | null>;
  save(snapshot: Omit<ForecastSnapshot, "createdAt">): Promise<void>;
}

export const FORECAST_SNAPSHOT_REPOSITORY = Symbol(
  "FORECAST_SNAPSHOT_REPOSITORY",
);
