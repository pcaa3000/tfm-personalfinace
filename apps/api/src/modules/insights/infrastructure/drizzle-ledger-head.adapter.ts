import { sql } from "drizzle-orm";

import type { DrizzleDb } from "../../../drizzle/db.js";
import type { WorkspaceId } from "../../shared-kernel/index.js";
import type {
  LedgerHead,
  LedgerHeadQueryPort,
} from "../application/ports/ledger-head-query.port.js";

interface RawHeadRow {
  [key: string]: unknown;
  confirmed_count: string | number;
  latest_id: string | null;
  revision_count: string | number;
}

/**
 * Drizzle adapter for {@link LedgerHeadQueryPort} (analytics-insights
 * T2, S3): one round-trip reading the three head aggregates scoped to
 * workspace+currency (INV-HOR-02). `latest_id` is the most recently
 * confirmed transaction (`confirmedAt` DESC, id DESC tiebreak);
 * `revision_count` covers revisions AND voids on every transaction of
 * the scope whatever its current status — a void keeps counting so the
 * snapshot key moves on ledger mutations, not only on inserts.
 */
export class DrizzleLedgerHeadAdapter implements LedgerHeadQueryPort {
  constructor(private readonly db: DrizzleDb) {}

  async head(
    workspaceId: WorkspaceId,
    currency: string,
  ): Promise<LedgerHead> {
    const result = await this.db.execute<RawHeadRow>(sql`
      SELECT
        (SELECT count(*)::int
           FROM ledger_transactions t
          WHERE t."workspaceId" = ${workspaceId.value}
            AND t.currency = ${currency}
            AND t.status = 'confirmed') AS confirmed_count,
        (SELECT t.id
           FROM ledger_transactions t
          WHERE t."workspaceId" = ${workspaceId.value}
            AND t.currency = ${currency}
            AND t.status = 'confirmed'
          ORDER BY t."confirmedAt" DESC, t.id DESC
          LIMIT 1) AS latest_id,
        (SELECT count(*)::int
           FROM ledger_transaction_revisions r
           JOIN ledger_transactions t ON t.id = r."transactionId"
          WHERE t."workspaceId" = ${workspaceId.value}
            AND t.currency = ${currency}) AS revision_count
    `);
    const row = result.rows[0];
    return {
      confirmedCount: Number(row?.confirmed_count ?? 0),
      latestConfirmedTransactionId: row?.latest_id ?? null,
      revisionCount: Number(row?.revision_count ?? 0),
    };
  }
}
