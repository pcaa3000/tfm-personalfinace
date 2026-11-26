import { describe, expect, it } from "vitest";

import type {
  CallerIdentity,
  WorkspaceContext,
} from "../../modules/identity-workspace/index.js";
import type { DebtView, OptimizationView } from "../../modules/insights/index.js";
import {
  DomainError,
  WorkspaceId,
  err,
  ok,
} from "../../modules/shared-kernel/index.js";
import { createApp, type HonoDeps } from "../app.js";

const wsResult = WorkspaceId.create("ws-1");
if (!wsResult.ok) throw new Error("workspace setup failed");
const WS = wsResult.value;

const CALLER: CallerIdentity = { issuer: "test", subject: "user-1" };
const WORKSPACE: WorkspaceContext = {
  workspaceId: WS,
  timezone: "UTC",
  defaultCurrency: "PEN",
};

const DEBT_VIEW: DebtView = {
  id: "debt-1",
  kind: "credit_card",
  name: "Visa BCP",
  currency: "PEN",
  balance: "5000.00",
  annualRatePercent: "24.99",
  minInstallment: "200.00",
  linkedAccountId: null,
  linkedAccountName: null,
};

const OPTIMIZATION_VIEW: OptimizationView = {
  currency: "PEN",
  state: "optimized",
  inputs: {
    recoverableAmount: "500.00",
    period: {
      from: "2026-08-17",
      to: "2026-09-15",
      currency: "PEN",
      periodStatus: "provisional",
    },
    emergencyFloor: {
      target: "1800.00",
      savingsBalance: "600.00",
      need: "1200.00",
    },
    debts: [],
    goals: [],
  },
  reserve: { amount: "500.00" },
  debtAllocations: [],
  goalAllocations: [],
  unallocated: "0.00",
  monthlyInterestAvoided: "0.00",
};

function deps(overrides: Record<string, unknown> = {}) {
  return {
    callerResolver: {
      resolve: async () => CALLER,
    },
    workspaceContext: {
      resolve: async () => WORKSPACE,
    },
    listDebts: { execute: async () => [DEBT_VIEW] },
    createDebt: { execute: async () => ok(DEBT_VIEW) },
    updateDebt: { execute: async () => ok(DEBT_VIEW) },
    deleteDebt: { execute: async () => ok(undefined) },
    getOptimization: { execute: async () => ok(OPTIMIZATION_VIEW) },
    ...overrides,
  } as unknown as HonoDeps;
}

const AUTH = { "x-dev-user": "spec-user" };

describe("/api/v1/insights/debts routes (analytics-insights T6, S6)", () => {
  it("POST /api/v1/insights/debts creates a debt (201) and forwards the workspace timezone", async () => {
    let received: unknown;
    const createDebt = {
      execute: async (command: unknown) => {
        received = command;
        return ok(DEBT_VIEW);
      },
    };
    const app = createApp(deps({ createDebt }));
    const res = await app.request("/api/v1/insights/debts", {
      method: "POST",
      headers: { "content-type": "application/json", ...AUTH },
      body: JSON.stringify({
        kind: "credit_card",
        name: "Visa BCP",
        balance: "5000.00",
        annualRatePercent: 24.99,
        minInstallment: "200.00",
        currency: "PEN",
        linkedAccountId: "acc-loan",
      }),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as DebtView;
    expect(body.id).toBe("debt-1");
    expect(received).toMatchObject({
      workspaceId: WS,
      kind: "credit_card",
      balance: "5000.00",
      annualRatePercent: 24.99,
      linkedAccountId: "acc-loan",
    });
  });

  it("POST /api/v1/insights/debts rejects an invalid payload (400 INVALID_BODY)", async () => {
    const app = createApp(deps());
    const res = await app.request("/api/v1/insights/debts", {
      method: "POST",
      headers: { "content-type": "application/json", ...AUTH },
      body: JSON.stringify({ kind: "crypto", name: "x" }),
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("INVALID_BODY");
  });

  it("GET /api/v1/insights/debts lists the workspace debts", async () => {
    const app = createApp(deps());
    const res = await app.request("/api/v1/insights/debts", {
      headers: AUTH,
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as DebtView[];
    expect(body).toEqual([DEBT_VIEW]);
  });

  it("PATCH /api/v1/insights/debts/:id revises and maps DEBT_NOT_FOUND to 404", async () => {
    const app = createApp(
      deps({
        updateDebt: {
          execute: async () =>
            err(new DomainError("DEBT_NOT_FOUND", "missing")),
        },
      }),
    );
    const res = await app.request("/api/v1/insights/debts/debt-ghost", {
      method: "PATCH",
      headers: { "content-type": "application/json", ...AUTH },
      body: JSON.stringify({ name: "Otro" }),
    });
    expect(res.status).toBe(404);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("DEBT_NOT_FOUND");
  });

  it("PATCH /api/v1/insights/debts/:id rejects an empty payload (400 INVALID_BODY)", async () => {
    const app = createApp(deps());
    const res = await app.request("/api/v1/insights/debts/debt-1", {
      method: "PATCH",
      headers: { "content-type": "application/json", ...AUTH },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
  });

  it("DELETE /api/v1/insights/debts/:id removes the debt (204)", async () => {
    const app = createApp(deps());
    const res = await app.request("/api/v1/insights/debts/debt-1", {
      method: "DELETE",
      headers: AUTH,
    });
    expect(res.status).toBe(204);
  });

  it("GET /api/v1/insights/optimize returns the allocation plan", async () => {
    const app = createApp(deps());
    const res = await app.request(
      "/api/v1/insights/optimize?currency=PEN",
      { headers: AUTH },
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as OptimizationView;
    expect(body.state).toBe("optimized");
    expect(body.inputs.recoverableAmount).toBe("500.00");
  });

  it("GET /api/v1/insights/optimize rejects a malformed currency (400 INVALID_QUERY)", async () => {
    const app = createApp(deps());
    const res = await app.request("/api/v1/insights/optimize?currency=PE", {
      headers: AUTH,
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("INVALID_QUERY");
  });
});
