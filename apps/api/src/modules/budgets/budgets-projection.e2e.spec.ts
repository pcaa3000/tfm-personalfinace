import { randomUUID } from "node:crypto";

import { and, eq } from "drizzle-orm";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";

import {
  api,
  bootApp,
  cleanE2eData,
  closeTestDb,
  db,
  ensureE2eCategory,
  type AccountView,
  type ApiError,
  type E2eApp,
  type TxView,
} from "../../../test/e2e-helpers.js";
import { categories } from "../../drizzle/schema.js";

/**
 * E2e surface of the statistical budget projection (projected-budget T3 —
 * S2/S7, INV-PRB-06..10): confirmed transactions seeded across the last
 * six completed months produce a non-persisted proposal; an empty
 * workspace answers insufficient_data; workspaces never leak.
 */

const MARKER = "|e2e-projection-";
const ALICE = { "x-dev-user": "e2e-projection-alice" };
const BOB = { "x-dev-user": "e2e-projection-bob" };

let app: E2eApp;
let accountId: string;
let foodCategoryId: string;
let housingCategoryId: string;

interface ProjectionEntryBody {
  type: string;
  categoryId: string | null;
  concept: string;
  frequency: string;
  currency: string;
  amount: string;
  source: string;
  confidence: string;
  sampleSize: number;
}

interface ProjectionBody {
  currency: string;
  windowMonths: number;
  window: { from: string; to: string };
  insufficientData: boolean;
  uncategorizedRatioPercent: number;
  warnings: string[];
  entries: ProjectionEntryBody[];
}

/** The `day` of the month `monthsBack` completed months ago (UTC, mid-month safe). */
function dateInMonth(monthsBack: number, day: number): string {
  const now = new Date();
  const target = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsBack, day),
  );
  return target.toISOString().slice(0, 10);
}

async function workspaceIdOf(headers: Record<string, string>): Promise<string> {
  const ws = await api<{ workspaceId: string }>("/api/v1/workspace", { headers });
  return ws.body.workspaceId;
}

async function ensureCategory(
  headers: Record<string, string>,
  key: string,
  label: string,
): Promise<string> {
  const workspaceId = await workspaceIdOf(headers);
  const [existing] = await db
    .select()
    .from(categories)
    .where(and(eq(categories.key, key), eq(categories.workspaceId, workspaceId)))
    .limit(1);
  if (existing) {
    return existing.id;
  }
  const [created] = await db
    .insert(categories)
    .values({ id: randomUUID(), key, label, nature: "essential", workspaceId })
    .returning();
  if (!created) {
    throw new Error("failed to seed projection e2e category");
  }
  return created.id;
}

async function createTx(overrides: Record<string, unknown>): Promise<void> {
  const res = await api<TxView | ApiError>("/api/v1/transactions", {
    method: "POST",
    headers: ALICE,
    body: {
      accountId,
      type: "expense",
      amount: "100.00",
      currency: "PEN",
      businessDate: dateInMonth(1, 10),
      timezone: "UTC",
      concept: "e2e projection tx",
      idempotencyKey: `e2e-proj-${randomUUID()}`,
      ...overrides,
    },
  });
  if (res.status !== 201) {
    throw new Error(`seed transaction failed: ${JSON.stringify(res.body)}`);
  }
}

/**
 * Six completed months of history: fixed salary (uncategorized income),
 * fixed rent (housing) and variable groceries (food) — the amounts are
 * deliberately unstable (>30% spread) so the food group stays variable.
 */
async function seedSixMonths(): Promise<void> {
  for (const monthsBack of [6, 5, 4, 3, 2, 1]) {
    await createTx({
      type: "income",
      amount: "4500.00",
      businessDate: dateInMonth(monthsBack, 5),
      concept: "e2e nómina",
    });
    await createTx({
      type: "expense",
      amount: "1500.00",
      businessDate: dateInMonth(monthsBack, 6),
      concept: "e2e alquiler",
      categoryId: housingCategoryId,
    });
  }
  const groceries = ["400.00", "520.00", "380.00", "600.00", "450.00", "490.00"];
  for (const [index, amount] of groceries.entries()) {
    await createTx({
      type: "expense",
      amount,
      businessDate: dateInMonth(6 - index, 10),
      concept: "e2e supermercado",
      categoryId: foodCategoryId,
    });
  }
}

beforeAll(async () => {
  app = await bootApp();
  await cleanE2eData(MARKER);
}, 30_000);

