import { sql } from "drizzle-orm";

import type { DrizzleDb } from "../../../drizzle/db.js";
import type { WorkspaceId } from "../../shared-kernel/index.js";
import type {
  WeeklyCashFlowDayTotals,
  WeeklyCashFlowReportQueryPort,
} from "../application/ports/weekly-cash-flow-report.port.js";

interface RawRow {
  [key: string]: unknown;
  business_date: string;
  income_minor: string | number;
  expense_minor: string | number;
}

/**
 * Drizzle adapter for {@link WeeklyCashFlowReportQueryPort}
 * (financial-diagnosis T12, S18): one conditional aggregate over
 * confirmed, non-voided `income`/`expense` rows in the window, grouped
 * by `businessDate` — the same transaction universe as the monthly
 * cash-flow report (INV-TRX-01), transfers excluded. `to_char` pins the
 * day as a YYYY-MM-DD string so no driver date conversion can shift it.
 */
export class DrizzleWeeklyCashFlowReportAdapter
  implements WeeklyCashFlowReportQueryPort
{
  constructor(private readonly db: DrizzleDb) {}

  async dailyTotals(
    workspaceId: WorkspaceId,
    currency: string,
    from: string,
    to: string,
  ): Promise<WeeklyCashFlowDayTotals[]> {
    const result = await this.db.execute<RawRow>(sql`
      SELECT to_char(t."businessDate", 'YYYY-MM-DD') AS business_date,
             COALESCE(SUM(CASE WHEN t.type = 'income' THEN t."amountMinor" END), 0) AS income_minor,
             COALESCE(SUM(CASE WHEN t.type = 'expense' THEN t."amountMinor" END), 0) AS expense_minor
      FROM ledger_transactions t
      WHERE t."workspaceId" = ${workspaceId.value}
        AND t.currency = ${currency}
        AND t.status = 'confirmed'
        AND t.type IN ('income', 'expense')
        AND t."businessDate" >= ${from}::date
        AND t."businessDate" <= ${to}::date
      GROUP BY t."businessDate"
      ORDER BY t."businessDate"
    `);
    return result.rows.map((row) => ({
      businessDate: row.business_date,
      incomeMinor: BigInt(row.income_minor),
      expenseMinor: BigInt(row.expense_minor),
    }));
  }
}
