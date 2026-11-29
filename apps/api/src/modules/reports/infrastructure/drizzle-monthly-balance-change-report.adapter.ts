import { sql } from "drizzle-orm";

import type { DrizzleDb } from "../../../drizzle/db.js";
import type { WorkspaceId } from "../../shared-kernel/index.js";
import type {
  MonthlyBalanceChangeReportQueryPort,
  MonthlyBalanceChangeTotals,
} from "../application/ports/monthly-balance-change-report.port.js";

interface RawRow {
  [key: string]: unknown;
  initial_minor: string | number;
  net_before_minor: string | number;
  net_within_minor: string | number;
}

/**
 * Drizzle adapter for {@link MonthlyBalanceChangeReportQueryPort}
 * (financial-diagnosis T17, S24): one statement combining the initial
 * balances of the active accounts in the currency — the same account
 * universe as the workspace balance aggregate — with the signed
 * confirmed income − expense split at the window start. Transfers are
 * filtered out before aggregation because INV-TFR-04 makes their net
 * effect on the currency total exactly zero; voided rows never
 * participate (INV-TRX-01/02). The window is inclusive at both ends: a
 * movement exactly on `from` belongs to the month, one exactly on `to`
 * is the last movement of the month, and `net_before` stops strictly
 * before `from`.
 */
export class DrizzleMonthlyBalanceChangeReportAdapter
  implements MonthlyBalanceChangeReportQueryPort
{
  constructor(private readonly db: DrizzleDb) {}

  async balanceChangeTotals(
    workspaceId: WorkspaceId,
    currency: string,
    from: string,
    to: string,
  ): Promise<MonthlyBalanceChangeTotals> {
    const result = await this.db.execute<RawRow>(sql`
      SELECT
        (SELECT COALESCE(SUM(a."initialBalanceMinor"), 0)
         FROM accounts_accounts a
         WHERE a."workspaceId" = ${workspaceId.value}
           AND a.currency = ${currency}
           AND a."archivedAt" IS NULL) AS initial_minor,
        (SELECT COALESCE(SUM(CASE WHEN t.type = 'income' THEN t."amountMinor" ELSE -t."amountMinor" END), 0)
         FROM ledger_transactions t
         WHERE t."workspaceId" = ${workspaceId.value}
           AND t.currency = ${currency}
           AND t.status = 'confirmed'
           AND t.type IN ('income', 'expense')
           AND t."businessDate" < ${from}::date) AS net_before_minor,
        (SELECT COALESCE(SUM(CASE WHEN t.type = 'income' THEN t."amountMinor" ELSE -t."amountMinor" END), 0)
         FROM ledger_transactions t
         WHERE t."workspaceId" = ${workspaceId.value}
           AND t.currency = ${currency}
           AND t.status = 'confirmed'
           AND t.type IN ('income', 'expense')
           AND t."businessDate" >= ${from}::date
           AND t."businessDate" <= ${to}::date) AS net_within_minor
    `);
    const row = result.rows[0];
    return {
      initialBalanceMinor: BigInt((row?.initial_minor ?? 0) as string | number),
      netBeforeMinor: BigInt((row?.net_before_minor ?? 0) as string | number),
      netWithinMinor: BigInt((row?.net_within_minor ?? 0) as string | number),
    };
  }
}
