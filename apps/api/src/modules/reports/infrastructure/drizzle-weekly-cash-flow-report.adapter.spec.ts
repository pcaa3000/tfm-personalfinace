import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inArray } from "drizzle-orm";

import { createDrizzleDb, type DrizzleDb } from "../../../drizzle/db.js";
import { ledgerTransactions } from "../../../drizzle/schema.js";
import { WorkspaceId } from "../../shared-kernel/index.js";
import { DrizzleWeeklyCashFlowReportAdapter } from "./drizzle-weekly-cash-flow-report.adapter.js";

const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgresql://tfm:tfm-local-dev@localhost:5432/personal_finance";

const WS_A = "drizzle-weekly-spec-a";
const WS_B = "drizzle-weekly-spec-b";
const WORKSPACES = [WS_A, WS_B];

const { db, pool } = createDrizzleDb(DATABASE_URL);
const adapter = new DrizzleWeeklyCashFlowReportAdapter(db);

function workspaceId(value: string): WorkspaceId {
  const result = WorkspaceId.create(value);
  if (!result.ok) throw result.error;
  return result.value;
}

let seq = 0;
function tx(values: {
  workspaceId?: string;
  type: string;
  amountMinor: bigint;
  currency?: string;
  businessDate: string;
  status?: string;
}) {
  seq += 1;
  return {
    id: `tx-weekly-${seq}`,
    workspaceId: values.workspaceId ?? WS_A,
    idempotencyKey: `idem-weekly-${seq}`,
    type: values.type,
    amountMinor: values.amountMinor,
    currency: values.currency ?? "EUR",
    businessDate: new Date(`${values.businessDate}T00:00:00Z`),
    timezone: "UTC",
    concept: `concept-weekly-${seq}`,
    accountId: null,
    destinationAccountId: null,
    categoryId: null,
    status: values.status ?? "confirmed",
    origin: "manual",
    confirmedAt: new Date("2026-09-15T12:00:00Z"),
    confirmedBy: "spec-user",
  };
}

async function cleanupAll(db: DrizzleDb): Promise<void> {
  await db
    .delete(ledgerTransactions)
    .where(inArray(ledgerTransactions.workspaceId, WORKSPACES));
}

beforeAll(async () => {
  await cleanupAll(db);
  await db.insert(ledgerTransactions).values([
    // In window, EUR, confirmed — two rows share 2026-09-02 to prove
    // same-day aggregation.
    tx({ type: "income", amountMinor: 100_00n, businessDate: "2026-09-02" }),
    tx({ type: "income", amountMinor: 50_00n, businessDate: "2026-09-02" }),
    tx({ type: "expense", amountMinor: 30_00n, businessDate: "2026-09-02" }),
    tx({ type: "expense", amountMinor: 25_00n, businessDate: "2026-09-10" }),
    // Inclusive window boundaries.
    tx({ type: "income", amountMinor: 10_00n, businessDate: "2026-09-01" }),
    tx({ type: "income", amountMinor: 20_00n, businessDate: "2026-09-30" }),
    // Excluded rows.
    tx({ type: "expense", amountMinor: 90_00n, businessDate: "2026-09-02", status: "voided" }),
    tx({ type: "income", amountMinor: 80_00n, businessDate: "2026-09-02", status: "voided" }),
    tx({ type: "expense", amountMinor: 70_00n, currency: "USD", businessDate: "2026-09-02" }),
    tx({ type: "expense", amountMinor: 60_00n, businessDate: "2026-10-01" }),
    tx({ type: "expense", amountMinor: 50_00n, businessDate: "2026-08-31" }),
    tx({ type: "expense", amountMinor: 40_00n, businessDate: "2026-09-02", workspaceId: WS_B }),
    tx({ type: "transfer", amountMinor: 35_00n, businessDate: "2026-09-02" }),
  ]);
});

afterAll(async () => {
  await cleanupAll(db);
  await pool.end();
});

describe("DrizzleWeeklyCashFlowReportAdapter", () => {
  it("aggregates confirmed income/expense per business date inside the inclusive window", async () => {
    const rows = await adapter.dailyTotals(
      workspaceId(WS_A),
      "EUR",
      "2026-09-01",
      "2026-09-30",
    );

    expect(rows).toEqual([
      { businessDate: "2026-09-01", incomeMinor: 10_00n, expenseMinor: 0n },
      { businessDate: "2026-09-02", incomeMinor: 150_00n, expenseMinor: 30_00n },
      { businessDate: "2026-09-10", incomeMinor: 0n, expenseMinor: 25_00n },
      { businessDate: "2026-09-30", incomeMinor: 20_00n, expenseMinor: 0n },
    ]);
  });

  it("returns no rows for an empty period", async () => {
    const rows = await adapter.dailyTotals(
      workspaceId(WS_A),
      "PEN",
      "2026-09-01",
      "2026-09-30",
    );

    expect(rows).toEqual([]);
  });

  it("scopes rows to the requested currency only", async () => {
    const rows = await adapter.dailyTotals(
      workspaceId(WS_A),
      "USD",
      "2026-09-01",
      "2026-09-30",
    );

    expect(rows).toEqual([
      { businessDate: "2026-09-02", incomeMinor: 0n, expenseMinor: 70_00n },
    ]);
  });
});
