import type { WorkspaceId } from "../../../shared-kernel/index.js";

/**
 * Aggregates describing the confirmed-ledger head of one
 * workspace+currency (analytics-insights T2, S3). The use case hashes
 * these three figures into `lastTxHash`, the snapshot natural-key
 * component: a new confirmed transaction moves `confirmedCount` and
 * `latestConfirmedTransactionId`, a void or a revision moves
 * `revisionCount` — so any ledger mutation implicitly invalidates the
 * cached forecast.
 */
export interface LedgerHead {
  /** Confirmed transactions of the workspace+currency. */
  readonly confirmedCount: number;
  /** Id of the most recently confirmed transaction, null when empty. */
  readonly latestConfirmedTransactionId: string | null;
  /**
   * Revisions + voids recorded on any transaction of the
   * workspace+currency, whatever its current status.
   */
  readonly revisionCount: number;
}

/**
 * Read port for the ledger-head aggregates (T2, S3). Kept deliberately
 * small — three COUNT/MAX-style aggregates scoped to workspace+currency
 * (INV-HOR-02), so the cache key derivation stays cheap.
 */
export interface LedgerHeadQueryPort {
  head(workspaceId: WorkspaceId, currency: string): Promise<LedgerHead>;
}

export const LEDGER_HEAD_QUERY = Symbol("LEDGER_HEAD_QUERY");
