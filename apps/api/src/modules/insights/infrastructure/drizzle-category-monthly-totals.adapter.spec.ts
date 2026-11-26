import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inArray } from "drizzle-orm";

import { createDrizzleDb, type DrizzleDb } from "../../../drizzle/db.js";
import {
  categories,
  ledgerTransactionSplits,
  ledgerTransactions,
} from "../../../drizzle/schema.js";
import { WorkspaceId } from "../../shared-kernel/index.js";
import { DrizzleCategoryMonthlyTotalsAdapter } from "./drizzle-category-monthly-totals.adapter.js";

const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgresql://tfm:tfm-local-dev@localhost:5432/personal_finance";

const WS_A = "drizzle-el-spec-a";
const WS_B = "drizzle-el-spec-b";
const WORKSPACES = [WS_A, WS_B];

const { db, pool } = createDrizzleDb(DATABASE_URL);
const adapter = new DrizzleCategoryMonthlyTotalsAdapter(db);

const CAT_FOOD = "cat-el-food";
const CAT_FUN = "cat-el-fun";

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
  status?: string;
}) {
  seq += 1;
  return {
    id: `tx-el-${seq}`,
    workspaceId: values.workspaceId ?? WS_A,
    idempotencyKey: `idem-el-${seq}`,
    type: values.type,
    amountMinor: values.amountMinor,
    currency: values.currency ?? "EUR",
    businessDate: new Date(`${values.businessDate}T00:00:00Z`),
    timezone: "UTC",
    concept: `concept-el-${seq}`,
    accountId: null,
    destinationAccountId: null,
    categoryId: values.categoryId ?? null,
    status: values.status ?? "confirmed",
    origin: "manual",
    confirmedAt: new Date("2026-09-15T12:00:00Z"),
    confirmedBy: "spec-user",
  };
}

let splitSeq = 0;
function split(transactionId: string, categoryId: string, amountMinor: bigint) {
  splitSeq += 1;
  return {
    id: `split-el-${splitSeq}`,
    transactionId,
    categoryId,
    amountMinor,
    position: splitSeq,
  };
}

async function cleanupAll(db: DrizzleDb): Promise<void> {
  const rows = await db
    .select({ id: ledgerTransactions.id })
    .from(ledgerTransactions)
    .where(inArray(ledgerTransactions.workspaceId, WORKSPACES));
  const ids = rows.map((r) => r.id);
  if (ids.length > 0) {
    await db
      .delete(ledgerTransactionSplits)
      .where(inArray(ledgerTransactionSplits.transactionId, ids));
  }
  await db
    .delete(ledgerTransactions)
    .where(inArray(ledgerTransactions.workspaceId, WORKSPACES));
  await db
    .delete(categories)
    .where(inArray(categories.id, [CAT_FOOD, CAT_FUN]));
}

let dbReady = false;

beforeAll(async () => {
  await cleanupAll(db);
  await db.insert(categories).values([
    {
      id: CAT_FOOD,
      key: "spec_el_food",
      label: "Spec food",
      nature: "essential",
      workspaceId: WS_A,
    },
    {
      id: CAT_FUN,
      key: "spec_el_fun",
      label: "Spec fun",
      nature: "discretionary",
      workspaceId: WS_A,
    },
  ]);
  dbReady = true;
});

afterAll(async () => {
  await cleanupAll(db);
  await pool.end();
});

function ensureDb(): void {
  if (!dbReady) {
    throw new Error("postgres is not reachable — run pnpm db:up first");
  }
}

