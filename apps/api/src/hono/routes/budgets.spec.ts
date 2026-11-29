import { describe, expect, it, vi } from "vitest";

import type {
  CallerIdentity,
  WorkspaceContext,
} from "../../modules/identity-workspace/index.js";
import type {
  BudgetEntryView,
  BudgetSummaryView,
} from "../../modules/budgets/index.js";
import {
  DomainError,
  WorkspaceId,
  err,
  ok,
} from "../../modules/shared-kernel/index.js";
import { createApp } from "../app.js";

const wsResult = WorkspaceId.create("ws-1");
if (!wsResult.ok) throw new Error("workspace setup failed");
const WS = wsResult.value;

const CALLER: CallerIdentity = { issuer: "test", subject: "user-1" };
const WORKSPACE: WorkspaceContext = {
  workspaceId: WS,
  timezone: "UTC",
  defaultCurrency: "PEN",
};

function entryView(overrides: Partial<BudgetEntryView> = {}): BudgetEntryView {
  return {
    id: "entry-1",
    type: "expense",
    categoryId: null,
    concept: "Supermercado",
    frequency: "monthly",
    currency: "PEN",
    amount: "500.00",
    monthlyAmount: "500.00",
    annualAmount: "6000.00",
    notes: null,
    ...overrides,
  };
}

function summaryView(): BudgetSummaryView {
  return {
    currencies: [
      {
        currency: "PEN",
        totals: {
          income: { monthly: "3000.00", annual: "36000.00" },
          expense: { monthly: "500.00", annual: "6000.00" },
          saving: { monthly: "0.00", annual: "0.00" },
          debt: { monthly: "0.00", annual: "0.00" },
        },
      },
    ],
  };
}

function projectionView() {
  return {
    currency: "PEN",
    windowMonths: 6,
    window: { from: "2026-01-01", to: "2026-06-30" },
    insufficientData: false,
    uncategorizedRatioPercent: 0,
    warnings: ["savings_debt_not_projected"],
    entries: [
      {
        type: "expense",
        categoryId: "cat-housing",
        concept: "Alquiler",
        frequency: "monthly",
        currency: "PEN",
        amount: "1500.00",
        source: "recurring",
        confidence: "high",
        sampleSize: 6,
      },
    ],
  };
}

