import { sql } from "drizzle-orm";

import type { DrizzleDb } from "../../../drizzle/db.js";
import type { WorkspaceId } from "../../shared-kernel/index.js";
import type {
  MonthlySavedTotal,
  SavingsActivityPort,
} from "../application/ports/savings-activity.port.js";

interface RawRow {
  [key: string]: unknown;
}

interface IdRow extends RawRow {
  id: string;
  total: string | number;
}

interface BalanceRow extends RawRow {
  id: string;
  balance_minor: string | number;
}

interface MonthRow extends RawRow {
  month: string;
  total_minor: string | number;
}

/** `IN (...)` list for raw SQL fragments (guarded: never called empty). */
function idList(ids: readonly string[]) {
  return sql.join(
    ids.map((id) => sql`${id}`),
    sql`, `,
  );
}

/**
 * Read adapter for the savings summary (savings-plan-accounts T2, S3/S5):
 * confirmed ledger rows only, transfers counted by destination/source,
 * everything in integer minor units of the account currency.
 */
export class DrizzleSavingsActivityAdapter implements SavingsActivityPort {
  constructor(private readonly db: DrizzleDb) {}

  async accountBalancesMinor(
    workspaceId: WorkspaceId,
    accountIds: readonly string[],
  ): Promise<Map<string, bigint>> {
    const result = new Map<string, bigint>();
    if (accountIds.length === 0) {
      return result;
    }
    const rows = await this.db.execute<BalanceRow>(sql`
      SELECT a.id,
             a."initialBalanceMinor"
               + COALESCE(inc.total, 0)
               - COALESCE(exp.total, 0)
               + COALESCE(tin.total, 0)
               - COALESCE(tout.total, 0) AS balance_minor
      FROM accounts_accounts a
      LEFT JOIN (
        SELECT t."accountId" AS account_id, SUM(t."amountMinor") AS total
        FROM ledger_transactions t
        WHERE t."workspaceId" = ${workspaceId.value}
          AND t.status = 'confirmed' AND t.type = 'income'
        GROUP BY t."accountId"
      ) inc ON inc.account_id = a.id
      LEFT JOIN (
        SELECT t."accountId" AS account_id, SUM(t."amountMinor") AS total
        FROM ledger_transactions t
        WHERE t."workspaceId" = ${workspaceId.value}
          AND t.status = 'confirmed' AND t.type = 'expense'
        GROUP BY t."accountId"
      ) exp ON exp.account_id = a.id
      LEFT JOIN (
        SELECT t."destinationAccountId" AS account_id, SUM(t."amountMinor") AS total
        FROM ledger_transactions t
        WHERE t."workspaceId" = ${workspaceId.value}
          AND t.status = 'confirmed' AND t.type = 'transfer'
        GROUP BY t."destinationAccountId"
      ) tin ON tin.account_id = a.id
      LEFT JOIN (
        SELECT t."accountId" AS account_id, SUM(t."amountMinor") AS total
        FROM ledger_transactions t
        WHERE t."workspaceId" = ${workspaceId.value}
          AND t.status = 'confirmed' AND t.type = 'transfer'
        GROUP BY t."accountId"
      ) tout ON tout.account_id = a.id
      WHERE a."workspaceId" = ${workspaceId.value}
        AND a."archivedAt" IS NULL
        AND a.id IN (${idList(accountIds)})
    `);
    for (const row of rows.rows) {
      result.set(row.id, BigInt(row.balance_minor as string | number));
    }
    return result;
  }

  async transfersInMinor(
    workspaceId: WorkspaceId,
    accountIds: readonly string[],
    from: string,
    to: string,
  ): Promise<Map<string, bigint>> {
    const result = new Map<string, bigint>();
    if (accountIds.length === 0) {
      return result;
    }
    const rows = await this.db.execute<IdRow>(sql`
      SELECT t."destinationAccountId" AS id, SUM(t."amountMinor") AS total
      FROM ledger_transactions t
      WHERE t."workspaceId" = ${workspaceId.value}
        AND t.status = 'confirmed'
        AND t.type = 'transfer'
        AND t."destinationAccountId" IN (${idList(accountIds)})
        AND t."businessDate" >= ${from}::date
        AND t."businessDate" <= ${to}::date
      GROUP BY t."destinationAccountId"
    `);
    for (const row of rows.rows) {
      result.set(row.id, BigInt(row.total as string | number));
    }
    return result;
  }

  async confirmedIncomeMinor(
    workspaceId: WorkspaceId,
    currency: string,
    from: string,
    to: string,
  ): Promise<bigint> {
    const rows = await this.db.execute<{ total: string | number }>(sql`
      SELECT COALESCE(SUM(t."amountMinor"), 0) AS total
      FROM ledger_transactions t
      WHERE t."workspaceId" = ${workspaceId.value}
        AND t.status = 'confirmed'
        AND t.type = 'income'
        AND t.currency = ${currency}
        AND t."businessDate" >= ${from}::date
        AND t."businessDate" <= ${to}::date
    `);
    return BigInt(rows.rows[0]?.total ?? 0);
  }

  async monthlySavedTotalsMinor(
    workspaceId: WorkspaceId,
    accountIds: readonly string[],
    beforeMonthStart: string,
  ): Promise<MonthlySavedTotal[]> {
    if (accountIds.length === 0) {
      return [];
    }
    const rows = await this.db.execute<MonthRow>(sql`
      SELECT to_char(t."businessDate", 'YYYY-MM') AS month,
             SUM(t."amountMinor") AS total_minor
      FROM ledger_transactions t
      WHERE t."workspaceId" = ${workspaceId.value}
        AND t.status = 'confirmed'
        AND t.type = 'transfer'
        AND t."destinationAccountId" IN (${idList(accountIds)})
        AND t."businessDate" < ${beforeMonthStart}::date
      GROUP BY 1
      ORDER BY 1
    `);
    return rows.rows.map((row) => ({
      month: row.month,
      totalMinor: BigInt(row.total_minor as string | number),
    }));
  }
}
