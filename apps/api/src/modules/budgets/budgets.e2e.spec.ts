import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import { inArray, like } from "drizzle-orm";

import {
  api,
  bootApp,
  cleanE2eData,
  closeTestDb,
  db,
  type ApiError,
  type E2eApp,
} from "../../../test/e2e-helpers.js";
import { budgetEntries, workspaces } from "../../drizzle/schema.js";

const MARKER = "|e2e-budget-";
const ALICE = { "x-dev-user": "e2e-budget-alice" };
const BOB = { "x-dev-user": "e2e-budget-bob" };

let app: E2eApp;

interface EntryBody {
  id: string;
  type: string;
  categoryId: string | null;
  concept: string;
  frequency: string;
  currency: string;
  amount: string;
  monthlyAmount: string;
  annualAmount: string;
  notes: string | null;
}

interface SummaryBody {
  currencies: Array<{
    currency: string;
    totals: Record<
      "income" | "expense" | "saving" | "debt",
      { monthly: string; annual: string }
    >;
  }>;
}

/**
 * budget_entries has no FK into workspaces/categories (soft references
 * by design), so the shared cleanE2eData cannot cascade it — this
 * spec wipes its own rows for marker-owned workspaces first.
 */
async function cleanBudgetData(): Promise<void> {
  const owned = await db
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(like(workspaces.identityKey, `%${MARKER}%`));
  const ids = owned.map((w) => w.id);
  if (ids.length > 0) {
    await db
      .delete(budgetEntries)
      .where(inArray(budgetEntries.workspaceId, ids));
  }
  await cleanE2eData(MARKER);
}

beforeAll(async () => {
  app = await bootApp();
  await cleanBudgetData();
}, 30_000);

beforeEach(async () => {
  await cleanBudgetData();
});

afterAll(async () => {
  await cleanBudgetData();
  await app.close();
  await closeTestDb();
});

async function createEntry(
  body: Record<string, unknown>,
  headers: Record<string, string> = ALICE,
): Promise<{ status: number; body: EntryBody | ApiError }> {
  return api<EntryBody | ApiError>("/api/v1/budgets/entries", {
    method: "POST",
    headers,
    body,
  });
}

const SALARY = {
  type: "income",
  concept: "Sueldo",
  frequency: "monthly",
  currency: "PEN",
  amount: "4500.00",
};

describe("POST /api/v1/budgets/entries (annual-budget T5, S1/S6)", () => {
  it("creates an entry answering decimal strings on the wire (INV-DIN-03)", async () => {
    const res = await createEntry(SALARY);
    expect(res.status).toBe(201);
    const body = res.body as EntryBody;
    expect(body.type).toBe("income");
    expect(body.concept).toBe("Sueldo");
    expect(body.amount).toBe("4500.00");
    expect(body.monthlyAmount).toBe("4500.00");
    expect(body.annualAmount).toBe("54000.00");
    expect(body.categoryId).toBeNull();
    expect(body.notes).toBeNull();
  });

  it("rejects non-positive amounts with BUDGET_AMOUNT_NOT_POSITIVE (INV-PRB-01)", async () => {
    const res = await createEntry({ ...SALARY, amount: "0.00" });
    expect(res.status).toBe(400);
    expect((res.body as ApiError).code).toBe("BUDGET_AMOUNT_NOT_POSITIVE");

    const list = await api<EntryBody[]>("/api/v1/budgets/entries", { headers: ALICE });
    expect(list.body).toEqual([]);
  });

  it("rejects invalid type/frequency with INVALID_BODY", async () => {
    for (const patch of [{ type: "transfer" }, { frequency: "weekly" }]) {
      const res = await createEntry({ ...SALARY, ...patch });
      expect(res.status).toBe(400);
      expect((res.body as ApiError).code).toBe("INVALID_BODY");
    }
  });

  it("requires authentication", async () => {
    const res = await api<ApiError>("/api/v1/budgets/entries", {
      method: "POST",
      body: SALARY,
    });
    expect(res.status).toBe(401);
  });
});

describe("GET /api/v1/budgets/entries (annual-budget T5, S1 — INV-PRB-05)", () => {
  it("lists only the caller workspace entries", async () => {
    await createEntry(SALARY, ALICE);
    await createEntry({ ...SALARY, concept: "Ajeno" }, BOB);

    const alice = await api<EntryBody[]>("/api/v1/budgets/entries", { headers: ALICE });
    expect(alice.status).toBe(200);
    expect(alice.body).toHaveLength(1);
    expect(alice.body[0]!.concept).toBe("Sueldo");
  });
});