describe("DrizzleCategoryMonthlyTotalsAdapter", () => {
  it("aggregates confirmed expenses per category and calendar month, split-aware", async () => {
    ensureDb();
    const augustA = tx({
      type: "expense",
      amountMinor: 3000n,
      businessDate: "2026-08-05",
      categoryId: CAT_FOOD,
    });
    const augustB = tx({
      type: "expense",
      amountMinor: 2000n,
      businessDate: "2026-08-20",
      categoryId: CAT_FOOD,
    });
    const july = tx({
      type: "expense",
      amountMinor: 4000n,
      businessDate: "2026-07-15",
      categoryId: CAT_FOOD,
    });
    // Split transaction: the head category is ignored
    // (INV-TRX-SPLIT-01) — each split lands in its own category+month.
    const splitTx = tx({
      type: "expense",
      amountMinor: 5000n,
      businessDate: "2026-08-10",
      categoryId: CAT_FOOD,
    });
    const noCategory = tx({
      type: "expense",
      amountMinor: 1500n,
      businessDate: "2026-08-12",
      categoryId: null,
    });
    await db.insert(ledgerTransactions).values([
      augustA,
      augustB,
      july,
      splitTx,
      noCategory,
      // Excluded rows: income, transfer, voided, other currency,
      // outside the window, other workspace.
      tx({
        type: "income",
        amountMinor: 9900n,
        businessDate: "2026-08-10",
        categoryId: CAT_FOOD,
      }),
      tx({
        type: "transfer",
        amountMinor: 8800n,
        businessDate: "2026-08-10",
        categoryId: CAT_FUN,
      }),
      tx({
        type: "expense",
        amountMinor: 7000n,
        businessDate: "2026-08-10",
        categoryId: CAT_FOOD,
        status: "voided",
      }),
      tx({
        type: "expense",
        amountMinor: 6000n,
        currency: "USD",
        businessDate: "2026-08-10",
        categoryId: CAT_FOOD,
      }),
      tx({
        type: "expense",
        amountMinor: 5000n,
        businessDate: "2025-08-31",
        categoryId: CAT_FOOD,
      }),
      tx({
        type: "expense",
        amountMinor: 5000n,
        businessDate: "2026-09-01",
        categoryId: CAT_FOOD,
      }),
      tx({
        type: "expense",
        amountMinor: 4000n,
        businessDate: "2026-08-10",
        categoryId: CAT_FUN,
        workspaceId: WS_B,
      }),
    ]);
    await db.insert(ledgerTransactionSplits).values([
      split(splitTx.id, CAT_FUN, 4000n),
      split(splitTx.id, CAT_FOOD, 1000n),
    ]);

    const rows = await adapter.expenseTotalsPerCategoryMonth(
      workspaceId(WS_A),
      "EUR",
      "2025-09-01",
      "2026-08-31",
    );

    const key = (r: { categoryId: string | null; month: string }) =>
      `${r.categoryId ?? "null"}:${r.month}`;
    const byKey = new Map(rows.map((r) => [key(r), r]));

    // August food: two head expenses (3000 + 2000) + one 1000 split
    // leg = 6000 across 3 distinct transactions.
    expect(byKey.get(`${CAT_FOOD}:2026-08`)).toEqual({
      categoryId: CAT_FOOD,
      categoryKey: "spec_el_food",
      categoryLabel: "Spec food",
      nature: "essential",
      month: "2026-08",
      totalMinor: 6000n,
      transactionCount: 3,
    });
    expect(byKey.get(`${CAT_FOOD}:2026-07`)).toMatchObject({
      totalMinor: 4000n,
      transactionCount: 1,
    });
    // The split's 4000 leg lands on fun for August (one transaction).
    expect(byKey.get(`${CAT_FUN}:2026-08`)).toMatchObject({
      categoryKey: "spec_el_fun",
      nature: "discretionary",
      totalMinor: 4000n,
      transactionCount: 1,
    });
    // NULL category bucket.
    expect(byKey.get("null:2026-08")).toMatchObject({
      categoryKey: null,
      categoryLabel: null,
      nature: null,
      totalMinor: 1500n,
      transactionCount: 1,
    });
    expect(rows).toHaveLength(4);
  });

  it("returns an empty list when nothing is eligible", async () => {
    ensureDb();
    const rows = await adapter.expenseTotalsPerCategoryMonth(
      workspaceId(WS_A),
      "JPY",
      "2025-09-01",
      "2026-08-31",
    );
    expect(rows).toEqual([]);
  });
});
