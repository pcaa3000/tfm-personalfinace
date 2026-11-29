import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inArray } from "drizzle-orm";

import { createDrizzleDb, type DrizzleDb } from "../../../drizzle/db.js";
import { accounts, ledgerTransactions } from "../../../drizzle/schema.js";
import { WorkspaceId } from "../../shared-kernel/index.js";
import { DrizzleMonthlyBalanceChangeReportAdapter } from "./drizzle-monthly-balance-change-report.adapter.js";

const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgresql://tfm:tfm-local-dev@localhost:5432/personal_finance";

const WS_A = "drizzle-mbc-spec-a";
const WS_B = "drizzle-mbc-spec-b";
const WORKSPACES = [WS_A, WS_B];
const ACCOUNT_IDS = [
  "mbc-acc-eur-1",
  "mbc-acc-eur-2",
  "mbc-acc-archived",
  "mbc-acc-usd",
  "mbc-acc-other",
];

const { db, pool } = createDrizzleDb(DATABASE_URL);
const adapter = new DrizzleMonthlyBalanceChangeReportAdapter(db);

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
    id: `tx-mbc-${seq}`,
    workspaceId: values.workspaceId ?? WS_A,
    idempotencyKey: `idem-mbc-${seq}`,
    type: values.type,
    amountMinor: values.amountMinor,
    currency: values.currency ?? "EUR",
    businessDate: new Date(`${values.businessDate}T00:00:00Z`),
    timezone: "UTC",
    concept: `concept-mbc-${seq}`,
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
  await db.delete(accounts).where(inArray(accounts.id, ACCOUNT_IDS));
}

beforeAll(async () => {
  await cleanupAll(db);
  await db.insert(accounts).values([
    // Two active EUR accounts: 500.00 + 200.00 = 700.00 initial.
    {
      id: "mbc-acc-eur-1",
      workspaceId: WS_A,
      name: "EUR banco",
      currency: "EUR",
      initialBalanceMinor: 500_00n,
    },
    {
      id: "mbc-acc-eur-2",
      workspaceId: WS_A,
      name: "EUR efectivo",
      currency: "EUR",
      initialBalanceMinor: 200_00n,
    },
    {
      // Archived accounts never count toward the balance.
      id: "mbc-acc-archived",
      workspaceId: WS_A,
      name: "EUR archivada",
      currency: "EUR",
      initialBalanceMinor: 999_00n,
      archivedAt: new Date("2026-09-02T00:00:00Z"),
    },
    {
      id: "mbc-acc-usd",
      workspaceId: WS_A,
      name: "USD banco",
      currency: "USD",
      initialBalanceMinor: 100_00n,
    },
    {
      id: "mbc-acc-other",
      workspaceId: WS_B,
      name: "EUR otro ws",
      currency: "EUR",
      initialBalanceMinor: 777_00n,
    },
  ]);
  // Window under test: 2026-09-01 → 2026-09-30 inclusive, EUR, WS_A.
  await db.insert(ledgerTransactions).values([
    // Strictly before the window: income 1000.00 − expense 250.00 = +750.00.
    tx({ type: "income", amountMinor: 1000_00n, businessDate: "2026-08-31" }),
    tx({ type: "expense", amountMinor: 250_00n, businessDate: "2026-08-15" }),
    // Inside the window, exact inclusive boundaries pinned:
    // 100.00 (from) − 240.00 + 20.00 (to) = −120.00.
    tx({ type: "income", amountMinor: 100_00n, businessDate: "2026-09-01" }),
    tx({ type: "expense", amountMinor: 240_00n, businessDate: "2026-09-15" }),
    tx({ type: "income", amountMinor: 20_00n, businessDate: "2026-09-30" }),
    // Excluded: transfers are net-0 per currency (INV-TFR-04) and never
    // income nor expense, inside or before the window.
    tx({ type: "transfer", amountMinor: 500_00n, businessDate: "2026-09-10" }),
    tx({ type: "transfer", amountMinor: 400_00n, businessDate: "2026-08-20" }),
    // Excluded: voided rows never participate (INV-TRX-01/02).
    tx({ type: "income", amountMinor: 300_00n, businessDate: "2026-09-10", status: "voided" }),
    tx({ type: "income", amountMinor: 300_00n, businessDate: "2026-08-20", status: "voided" }),
    // Excluded: after the window end.
    tx({ type: "income", amountMinor: 60_00n, businessDate: "2026-10-01" }),
    // Excluded for EUR: other currency inside the window.
    tx({ type: "income", amountMinor: 30_00n, currency: "USD", businessDate: "2026-09-05" }),
    // Excluded for WS_A: other workspace inside the window.
    tx({ type: "income", amountMinor: 50_00n, businessDate: "2026-09-05", workspaceId: WS_B }),
  ]);
});

afterAll(async () => {
  await cleanupAll(db);
  await pool.end();
});

describe("DrizzleMonthlyBalanceChangeReportAdapter", () => {
  it("aggregates initial balances and confirmed income/expense split at the window start", async () => {
    const totals = await adapter.balanceChangeTotals(
      workspaceId(WS_A),
      "EUR",
      "2026-09-01",
      "2026-09-30",
    );

    expect(totals).toEqual({
      initialBalanceMinor: 700_00n,
      netBeforeMinor: 750_00n,
      netWithinMinor: -120_00n,
    });
  });

  it("scopes rows to the requested currency only", async () => {
    const totals = await adapter.balanceChangeTotals(
      workspaceId(WS_A),
      "USD",
      "2026-09-01",
      "2026-09-30",
    );

    expect(totals).toEqual({
      initialBalanceMinor: 100_00n,
      netBeforeMinor: 0n,
      netWithinMinor: 30_00n,
    });
  });

  it("isolates totals per workspace", async () => {
    const totals = await adapter.balanceChangeTotals(
      workspaceId(WS_B),
      "EUR",
      "2026-09-01",
      "2026-09-30",
    );

    expect(totals).toEqual({
      initialBalanceMinor: 777_00n,
      netBeforeMinor: 0n,
      netWithinMinor: 50_00n,
    });
  });

  it("returns exact zeros for a currency with no data at all", async () => {
    const totals = await adapter.balanceChangeTotals(
      workspaceId(WS_A),
      "PEN",
      "2026-09-01",
      "2026-09-30",
    );

    expect(totals).toEqual({
      initialBalanceMinor: 0n,
      netBeforeMinor: 0n,
      netWithinMinor: 0n,
    });
  });
});
