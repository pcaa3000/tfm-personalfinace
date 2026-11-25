import { describe, expect, it, vi } from "vitest";

import type { AccountView } from "../../modules/accounts/application/account.view.js";
import type {
  CallerIdentity,
  WorkspaceContext,
} from "../../modules/identity-workspace/index.js";
import type {
  DistributeSavingsView,
  SavingsSummaryView,
} from "../../modules/savings/index.js";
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
  defaultCurrency: "EUR",
};

function summaryView(
  overrides: Partial<SavingsSummaryView> = {},
): SavingsSummaryView {
  return {
    currency: "EUR",
    targetPercent: 10,
    accounts: [],
    excludedAccounts: [],
    recommendation: {
      recommendedPercent: 10,
      recommendedMinor: "0",
      basis: "reference",
      monthsWithData: 0,
    },
    ...overrides,
  };
}

function distributeView(): DistributeSavingsView {
  return {
    distributionId: "dist-1",
    sourceAccountId: "acc-src",
    currency: "EUR",
    businessDate: "2026-03-15",
    amountMinor: "100",
    transfers: [],
  };
}

/**
 * Minimal deps: only what the savings routes plus the auth middleware
 * need — every other route dep is optional or stubbed inert. Mirrors
 * the existing route-spec pattern without duplicating the full stub
 * catalogue (the savings deps are the system under test here).
 */
function makeDeps(options: { authenticated?: boolean } = {}) {
  const authenticated = options.authenticated ?? true;
  return {
    callerResolver: {
      resolve: vi.fn(async () => (authenticated ? CALLER : null)),
    },
    workspaceContext: {
      resolve: vi.fn(async () => WORKSPACE),
    },
    recordManual: { execute: vi.fn() },
    listTransactions: { execute: vi.fn(async () => []) },
    reviseTransaction: { execute: vi.fn() },
    voidTransaction: { execute: vi.fn() },
    listRevisions: { execute: vi.fn(async () => ok([])) },
    createAccount: { execute: vi.fn() },
    listAccounts: { execute: vi.fn(async () => [] as AccountView[]) },
    reviseAccount: { execute: vi.fn() },
    archiveAccount: { execute: vi.fn() },
    categoryCatalog: { listForWorkspace: vi.fn(async () => []) },
    createCategory: { execute: vi.fn() },
    reviseCategory: { execute: vi.fn() },
    archiveCategory: { execute: vi.fn() },
    listCurrencies: { execute: vi.fn(async () => []) },
    listIsoCatalog: { execute: vi.fn(() => []) },
    addCurrency: { execute: vi.fn() },
    reviseCurrency: { execute: vi.fn() },
    archiveCurrency: { execute: vi.fn() },
    updatePreferences: { execute: vi.fn(async () => ok(WORKSPACE)) },
    listNotifications: { execute: vi.fn(async () => []) },
    uploadReceipt: { execute: vi.fn() },
    listReceiptScans: {
      execute: vi.fn(async () => ({ items: [], nextCursor: null })),
    },
    getReceiptScan: { execute: vi.fn() },
    getReceiptFile: { execute: vi.fn() },
    deleteReceiptFile: { execute: vi.fn() },
    getReceiptDraft: { execute: vi.fn() },
    confirmReceiptDraft: { execute: vi.fn() },
    rejectReceiptScan: { execute: vi.fn() },
    retryReceiptScan: { execute: vi.fn() },
    purgeReceiptMedia: { execute: vi.fn(async () => 0) },
    uploadVoiceNote: { execute: vi.fn() },
    listVoiceNotes: {
      execute: vi.fn(async () => ({ items: [], nextCursor: null })),
    },
    getVoiceNote: { execute: vi.fn() },
    getVoiceFile: { execute: vi.fn() },
    getVoiceDraft: { execute: vi.fn() },
    confirmVoiceDraft: { execute: vi.fn() },
    rejectVoiceNote: { execute: vi.fn() },
    retryVoiceNote: { execute: vi.fn() },
    getVoiceConsent: { execute: vi.fn() },
    setVoiceConsent: { execute: vi.fn() },
    getSavingsSummary: {
      execute: vi.fn(async () => ok(summaryView())),
    },
    updateSavingsPlan: {
      execute: vi.fn(async () =>
        ok({
          planId: "plan-1",
          workspaceId: "ws-1",
          targetPercent: 10,
          accounts: [],
        }),
      ),
    },
    distributeSavings: {
      execute: vi.fn(async () => ok(distributeView())),
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

describe("GET /api/v1/savings/summary", () => {
  it("returns 401 UNAUTHENTICATED when the caller cannot be resolved", async () => {
    const app = createApp(makeDeps({ authenticated: false }));
    const res = await app.request("/api/v1/savings/summary");
    expect(res.status).toBe(401);
    expect(((await res.json()) as { code: string }).code).toBe("UNAUTHENTICATED");
  });

  it("returns the summary view", async () => {
    const app = createApp(makeDeps());
    const res = await app.request("/api/v1/savings/summary");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { recommendation: { basis: string } };
    expect(body.recommendation.basis).toBe("reference");
  });
});

describe("PATCH /api/v1/savings/plan", () => {
  it("rejects an empty body and invalid percent shapes", async () => {
    const app = createApp(makeDeps());
    const empty = await app.request("/api/v1/savings/plan", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(empty.status).toBe(400);
    expect(((await empty.json()) as { code: string }).code).toBe("INVALID_BODY");

    const bad = await app.request("/api/v1/savings/plan", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ targetPercent: 120 }),
    });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { code: string }).code).toBe("INVALID_BODY");
  });

  it("maps domain errors to the {code,message} envelope", async () => {
    const deps = makeDeps();
    deps.updateSavingsPlan.execute = vi.fn(async () =>
      err(
        new DomainError(
          "SAVINGS_PERCENTS_SUM_INVALID",
          "Active savings percents must sum exactly 100.00%",
        ),
      ),
    );
    const app = createApp(deps);
    const res = await app.request("/api/v1/savings/plan", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        percentages: [{ accountId: "a1", percent: 99 }],
      }),
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe("SAVINGS_PERCENTS_SUM_INVALID");
  });
});

describe("POST /api/v1/savings/distribute", () => {
  it("validates the payload envelope", async () => {
    const app = createApp(makeDeps());
    const res = await app.request("/api/v1/savings/distribute", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sourceAccountId: "acc-1", amountMinor: -5 }),
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe("INVALID_BODY");
  });

  it("returns 201 with the distribution view", async () => {
    const app = createApp(makeDeps());
    const res = await app.request("/api/v1/savings/distribute", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sourceAccountId: "acc-src", amountMinor: 100 }),
    });
    expect(res.status).toBe(201);
    expect(((await res.json()) as { distributionId: string }).distributionId).toBe("dist-1");
  });
});
