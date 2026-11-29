import { sql } from "drizzle-orm";

import type { DrizzleDb } from "../../../drizzle/db.js";
import type { WorkspaceId } from "../../shared-kernel/index.js";
import type {
  RecurringFlowLine,
  RecurringFlowsQueryPort,
} from "../application/ports/recurring-flows-query.port.js";

interface RawLineRow {
  [key: string]: unknown;
  transaction_id: string;
  kind: "income" | "expense";
  merchant: string | null;
  category_id: string | null;
  category_label: string | null;
  category_key: string | null;
  amount_minor: string | number;
  business_date: string;
}

/**
 * Drizzle adapter for {@link RecurringFlowsQueryPort}
 * (analytics-insights T1, S1): eligible lines are confirmed, non-voided
 * `income`/`expense` rows in the workspace+currency window — transfers
 * are excluded by the type filter, so only real cash flows enter the
 * detection universe. The LEFT JOIN keeps uncategorized lines (NULL
 * categoryId) eligible — they group under the `uncategorized` fallback
 * key instead of silently dropping out of the radar.
 */
export class DrizzleRecurringFlowsQueryAdapter
  implements RecurringFlowsQueryPort
{
  constructor(private readonly db: DrizzleDb) {}

  async confirmedFlowLines(
    workspaceId: WorkspaceId,
    currency: string,
    from: string,
    to: string,
  ): Promise<RecurringFlowLine[]> {
    const result = await this.db.execute<RawLineRow>(sql`
      SELECT t.id AS transaction_id,
             t.type AS kind,
             t.merchant AS merchant,
             t."categoryId" AS category_id,
             c.label AS category_label,
             c.key AS category_key,
             t."amountMinor" AS amount_minor,
             t."businessDate"::text AS business_date
      FROM ledger_transactions t
      LEFT JOIN categorization_categories c ON c.id = t."categoryId"
      WHERE t."workspaceId" = ${workspaceId.value}
        AND t.currency = ${currency}
        AND t.status = 'confirmed'
        AND t.type IN ('income', 'expense')
        AND t."businessDate" >= ${from}::date
        AND t."businessDate" <= ${to}::date
      ORDER BY t."businessDate", t.id
    `);
    return result.rows.map((row) => ({
      transactionId: row.transaction_id,
      kind: row.kind,
      merchant: row.merchant,
      categoryId: row.category_id,
      categoryLabel: row.category_label,
      categoryKey: row.category_key,
      amountMinor: BigInt(row.amount_minor),
      businessDate: row.business_date,
    }));
  }
}
