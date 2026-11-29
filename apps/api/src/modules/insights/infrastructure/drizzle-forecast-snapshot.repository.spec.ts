import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inArray } from "drizzle-orm";

import { createDrizzleDb } from "../../../drizzle/db.js";
import { forecastSnapshots } from "../../../drizzle/schema.js";
import { WorkspaceId } from "../../shared-kernel/index.js";
import { DrizzleForecastSnapshotRepository } from "./drizzle-forecast-snapshot.repository.js";

const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgresql://tfm:tfm-local-dev@localhost:5432/personal_finance";

const WS_A = "drizzle-ins-snap-a";
const WORKSPACES = [WS_A];

const { db, pool } = createDrizzleDb(DATABASE_URL);
const repo = new DrizzleForecastSnapshotRepository(db);

function workspaceId(value: string): WorkspaceId {
  const result = WorkspaceId.create(value);
  if (!result.ok) throw result.error;
  return result.value;
}

const KEY = {
  workspaceId: workspaceId(WS_A),
  currency: "EUR",
  snapshotDate: "2026-09-15",
  lastTxHash: "hash-a",
};

async function clean(): Promise<void> {
  await db
    .delete(forecastSnapshots)
    .where(inArray(forecastSnapshots.workspaceId, WORKSPACES));
}

let dbReady = false;

beforeAll(async () => {
  await clean();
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

describe("DrizzleForecastSnapshotRepository", () => {
  it("returns null when no snapshot matches the key", async () => {
    ensureDb();
    const found = await repo.find({ ...KEY, lastTxHash: "hash-missing" });
    expect(found).toBeNull();
  });

  it("round-trips a saved snapshot by (workspaceId, currency, snapshotDate, lastTxHash)", async () => {
    ensureDb();
    await repo.save({
      ...KEY,
      payload: { p50: ["100.00", "98.50"], pNegative: "0.03" },
    });

    const found = await repo.find(KEY);

    expect(found).not.toBeNull();
    expect(found?.workspaceId.value).toBe(WS_A);
    expect(found?.currency).toBe("EUR");
    expect(found?.snapshotDate).toBe("2026-09-15");
    expect(found?.lastTxHash).toBe("hash-a");
    expect(found?.payload).toEqual({
      p50: ["100.00", "98.50"],
      pNegative: "0.03",
    });
    expect(found?.createdAt).toBeInstanceOf(Date);
  });

  it("overwrites the payload on save for the same key (upsert)", async () => {
    ensureDb();
    await repo.save({ ...KEY, lastTxHash: "hash-b", payload: { v: 1 } });
    await repo.save({ ...KEY, lastTxHash: "hash-b", payload: { v: 2 } });

    const found = await repo.find({ ...KEY, lastTxHash: "hash-b" });

    expect(found?.payload).toEqual({ v: 2 });
  });
});
