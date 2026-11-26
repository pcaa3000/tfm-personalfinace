import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inArray } from "drizzle-orm";

import { createDrizzleDb } from "../../../drizzle/db.js";
import {
  ledgerTransactionRevisions,
  ledgerTransactions,
} from "../../../drizzle/schema.js";
import { WorkspaceId } from "../../shared-kernel/index.js";
import { DrizzleLedgerHeadAdapter } from "./drizzle-ledger-head.adapter.js";

const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgresql://tfm:tfm-local-dev@localhost:5432/personal_finance";

const WS_A = "drizzle-ins-head-a";
const WS_B = "drizzle-ins-head-b";
const WORKSPACES = [WS_A, WS_B];

const { db, pool } = createDrizzleDb(DATABASE_URL);
const adapter = new DrizzleLedgerHeadAdapter(db);

function workspaceId(value: string): WorkspaceId {
  const result = WorkspaceId.create(value);
  if (!result.ok) throw result.error;
  return result.value;
}

let seq = 0;
function tx(values: {
  id: string;
  workspaceId?: string;
  type?: string;
  currency?: string;
  status?: string;
  confirmedAt: string;
}) {
  seq += 1;
  return {
    id: values.id,
    workspaceId: values.workspaceId ?? WS_A,
    idempotencyKey: `idem-head-${seq}`,
    type: values.type ?? "expense",
    amountMinor: 1_000n,
    currency: values.currency ?? "EUR",
    businessDate: new Date("2026-09-01T00:00:00Z"),
    timezone: "UTC",
    concept: `concept-head-${seq}`,
    merchant: null,
    accountId: null,
    destinationAccountId: null,
    categoryId: null,
    status: values.status ?? "confirmed",
    origin: "manual",
    confirmedAt: new Date(`${values.confirmedAt}T12:00:00Z`),
    confirmedBy: "spec-user",
  };
}

function rev(values: {
  id: string;
  transactionId: string;
  revisionNumber: number;
  kind?: string;
}) {
  return {
    id: values.id,
    transactionId: values.transactionId,
    revisionNumber: values.revisionNumber,
    kind: values.kind ?? "revision",
    changes: { note: "spec" },
    occurredAt: new Date("2026-09-15T12:00:00Z"),
    actor: "spec-user",
  };
}

const TX_IDS = ["head-tx-1", "head-tx-2", "head-tx-3", "head-tx-4", "head-tx-5"];

async function clean(): Promise<void> {
  await db
    .delete(ledgerTransactionRevisions)
    .where(inArray(ledgerTransactionRevisions.transactionId, TX_IDS));
  await db
    .delete(ledgerTransactions)
    .where(inArray(ledgerTransactions.workspaceId, WORKSPACES));
}

let dbReady = false;

beforeAll(async () => {
  await clean();
  await db.insert(ledgerTransactions).values([
    // Two confirmed EUR rows — head-tx-2 has the latest confirmedAt.
    tx({ id: "head-tx-1", confirmedAt: "2026-09-10" }),
    tx({ id: "head-tx-2", confirmedAt: "2026-09-15" }),
    // Voided EUR row — out of the confirmed count, revisions still count.
    tx({ id: "head-tx-3", status: "voided", confirmedAt: "2026-09-14" }),
    // Another currency and another workspace — fully out of scope.
    tx({ id: "head-tx-4", currency: "USD", confirmedAt: "2026-09-15" }),
    tx({
      id: "head-tx-5",
      workspaceId: WS_B,
      confirmedAt: "2026-09-15",
    }),
  ]);
  await db.insert(ledgerTransactionRevisions).values([
    rev({ id: "head-rev-1", transactionId: "head-tx-1", revisionNumber: 1 }),
    rev({ id: "head-rev-2", transactionId: "head-tx-1", revisionNumber: 2 }),
    rev({
      id: "head-rev-3",
      transactionId: "head-tx-3",
      revisionNumber: 1,
      kind: "void",
    }),
    rev({ id: "head-rev-4", transactionId: "head-tx-4", revisionNumber: 1 }),
    rev({ id: "head-rev-5", transactionId: "head-tx-5", revisionNumber: 1 }),
  ]);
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

describe("DrizzleLedgerHeadAdapter", () => {
  it("reads confirmed count, latest confirmed id and revision count for the workspace+currency", async () => {
    ensureDb();
    const head = await adapter.head(workspaceId(WS_A), "EUR");

    expect(head).toEqual({
      confirmedCount: 2,
      latestConfirmedTransactionId: "head-tx-2",
      revisionCount: 3,
    });
  });

  it("returns a null latest id and zero counts for an empty ledger", async () => {
    ensureDb();
    const head = await adapter.head(workspaceId(WS_A), "JPY");

    expect(head).toEqual({
      confirmedCount: 0,
      latestConfirmedTransactionId: null,
      revisionCount: 0,
    });
  });

  it("never mixes currencies or workspaces", async () => {
    ensureDb();
    const usd = await adapter.head(workspaceId(WS_A), "USD");
    const wsB = await adapter.head(workspaceId(WS_B), "EUR");

    expect(usd).toEqual({
      confirmedCount: 1,
      latestConfirmedTransactionId: "head-tx-4",
      revisionCount: 1,
    });
    expect(wsB).toEqual({
      confirmedCount: 1,
      latestConfirmedTransactionId: "head-tx-5",
      revisionCount: 1,
    });
  });
});