describe("PATCH/DELETE /api/v1/budgets/entries/:id (annual-budget T5, S1)", () => {
  it("revises an entry and reflects the normalization", async () => {
    const created = await createEntry({
      type: "expense",
      concept: "Seguro",
      frequency: "annual",
      currency: "PEN",
      amount: "1200.00",
    });
    expect(created.status).toBe(201);
    const id = (created.body as EntryBody).id;

    const res = await api<EntryBody>(`/api/v1/budgets/entries/${id}`, {
      method: "PATCH",
      headers: ALICE,
      body: { concept: "Seguro vehicular", notes: "renovar en marzo" },
    });
    expect(res.status).toBe(200);
    expect(res.body.concept).toBe("Seguro vehicular");
    expect(res.body.notes).toBe("renovar en marzo");
    expect(res.body.monthlyAmount).toBe("100.00");
    expect(res.body.annualAmount).toBe("1200.00");
  });

  it("answers 404 for unknown or foreign ids (INV-PRB-05)", async () => {
    const created = await createEntry(SALARY, BOB);
    const id = (created.body as EntryBody).id;

    const foreign = await api<ApiError>(`/api/v1/budgets/entries/${id}`, {
      method: "PATCH",
      headers: ALICE,
      body: { concept: "robo" },
    });
    expect(foreign.status).toBe(404);
    expect(foreign.body.code).toBe("BUDGET_ENTRY_NOT_FOUND");

    const missing = await api<ApiError>("/api/v1/budgets/entries/nope", {
      method: "DELETE",
      headers: ALICE,
    });
    expect(missing.status).toBe(404);
  });

  it("deletes an entry (204) and a second delete answers 404", async () => {
    const created = await createEntry(SALARY);
    const id = (created.body as EntryBody).id;

    const res = await api<null>(`/api/v1/budgets/entries/${id}`, {
      method: "DELETE",
      headers: ALICE,
    });
    expect(res.status).toBe(204);

    const list = await api<EntryBody[]>("/api/v1/budgets/entries", { headers: ALICE });
    expect(list.body).toEqual([]);

    const again = await api<ApiError>(`/api/v1/budgets/entries/${id}`, {
      method: "DELETE",
      headers: ALICE,
    });
    expect(again.status).toBe(404);
  });
});

describe("GET /api/v1/budgets/summary (annual-budget T5, S3 — INV-PRB-02)", () => {
  it("answers per-type totals per currency with both normalizations, never mixing currencies", async () => {
    await createEntry(SALARY);
    await createEntry({
      type: "expense",
      concept: "Alquiler",
      frequency: "monthly",
      currency: "PEN",
      amount: "1500.00",
    });
    await createEntry({
      type: "expense",
      concept: "Seguro anual",
      frequency: "annual",
      currency: "PEN",
      amount: "1200.00",
    });
    await createEntry({
      type: "saving",
      concept: "Fondo emergencia",
      frequency: "monthly",
      currency: "PEN",
      amount: "450.00",
    });
    await createEntry({
      type: "income",
      concept: "Freelance USD",
      frequency: "monthly",
      currency: "USD",
      amount: "200.00",
    });

    const res = await api<SummaryBody>("/api/v1/budgets/summary", { headers: ALICE });
    expect(res.status).toBe(200);
    expect(res.body.currencies.map((group) => group.currency)).toEqual(["PEN", "USD"]);

    const pen = res.body.currencies.find((group) => group.currency === "PEN")!;
    expect(pen.totals.income).toEqual({ monthly: "4500.00", annual: "54000.00" });
    // expense: 1500 monthly + 1200/12=100 monthly → 1600.00
    expect(pen.totals.expense).toEqual({ monthly: "1600.00", annual: "19200.00" });
    expect(pen.totals.saving).toEqual({ monthly: "450.00", annual: "5400.00" });
    expect(pen.totals.debt).toEqual({ monthly: "0.00", annual: "0.00" });

    const usd = res.body.currencies.find((group) => group.currency === "USD")!;
    expect(usd.totals.income).toEqual({ monthly: "200.00", annual: "2400.00" });
  });

  it("answers empty currencies when the workspace has no entries", async () => {
    const res = await api<SummaryBody>("/api/v1/budgets/summary", { headers: ALICE });
    expect(res.status).toBe(200);
    expect(res.body.currencies).toEqual([]);
  });
});