beforeEach(async () => {
  await cleanE2eData(MARKER);
  const account = await api<AccountView>("/api/v1/accounts", {
    method: "POST",
    headers: ALICE,
    body: { name: "e2e projection soles", currency: "PEN" },
  });
  accountId = account.body.id;
  foodCategoryId = await ensureE2eCategory(ALICE);
  housingCategoryId = await ensureCategory(ALICE, "e2e-housing", "E2E Housing");
  // BOB only needs the account so cross-workspace fixtures resolve.
  await api<AccountView>("/api/v1/accounts", {
    method: "POST",
    headers: BOB,
    body: { name: "e2e projection bob", currency: "PEN" },
  });
});

afterAll(async () => {
  await cleanE2eData(MARKER);
  await app.close();
  await closeTestDb();
});

describe("GET /api/v1/budgets/projection (projected-budget T3 — S2/S6/S7)", () => {
  it("proposes recurring fixed entries and category averages from six months of confirmed history", async () => {
    await seedSixMonths();

    const res = await api<ProjectionBody>("/api/v1/budgets/projection?currency=PEN", {
      headers: ALICE,
    });
    expect(res.status).toBe(200);
    expect(res.body.currency).toBe("PEN");
    expect(res.body.windowMonths).toBe(6);
    expect(res.body.insufficientData).toBe(false);
    // INV-PRB-09: the proposal openly declares savings/debt are never projected.
    expect(res.body.warnings).toContain("savings_debt_not_projected");

    const salary = res.body.entries.find(
      (e) => e.type === "income" && e.source === "recurring",
    );
    expect(salary).toMatchObject({
      frequency: "monthly",
      amount: "4500.00",
      confidence: "high",
      sampleSize: 6,
      currency: "PEN",
    });

    const rent = res.body.entries.find(
      (e) => e.type === "expense" && e.source === "recurring",
    );
    expect(rent).toMatchObject({
      categoryId: housingCategoryId,
      frequency: "monthly",
      amount: "1500.00",
      source: "recurring",
    });

    // Groceries: variable — mean of 2840.00 over 6 months = 473.33 half-up.
    const food = res.body.entries.find(
      (e) => e.source === "category_average" && e.categoryId === foodCategoryId,
    );
    expect(food).toMatchObject({
      type: "expense",
      frequency: "monthly",
      amount: "473.33",
    });

    // Dedup: rent fully explains the housing category — no double counting.
    expect(
      res.body.entries.find(
        (e) => e.source === "category_average" && e.categoryId === housingCategoryId,
      ),
    ).toBeUndefined();

    // INV-PRB-09: never saving/debt entries.
    expect(res.body.entries.every((e) => e.type === "income" || e.type === "expense")).toBe(true);
  });

  it("never persists the proposal as real budget entries (INV-PRB-10)", async () => {
    await seedSixMonths();
    await api<ProjectionBody>("/api/v1/budgets/projection?currency=PEN", { headers: ALICE });
    const entries = await api<unknown[]>("/api/v1/budgets/entries", { headers: ALICE });
    expect(entries.body).toEqual([]);
  });

  it("answers insufficient_data for an empty workspace — no invented numbers (INV-PRB-08)", async () => {
    const res = await api<ProjectionBody>("/api/v1/budgets/projection?currency=PEN", {
      headers: ALICE,
    });
    expect(res.status).toBe(200);
    expect(res.body.insufficientData).toBe(true);
    expect(res.body.entries).toEqual([]);
  });

  it("isolates workspaces: Bob does not see Alice's history", async () => {
    await seedSixMonths();
    const bob = await api<ProjectionBody>("/api/v1/budgets/projection?currency=PEN", {
      headers: BOB,
    });
    expect(bob.status).toBe(200);
    expect(bob.body.insufficientData).toBe(true);
    expect(bob.body.entries).toEqual([]);
  });

  it("honours the months parameter within the clamped 3–12 range", async () => {
    await seedSixMonths();
    const res = await api<ProjectionBody>("/api/v1/budgets/projection?currency=PEN&months=3", {
      headers: ALICE,
    });
    expect(res.status).toBe(200);
    expect(res.body.windowMonths).toBe(3);
  });

  it("rejects a missing currency with INVALID_QUERY", async () => {
    const res = await api<ApiError>("/api/v1/budgets/projection", { headers: ALICE });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("INVALID_QUERY");
  });

  it("requires authentication", async () => {
    const res = await api<ApiError>("/api/v1/budgets/projection?currency=PEN");
    expect(res.status).toBe(401);
  });
});
