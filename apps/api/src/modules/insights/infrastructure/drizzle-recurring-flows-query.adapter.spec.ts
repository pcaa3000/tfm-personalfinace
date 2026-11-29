import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inArray } from "drizzle-orm";

import { createDrizzleDb } from "../../../drizzle/db.js";
import { categories, ledgerTransactions } from "../../../drizzle/schema.js";
import { WorkspaceId } from "../../shared-kernel/index.js";
import { DrizzleRecurringFlowsQueryAdapter } from "./drizzle-recurring-flows-query.adapter.js";

const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgresql://tfm:tfm-local-dev@localhost:5432/personal_finance";

const WS_A = "drizzle-ins-spec-a";
const WS_B = "drizzle-ins-spec-b";
const WORKSPACES = [WS_A, WS_B];

const { db, pool } = createDrizzleDb(DATABASE_URL);
const adapter = new DrizzleRecurringFlowsQueryAdapter(db);

const CAT_RENT = "cat-ins-rent";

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
  categoryId?: string | null;
  merchant?: string | null;
  status?: string;
}) {
  seq += 1;
  return {
    id: `tx-ins-${seq}`,
    workspaceId: values.workspaceId ?? WS_A,
    idempotencyKey: `idem-ins-${seq}`,
    type: values.type,
    amountMinor: values.amountMinor,
    currency: values.currency ?? "EUR",
    businessDate: new Date(`${values.businessDate}T00:00:00Z`),
    timezone: "UTC",
    concept: `concept-ins-${seq}`,
    merchant: values.merchant ?? null,
    accountId: null,
    destinationAccountId: null,
    categoryId: values.categoryId ?? null,
    status: values.status ?? "confirmed",
    origin: "manual",
    confirmedAt: new Date("2026-09-15T12:00:00Z"),
    confirmedBy: "spec-user",
  };
}

async function clean(): Promise<void> {
  await db
    .delete(ledgerTransactions)
    .where(inArray(ledgerTransactions.workspaceId, WORKSPACES));
  await db.delete(categories).where(inArray(categories.id, [CAT_RENT]));
}

let dbReady = false;

beforeAll(async () => {
  await clean();
  await db.insert(categories).values({
    id: CAT_RENT,
    key: "ins-rent",
    label: "Rent",
    nature: "essential",
    workspaceId: WS_A,
  });
  dbReady = true;
});

afterAll(async () => {
  await clean();
  await pool.end();
});

function ensureDb(): void {
  if (!dbReady) {
    throw new Error("postgres is not reachable — run pnpm db:up first");
  }
}

describe("DrizzleRecurringFlowsQueryAdapter", () => {
  it("returns only confirmed income/expense lines of the workspace+currency inside the window", async () => {
    ensureDb();
    await db.insert(ledgerTransactions).values([
      tx({
        type: "expense",
        amountMinor: 80_000n,
        businessDate: "2026-08-01",
        merchant: "landlord",
        categoryId: CAT_RENT,
      }),
      tx({
        type: "income",
        amountMinor: 300_000n,
        businessDate: "2026-08-15",
        merchant: "acme corp",
      }),
      // Excluded: voided expense.
      tx({
        type: "expense",
        amountMinor: 9_999n,
        businessDate: "2026-08-02",
        status: "voided",
      }),
      // Excluded: transfers are not flows.
      tx({
        type: "transfer",
        amountMinor: 5_000n,
        businessDate: "2026-08-03",
      }),
      // Excluded: another currency.
      tx({
        type: "expense",
        amountMinor: 7_000n,
        currency: "USD",
        businessDate: "2026-08-04",
      }),
      // Excluded: another workspace.
      tx({
        workspaceId: WS_B,
        type: "expense",
        amountMinor: 6_000n,
        businessDate: "2026-08-05",
      }),
      // Excluded: before the window.
      tx({
        type: "expense",
        amountMinor: 4_000n,
        businessDate: "2025-08-31",
      }),
      // Excluded: after the window.
      tx({
        type: "expense",
        amountMinor: 4_000n,
        businessDate: "2026-10-01",
      }),
    ]);

    const lines = await adapter.confirmedFlowLines(
      workspaceId(WS_A),
      "EUR",
      "2025-09-15",
      "2026-09-15",
    );

    expect(lines).toEqual([
      {
        transactionId: "tx-ins-1",
        kind: "expense",
        merchant: "landlord",
        categoryId: CAT_RENT,
        categoryLabel: "Rent",
        categoryKey: "ins-rent",
        amountMinor: 80_000n,
        businessDate: "2026-08-01",
      },
      {
        transactionId: "tx-ins-2",
        kind: "income",
        merchant: "acme corp",
        categoryId: null,
        categoryLabel: null,
        categoryKey: null,
        amountMinor: 300_000n,
        businessDate: "2026-08-15",
      },
    ]);
  });

  it("returns an empty list when nothing is eligible", async () => {
    ensureDb();
    const lines = await adapter.confirmedFlowLines(
      workspaceId(WS_A),
      "JPY",
      "2025-09-15",
      "2026-09-15",
    );
    expect(lines).toEqual([]);
  });
});