/** Minimal deps: only the budgets routes plus the auth middleware. */
function makeDeps(options: { authenticated?: boolean } = {}) {
  const authenticated = options.authenticated ?? true;
  return {
    callerResolver: {
      resolve: vi.fn(async () => (authenticated ? CALLER : null)),
    },
    workspaceContext: {
      resolve: vi.fn(async () => WORKSPACE),
    },
    listBudgetEntries: { execute: vi.fn(async () => [entryView()]) },
    createBudgetEntry: { execute: vi.fn(async () => ok(entryView())) },
    updateBudgetEntry: { execute: vi.fn(async () => ok(entryView())) },
    deleteBudgetEntry: { execute: vi.fn(async () => ok(undefined)) },
    getBudgetSummary: { execute: vi.fn(async () => summaryView()) },
    getBudgetProjection: { execute: vi.fn(async () => ok(projectionView())) },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

function post(body: unknown) {
  return {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  };
}

function patch(body: unknown) {
  return {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  };
}

const VALID_CREATE = {
  type: "expense",
  concept: "Supermercado",
  frequency: "monthly",
  currency: "PEN",
  amount: "500.00",
};

describe("budgets routes (annual-budget T5, S1/S3)", () => {
  it("answers 401 UNAUTHENTICATED when the caller cannot be resolved", async () => {
    const app = createApp(makeDeps({ authenticated: false }));
    for (const path of ["/api/v1/budgets/entries", "/api/v1/budgets/summary"]) {
      const res = await app.request(path);
      expect(res.status).toBe(401);
      expect(((await res.json()) as { code: string }).code).toBe("UNAUTHENTICATED");
    }
  });

  it("GET /entries answers the workspace entries", async () => {
    const app = createApp(makeDeps());
    const res = await app.request("/api/v1/budgets/entries");
    expect(res.status).toBe(200);
    const body = (await res.json()) as BudgetEntryView[];
    expect(body).toHaveLength(1);
    expect(body[0]!.amount).toBe("500.00");
  });

  it("POST /entries creates an entry (201) with workspace from auth context", async () => {
    const deps = makeDeps();
    const app = createApp(deps);
    const res = await app.request("/api/v1/budgets/entries", post(VALID_CREATE));
    expect(res.status).toBe(201);
    expect(deps.createBudgetEntry.execute).toHaveBeenCalledWith(
      expect.objectContaining({ workspaceId: WS, concept: "Supermercado" }),
    );
  });

  it("POST /entries rejects invalid bodies with INVALID_BODY", async () => {
    const app = createApp(makeDeps());
    for (const body of [
      {},
      { ...VALID_CREATE, type: "transfer" },
      { ...VALID_CREATE, frequency: "weekly" },
      { ...VALID_CREATE, concept: "" },
      { ...VALID_CREATE, amount: "" },
      { ...VALID_CREATE, currency: "PE" },
    ]) {
      const res = await app.request("/api/v1/budgets/entries", post(body));
      expect(res.status).toBe(400);
      expect(((await res.json()) as { code: string }).code).toBe("INVALID_BODY");
    }
  });

  it("POST /entries maps domain errors to the {code,message} envelope", async () => {
    const deps = makeDeps();
    deps.createBudgetEntry.execute = vi.fn(async () =>
      err(new DomainError("BUDGET_AMOUNT_NOT_POSITIVE", "must be positive")),
    );
    const app = createApp(deps);
    const res = await app.request("/api/v1/budgets/entries", post(VALID_CREATE));
    expect(res.status).toBe(400);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("BUDGET_AMOUNT_NOT_POSITIVE");
  });

  it("PATCH /entries/:id revises and answers the view", async () => {
    const deps = makeDeps();
    const app = createApp(deps);
    const res = await app.request(
      "/api/v1/budgets/entries/entry-1",
      patch({ concept: "Editado", categoryId: null }),
    );
    expect(res.status).toBe(200);
    expect(deps.updateBudgetEntry.execute).toHaveBeenCalledWith(
      expect.objectContaining({ entryId: "entry-1", concept: "Editado", categoryId: null }),
    );
  });

  it("PATCH /entries/:id rejects an empty revision body", async () => {
    const app = createApp(makeDeps());
    const res = await app.request("/api/v1/budgets/entries/entry-1", patch({}));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe("INVALID_BODY");
  });

  it("PATCH /entries/:id maps BUDGET_ENTRY_NOT_FOUND to 404", async () => {
    const deps = makeDeps();
    deps.updateBudgetEntry.execute = vi.fn(async () =>
      err(new DomainError("BUDGET_ENTRY_NOT_FOUND", "missing")),
    );
    const app = createApp(deps);
    const res = await app.request(
      "/api/v1/budgets/entries/missing",
      patch({ concept: "x" }),
    );
    expect(res.status).toBe(404);
    expect(((await res.json()) as { code: string }).code).toBe("BUDGET_ENTRY_NOT_FOUND");
  });

  it("DELETE /entries/:id answers 204 and 404 when missing", async () => {
    const deps = makeDeps();
    const app = createApp(deps);
    const res = await app.request("/api/v1/budgets/entries/entry-1", {
      method: "DELETE",
    });
    expect(res.status).toBe(204);

    deps.deleteBudgetEntry.execute = vi.fn(async () =>
      err(new DomainError("BUDGET_ENTRY_NOT_FOUND", "missing")),
    );
    const missing = await app.request("/api/v1/budgets/entries/missing", {
      method: "DELETE",
    });
    expect(missing.status).toBe(404);
  });

  it("GET /summary answers the per-currency totals", async () => {
    const app = createApp(makeDeps());
    const res = await app.request("/api/v1/budgets/summary");
    expect(res.status).toBe(200);
    const body = (await res.json()) as BudgetSummaryView;
    expect(body.currencies[0]!.totals.income.monthly).toBe("3000.00");
  });
});

describe("GET /api/v1/budgets/projection route (projected-budget T3, S2/S7)", () => {
  it("answers the projection view with workspace + timezone from auth context", async () => {
    const deps = makeDeps();
    const app = createApp(deps);
    const res = await app.request("/api/v1/budgets/projection?currency=PEN&months=3");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { windowMonths: number; entries: unknown[] };
    expect(body.windowMonths).toBe(6);
    expect(deps.getBudgetProjection.execute).toHaveBeenCalledWith({
      workspaceId: WS,
      currency: "PEN",
      timezone: "UTC",
      months: 3,
    });
  });

  it("omits months when the client does not send it", async () => {
    const deps = makeDeps();
    const app = createApp(deps);
    const res = await app.request("/api/v1/budgets/projection?currency=PEN");
    expect(res.status).toBe(200);
    expect(deps.getBudgetProjection.execute).toHaveBeenCalledWith({
      workspaceId: WS,
      currency: "PEN",
      timezone: "UTC",
    });
  });

  it("rejects invalid query params with INVALID_QUERY", async () => {
    const app = createApp(makeDeps());
    for (const query of ["", "?currency=PE", "?currency=PEN&months=abc"]) {
      const res = await app.request(`/api/v1/budgets/projection${query}`);
      expect(res.status).toBe(400);
      expect(((await res.json()) as { code: string }).code).toBe("INVALID_QUERY");
    }
  });

  it("maps domain errors to the {code,message} envelope", async () => {
    const deps = makeDeps();
    deps.getBudgetProjection.execute = vi.fn(async () =>
      err(new DomainError("TIMEZONE_INVALID", "bad timezone")),
    );
    const app = createApp(deps);
    const res = await app.request("/api/v1/budgets/projection?currency=PEN");
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe("TIMEZONE_INVALID");
  });

  it("answers 401 UNAUTHENTICATED when the caller cannot be resolved", async () => {
    const app = createApp(makeDeps({ authenticated: false }));
    const res = await app.request("/api/v1/budgets/projection?currency=PEN");
    expect(res.status).toBe(401);
  });
});
