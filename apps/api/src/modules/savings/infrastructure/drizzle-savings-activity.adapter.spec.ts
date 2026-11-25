import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inArray } from "drizzle-orm";

import { createDrizzleDb } from "../../../drizzle/db.js";
import {
  accounts,
  ledgerTransactions,
} from "../../../drizzle/schema.js";
import { DomainError, WorkspaceId, type Result } from "../../shared-kernel/index.js";
import { DrizzleSavingsActivityAdapter } from "./drizzle-savings-activity.adapter.js";

const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgresql://tfm:tfm-local-dev@localhost:5432/personal_finance";

const WS = "drizzle-sav-act-spec";

function unwrap<T>(result: Result<T, DomainError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}

function txRow(overrides: Record<string, unknown>) {
  return {
    id: `tx-${Math.random().toString(36).slice(2)}`,
    workspaceId: WS,
    idempotencyKey: `key-${Math.random().toString(36).slice(2)}`,
    type: "income",
    amountMinor: 0n,
    currency: "PEN",
    businessDate: new Date("2026-03-10T00:00:00Z"),
    timezone: "UTC",
    concept: "fixture",
    status: "confirmed",
    origin: "manual",
    confirmedAt: new Date("2026-03-10T10:00:00Z"),
    confirmedBy: "spec",
    ...overrides,
  };
}

describe("DrizzleSavingsActivityAdapter (integration, real Postgres)", () => {
  const { db, pool } = createDrizzleDb(DATABASE_URL);
  const adapter = new DrizzleSavingsActivityAdapter(db);
  const ws = unwrap(WorkspaceId.create(WS));

  beforeAll(async () => {
    await db
      .delete(ledgerTransactions)
      .where(inArray(ledgerTransactions.workspaceId, [WS]));
    await db.delete(accounts).where(inArray(accounts.workspaceId, [WS]));

    await db.insert(accounts).values([
      { id: "act-sav-1", workspaceId: WS, name: "Sav 1", currency: "PEN", kind: "savings", initialBalanceMinor: 1000n },
      { id: "act-sav-2", workspaceId: WS, name: "Sav 2", currency: "PEN", kind: "savings" },
      { id: "act-check", workspaceId: WS, name: "Checking", currency: "PEN", kind: "bank", initialBalanceMinor: 5000n },
    ]);

    await db.insert(ledgerTransactions).values([
      // March income in PEN: 3 000.00 + 500.00 = 350000 minor
      txRow({ type: "income", amountMinor: 300_000n, accountId: "act-check", businessDate: new Date("2026-03-05T00:00:00Z") }),
      txRow({ type: "income", amountMinor: 50_000n, accountId: "act-check", businessDate: new Date("2026-03-20T00:00:00Z") }),
      // Income in another month/currency — must not leak
      txRow({ type: "income", amountMinor: 999_999n, accountId: "act-check", businessDate: new Date("2026-02-10T00:00:00Z") }),
      txRow({ type: "income", amountMinor: 77_777n, currency: "USD", accountId: "act-check", businessDate: new Date("2026-03-10T00:00:00Z") }),
      // Expense on savings account 1: 2.00 out
      txRow({ type: "expense", amountMinor: 200n, accountId: "act-sav-1", businessDate: new Date("2026-03-12T00:00:00Z") }),
      // Transfers into savings this month: 40.00 and 10.00 -> sav-1; 30.00 -> sav-2
      txRow({ type: "transfer", amountMinor: 4_000n, accountId: "act-check", destinationAccountId: "act-sav-1", businessDate: new Date("2026-03-06T00:00:00Z") }),
      txRow({ type: "transfer", amountMinor: 1_000n, accountId: "act-check", destinationAccountId: "act-sav-1", businessDate: new Date("2026-03-15T00:00:00Z") }),
      txRow({ type: "transfer", amountMinor: 3_000n, accountId: "act-check", destinationAccountId: "act-sav-2", businessDate: new Date("2026-03-15T00:00:00Z") }),
      // Transfer out of sav-1: 5.00 back to checking
      txRow({ type: "transfer", amountMinor: 500n, accountId: "act-sav-1", destinationAccountId: "act-check", businessDate: new Date("2026-03-16T00:00:00Z") }),
      // Previous-month savings transfers: Jan 100.00, Feb 200.00
      txRow({ type: "transfer", amountMinor: 10_000n, accountId: "act-check", destinationAccountId: "act-sav-1", businessDate: new Date("2026-01-10T00:00:00Z") }),
      txRow({ type: "transfer", amountMinor: 20_000n, accountId: "act-check", destinationAccountId: "act-sav-2", businessDate: new Date("2026-02-10T00:00:00Z") }),
      // A voided transfer must not count
      txRow({ type: "transfer", amountMinor: 9_999n, accountId: "act-check", destinationAccountId: "act-sav-1", status: "voided", businessDate: new Date("2026-03-17T00:00:00Z") }),
    ]);
  });

  afterAll(async () => {
    await db
      .delete(ledgerTransactions)
      .where(inArray(ledgerTransactions.workspaceId, [WS]));
    await db.delete(accounts).where(inArray(accounts.workspaceId, [WS]));
    await pool.end();
  });

  it("computes per-account balances (initial + income − expense + transfers-in − transfers-out)", async () => {
    const balances = await adapter.accountBalancesMinor(ws, [
      "act-sav-1",
      "act-sav-2",
    ]);
    // sav-1: initial 1000 − expense 200 + in(4000+1000+10000) − out 500
    expect(balances.get("act-sav-1")).toBe(15_300n);
    // sav-2: 0 + 3000 + 20000 = 23000
    expect(balances.get("act-sav-2")).toBe(23_000n);
  });

  it("sums confirmed transfers-in inside the business-date window", async () => {
    const transferred = await adapter.transfersInMinor(
      ws,
      ["act-sav-1", "act-sav-2"],
      "2026-03-01",
      "2026-03-31",
    );
    expect(transferred.get("act-sav-1")).toBe(5_000n); // voided excluded
    expect(transferred.get("act-sav-2")).toBe(3_000n);
  });

  it("sums confirmed income in the workspace currency and window only", async () => {
    const income = await adapter.confirmedIncomeMinor(
      ws,
      "PEN",
      "2026-03-01",
      "2026-03-31",
    );
    expect(income).toBe(350_000n);
  });

  it("groups monthly savings totals strictly before the current month", async () => {
    const monthly = await adapter.monthlySavedTotalsMinor(
      ws,
      ["act-sav-1", "act-sav-2"],
      "2026-03-01",
    );
    expect(monthly).toEqual([
      { month: "2026-01", totalMinor: 10_000n },
      { month: "2026-02", totalMinor: 20_000n },
    ]);
  });
});
