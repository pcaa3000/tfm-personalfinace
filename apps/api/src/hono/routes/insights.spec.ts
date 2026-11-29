import { describe, expect, it, vi } from "vitest";

import type {
  CallerIdentity,
  WorkspaceContext,
} from "../../modules/identity-workspace/index.js";
import type {
  AnomaliesView,
  ElasticityView,
  ForecastExplanationResponse,
  ForecastResponse,
  ForecastSnapshot,
  ForecastView,
  RecurringFlowsView,
} from "../../modules/insights/index.js";
import {
  DomainError,
  WorkspaceId,
  err,
  ok,
  type Result,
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

const RECURRING_FLOWS_VIEW: RecurringFlowsView = {
  currency: "EUR",
  window: { from: "2025-09-15", to: "2026-09-15" },
  lookbackMonths: 12,
  groups: [
    {
      groupKind: "merchant",
      key: "acme corp",
      label: "acme corp",
      kind: "income",
      classification: "fixed",
      cadence: "monthly",
      typicalAmount: "3000.00",
      occurrences: 6,
      transactionIds: ["tx-1", "tx-2", "tx-3"],
    },
  ],
};

const FORECAST_VIEW: ForecastView = {
  currency: "EUR",
  snapshotDate: "2026-09-15",
  horizonDays: 30,
  seed: 12345,
  trajectories: 1000,
  lastTxHash: "hash-a",
  window: { from: "2025-09-15", to: "2026-09-15" },
  lookbackMonths: 12,
  startBalance: "1000.00",
  groups: [],
  fixedProjections: [],
  variableGroups: [],
  days: [],
  negativeTrajectories: 0,
  probabilityBelowZero: "0.0000",
  zeroCrossing: null,
};

const ANOMALIES_VIEW: AnomaliesView = {
  currency: "EUR",
  window: { from: "2025-09-15", to: "2026-09-15" },
  lookbackMonths: 12,
  anomalies: [
    {
      type: "duplicate_charge",
      groupKind: "merchant",
      key: "farmacia sol",
      label: "farmacia sol",
      severity: "high",
      amount: "45.00",
      occurrences: 2,
      firstTransactionId: "tx-dup-a",
      firstDate: "2026-09-10",
      secondTransactionId: "tx-dup-b",
      secondDate: "2026-09-12",
      lastTransactionId: "tx-dup-b",
      lastDate: "2026-09-12",
      daysApart: 2,
      categoryId: null,
      categoryLabel: null,
      transactionIds: ["tx-dup-a", "tx-dup-b"],
    },
  ],
};

const ELASTICITY_VIEW: ElasticityView = {
  currency: "EUR",
  window: { from: "2025-09-01", to: "2026-08-31" },
  lookbackMonths: 12,
  categories: [
    {
      categoryId: "cat-food",
      key: "food",
      label: "Comida",
      nature: "discretionary",
      elasticity: "flexible",
      confidence: "full",
      flexibility: "55.00",
      suggestedCutCeiling: "80.00",
      typicalMonth: "150.00",
      minMonth: "70.00",
      maxMonth: "400.00",
      monthsObserved: 12,
      monthsInWindow: 12,
      months: [{ month: "2026-08", total: "400.00" }],
    },
  ],
};

const EXPLANATION_RESPONSE: ForecastExplanationResponse = {
  cached: false,
  forecast: FORECAST_VIEW,
  explanation: {
    locale: "es",
    source: "template",
    text: "Tu saldo se mantiene estable.",
  },
};

const SNAPSHOT: ForecastSnapshot = {
  workspaceId: WS,
  currency: "EUR",
  snapshotDate: "2026-09-15",
  lastTxHash: "hash-a",
  payload: { p50: ["100.00"] },
  createdAt: new Date("2026-09-15T12:00:00Z"),
};

// Required stubs for every mounted router — mirrors the convention in
// reports.spec.ts; only the insights deps are exercised here.
function makeDeps(options: { authenticated?: boolean } = {}) {
  const authenticated = options.authenticated ?? true;
  const unusedResult = vi.fn(
    async (): Promise<Result<never, DomainError>> =>
      err(new DomainError("UNUSED", "unused in these specs")),
  );
  return {
    callerResolver: {
      resolve: vi.fn(async () => (authenticated ? CALLER : null)),
    },
    workspaceContext: {
      resolve: vi.fn(async () => WORKSPACE),
    },
    recordManual: { execute: unusedResult },
    listTransactions: { execute: vi.fn(async () => []) },
    reviseTransaction: { execute: unusedResult },
    voidTransaction: { execute: unusedResult },
    listRevisions: { execute: vi.fn(async () => ok([])) },
    createAccount: { execute: unusedResult },
    listAccounts: { execute: vi.fn(async () => []) },
    reviseAccount: { execute: unusedResult },
    archiveAccount: { execute: unusedResult },
    categoryCatalog: { listForWorkspace: vi.fn(async () => []) },
    createCategory: { execute: unusedResult },
    reviseCategory: { execute: unusedResult },
    archiveCategory: { execute: unusedResult },
    listCurrencies: { execute: vi.fn(async () => []) },
    listIsoCatalog: { execute: vi.fn(() => []) },
    addCurrency: { execute: unusedResult },
    reviseCurrency: { execute: unusedResult },
    archiveCurrency: { execute: unusedResult },
    updatePreferences: { execute: vi.fn(async () => ok(WORKSPACE)) },
    listNotifications: { execute: vi.fn(async () => []) },
    getBalance: { execute: vi.fn(async () => []) },
    uploadReceipt: { execute: unusedResult },
    listReceiptScans: {
      execute: vi.fn(async () => ({ items: [], nextCursor: null })),
    },
    getReceiptScan: { execute: unusedResult },
    getReceiptFile: { execute: unusedResult },
    deleteReceiptFile: { execute: unusedResult },
    getReceiptDraft: { execute: unusedResult },
    confirmReceiptDraft: { execute: unusedResult },
    rejectReceiptScan: { execute: unusedResult },
    retryReceiptScan: { execute: unusedResult },
    purgeReceiptMedia: { execute: vi.fn(async () => 0) },
    uploadVoiceNote: { execute: unusedResult },
    listVoiceNotes: {
      execute: vi.fn(async () => ({ items: [], nextCursor: null })),
    },
    getVoiceNote: { execute: unusedResult },
    getVoiceFile: { execute: unusedResult },
    getVoiceDraft: { execute: unusedResult },
    confirmVoiceDraft: { execute: unusedResult },
    rejectVoiceNote: { execute: unusedResult },
    retryVoiceNote: { execute: unusedResult },
    getVoiceConsent: {
      execute: vi.fn(async () => ({
        provider: "gemini",
        granted: false,
        grantedAt: null,
        revokedAt: null,
      })),
    },
    setVoiceConsent: {
      execute: vi.fn(async () => ({
        provider: "gemini",
        granted: false,
        grantedAt: null,
        revokedAt: null,
      })),
    },
    // The deps under test.
    recurringFlows: {
      execute: vi.fn(
        async (): Promise<Result<RecurringFlowsView, DomainError>> =>
          ok(RECURRING_FLOWS_VIEW),
      ),
    },
    forecastSnapshots: {
      find: vi.fn(async (): Promise<ForecastSnapshot | null> => SNAPSHOT),
      save: vi.fn(async () => undefined),
    },
    forecast: {
      execute: vi.fn(
        async (): Promise<Result<ForecastResponse, DomainError>> =>
          ok({ cached: false, forecast: FORECAST_VIEW }),
      ),
    },
    anomalies: {
      execute: vi.fn(
        async (): Promise<Result<AnomaliesView, DomainError>> =>
          ok(ANOMALIES_VIEW),
      ),
    },
    elasticity: {
      execute: vi.fn(
        async (): Promise<Result<ElasticityView, DomainError>> =>
          ok(ELASTICITY_VIEW),
      ),
    },
    forecastExplanation: {
      execute: vi.fn(
        async (): Promise<
          Result<ForecastExplanationResponse, DomainError>
        > => ok(EXPLANATION_RESPONSE),
      ),
    },
  };
}

describe("GET /api/v1/insights/recurring-flows", () => {
  it("returns 200 with the recurring-flows payload", async () => {
    const deps = makeDeps();
    const app = createApp(deps);

    const res = await app.request(
      "/api/v1/insights/recurring-flows?currency=EUR",
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(RECURRING_FLOWS_VIEW);
  });

  it("passes the currency and the server-resolved workspace timezone to the use case", async () => {
    const deps = makeDeps();
    const app = createApp(deps);

    await app.request(
      "/api/v1/insights/recurring-flows?currency=PEN&lookbackMonths=6",
    );

    expect(deps.recurringFlows.execute).toHaveBeenCalledWith({
      workspaceId: WS,
      currency: "PEN",
      lookbackMonths: 6,
      timezone: "UTC",
    });
  });

  it("rejects requests without an authenticated caller", async () => {
    const deps = makeDeps({ authenticated: false });
    const app = createApp(deps);

    const res = await app.request(
      "/api/v1/insights/recurring-flows?currency=EUR",
    );

    expect(res.status).toBe(401);
    expect(deps.recurringFlows.execute).not.toHaveBeenCalled();
  });

  it.each([
    ["missing currency", ""],
    ["invalid currency length", "currency=EU"],
    ["zero lookbackMonths", "currency=EUR&lookbackMonths=0"],
    ["non-integer lookbackMonths", "currency=EUR&lookbackMonths=1.5"],
    ["lookbackMonths above the cap", "currency=EUR&lookbackMonths=61"],
  ])("responds 400 INVALID_QUERY when %s", async (_label, query) => {
    const deps = makeDeps();
    const app = createApp(deps);

    const res = await app.request(`/api/v1/insights/recurring-flows?${query}`);

    expect(res.status).toBe(400);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("INVALID_QUERY");
    expect(deps.recurringFlows.execute).not.toHaveBeenCalled();
  });

  it("maps domain errors to the {code, message} envelope", async () => {
    const deps = makeDeps();
    deps.recurringFlows.execute.mockResolvedValue(
      err(new DomainError("TIMEZONE_INVALID", "bad tz")),
    );
    const app = createApp(deps);

    const res = await app.request(
      "/api/v1/insights/recurring-flows?currency=EUR",
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      code: "TIMEZONE_INVALID",
      message: "bad tz",
    });
  });
});

describe("GET /api/v1/insights/forecast-snapshot", () => {
  it("returns 200 with the stored snapshot", async () => {
    const deps = makeDeps();
    const app = createApp(deps);

    const res = await app.request(
      "/api/v1/insights/forecast-snapshot?currency=EUR&date=2026-09-15&hash=hash-a",
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      workspaceId: "ws-1",
      currency: "EUR",
      snapshotDate: "2026-09-15",
      lastTxHash: "hash-a",
      payload: { p50: ["100.00"] },
      createdAt: "2026-09-15T12:00:00.000Z",
    });
  });

  it("looks the snapshot up by workspace + currency + date + hash", async () => {
    const deps = makeDeps();
    const app = createApp(deps);

    await app.request(
      "/api/v1/insights/forecast-snapshot?currency=EUR&date=2026-09-15&hash=hash-a",
    );

    expect(deps.forecastSnapshots.find).toHaveBeenCalledWith({
      workspaceId: WS,
      currency: "EUR",
      snapshotDate: "2026-09-15",
      lastTxHash: "hash-a",
    });
  });

  it("responds 404 SNAPSHOT_NOT_FOUND when nothing is stored for the key", async () => {
    const deps = makeDeps();
    deps.forecastSnapshots.find.mockResolvedValue(null);
    const app = createApp(deps);

    const res = await app.request(
      "/api/v1/insights/forecast-snapshot?currency=EUR&date=2026-09-15&hash=hash-x",
    );

    expect(res.status).toBe(404);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("SNAPSHOT_NOT_FOUND");
  });

  it.each([
    ["missing date", "currency=EUR&hash=hash-a"],
    ["missing hash", "currency=EUR&date=2026-09-15"],
    ["malformed date", "currency=EUR&date=15-09-2026&hash=hash-a"],
  ])("responds 400 INVALID_QUERY when %s", async (_label, query) => {
    const deps = makeDeps();
    const app = createApp(deps);

    const res = await app.request(
      `/api/v1/insights/forecast-snapshot?${query}`,
    );

    expect(res.status).toBe(400);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("INVALID_QUERY");
    expect(deps.forecastSnapshots.find).not.toHaveBeenCalled();
  });
});

describe("GET /api/v1/insights/forecast", () => {
  it("returns 200 with the computed forecast and its cached flag", async () => {
    const deps = makeDeps();
    const app = createApp(deps);

    const res = await app.request(
      "/api/v1/insights/forecast?currency=EUR&horizonDays=30",
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      cached: false,
      forecast: FORECAST_VIEW,
    });
  });

  it("passes the zero-crossing evidence through verbatim (T17/S24 additive contract)", async () => {
    const deps = makeDeps();
    deps.forecast.execute.mockResolvedValue(
      ok({
        cached: false,
        forecast: {
          ...FORECAST_VIEW,
          zeroCrossing: {
            band: "p50",
            currency: "EUR",
            date: "2026-10-15",
            daysAhead: 30,
          },
        },
      }),
    );
    const app = createApp(deps);

    const res = await app.request(
      "/api/v1/insights/forecast?currency=EUR&horizonDays=90",
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as ForecastResponse;
    expect(body.forecast.zeroCrossing).toEqual({
      band: "p50",
      currency: "EUR",
      date: "2026-10-15",
      daysAhead: 30,
    });
  });

  it("forwards a 90-day horizon to the use case (L61 <=90 day rule)", async () => {
    const deps = makeDeps();
    const app = createApp(deps);

    const res = await app.request(
      "/api/v1/insights/forecast?currency=EUR&horizonDays=90",
    );

    expect(res.status).toBe(200);
    expect(deps.forecast.execute).toHaveBeenCalledWith({
      workspaceId: WS,
      currency: "EUR",
      horizonDays: 90,
      timezone: "UTC",
    });
  });

  it("passes currency, horizonDays and the server-resolved timezone to the use case", async () => {
    const deps = makeDeps();
    const app = createApp(deps);

    await app.request(
      "/api/v1/insights/forecast?currency=PEN&horizonDays=60",
    );

    expect(deps.forecast.execute).toHaveBeenCalledWith({
      workspaceId: WS,
      currency: "PEN",
      horizonDays: 60,
      timezone: "UTC",
    });
  });

  it("omits horizonDays from the command when the client omits it", async () => {
    const deps = makeDeps();
    const app = createApp(deps);

    const res = await app.request("/api/v1/insights/forecast?currency=EUR");

    expect(res.status).toBe(200);
    expect(deps.forecast.execute).toHaveBeenCalledWith({
      workspaceId: WS,
      currency: "EUR",
      timezone: "UTC",
    });
  });

  it("rejects requests without an authenticated caller", async () => {
    const deps = makeDeps({ authenticated: false });
    const app = createApp(deps);

    const res = await app.request(
      "/api/v1/insights/forecast?currency=EUR&horizonDays=30",
    );

    expect(res.status).toBe(401);
    expect(deps.forecast.execute).not.toHaveBeenCalled();
  });

  it.each([
    ["missing currency", "horizonDays=30"],
    ["invalid currency length", "currency=EU&horizonDays=30"],
    ["non-integer horizonDays", "currency=EUR&horizonDays=1.5"],
    ["non-numeric horizonDays", "currency=EUR&horizonDays=abc"],
    ["zero horizonDays", "currency=EUR&horizonDays=0"],
    ["horizonDays above the cap", "currency=EUR&horizonDays=121"],
  ])("responds 400 INVALID_QUERY when %s", async (_label, query) => {
    const deps = makeDeps();
    const app = createApp(deps);

    const res = await app.request(`/api/v1/insights/forecast?${query}`);

    expect(res.status).toBe(400);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("INVALID_QUERY");
    expect(deps.forecast.execute).not.toHaveBeenCalled();
  });

  it("maps a domain HORIZON_INVALID to the {code, message} envelope", async () => {
    const deps = makeDeps();
    deps.forecast.execute.mockResolvedValue(
      err(new DomainError("HORIZON_INVALID", "horizon must be 30 or 60")),
    );
    const app = createApp(deps);

    const res = await app.request(
      "/api/v1/insights/forecast?currency=EUR&horizonDays=45",
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      code: "HORIZON_INVALID",
      message: "horizon must be 30 or 60",
    });
  });
});

describe("GET /api/v1/insights/anomalies", () => {
  it("returns 200 with the anomalies payload", async () => {
    const deps = makeDeps();
    const app = createApp(deps);

    const res = await app.request(
      "/api/v1/insights/anomalies?currency=EUR",
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(ANOMALIES_VIEW);
  });

  it("passes the currency, lookbackMonths and the server-resolved timezone to the use case", async () => {
    const deps = makeDeps();
    const app = createApp(deps);

    await app.request(
      "/api/v1/insights/anomalies?currency=PEN&lookbackMonths=6",
    );

    expect(deps.anomalies.execute).toHaveBeenCalledWith({
      workspaceId: WS,
      currency: "PEN",
      lookbackMonths: 6,
      timezone: "UTC",
    });
  });

  it("omits lookbackMonths from the command when the client omits it", async () => {
    const deps = makeDeps();
    const app = createApp(deps);

    const res = await app.request("/api/v1/insights/anomalies?currency=EUR");

    expect(res.status).toBe(200);
    expect(deps.anomalies.execute).toHaveBeenCalledWith({
      workspaceId: WS,
      currency: "EUR",
      timezone: "UTC",
    });
  });

  it("rejects requests without an authenticated caller", async () => {
    const deps = makeDeps({ authenticated: false });
    const app = createApp(deps);

    const res = await app.request(
      "/api/v1/insights/anomalies?currency=EUR",
    );

    expect(res.status).toBe(401);
    expect(deps.anomalies.execute).not.toHaveBeenCalled();
  });

  it.each([
    ["missing currency", "lookbackMonths=6"],
    ["invalid currency length", "currency=EU"],
    ["zero lookbackMonths", "currency=EUR&lookbackMonths=0"],
    ["non-integer lookbackMonths", "currency=EUR&lookbackMonths=1.5"],
    ["lookbackMonths above the cap", "currency=EUR&lookbackMonths=61"],
  ])("responds 400 INVALID_QUERY when %s", async (_label, query) => {
    const deps = makeDeps();
    const app = createApp(deps);

    const res = await app.request(`/api/v1/insights/anomalies?${query}`);

    expect(res.status).toBe(400);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("INVALID_QUERY");
    expect(deps.anomalies.execute).not.toHaveBeenCalled();
  });

  it("maps domain errors to the {code, message} envelope", async () => {
    const deps = makeDeps();
    deps.anomalies.execute.mockResolvedValue(
      err(new DomainError("TIMEZONE_INVALID", "bad tz")),
    );
    const app = createApp(deps);

    const res = await app.request(
      "/api/v1/insights/anomalies?currency=EUR",
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      code: "TIMEZONE_INVALID",
      message: "bad tz",
    });
  });
});

describe("GET /api/v1/insights/elasticity", () => {
  it("returns 200 with the elasticity payload", async () => {
    const deps = makeDeps();
    const app = createApp(deps);

    const res = await app.request(
      "/api/v1/insights/elasticity?currency=EUR",
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(ELASTICITY_VIEW);
  });

  it("passes the currency, lookbackMonths and the server-resolved timezone to the use case", async () => {
    const deps = makeDeps();
    const app = createApp(deps);

    await app.request(
      "/api/v1/insights/elasticity?currency=PEN&lookbackMonths=6",
    );

    expect(deps.elasticity.execute).toHaveBeenCalledWith({
      workspaceId: WS,
      currency: "PEN",
      lookbackMonths: 6,
      timezone: "UTC",
    });
  });

  it("omits lookbackMonths from the command when the client omits it", async () => {
    const deps = makeDeps();
    const app = createApp(deps);

    const res = await app.request(
      "/api/v1/insights/elasticity?currency=EUR",
    );

    expect(res.status).toBe(200);
    expect(deps.elasticity.execute).toHaveBeenCalledWith({
      workspaceId: WS,
      currency: "EUR",
      timezone: "UTC",
    });
  });

  it("rejects requests without an authenticated caller", async () => {
    const deps = makeDeps({ authenticated: false });
    const app = createApp(deps);

    const res = await app.request(
      "/api/v1/insights/elasticity?currency=EUR",
    );

    expect(res.status).toBe(401);
    expect(deps.elasticity.execute).not.toHaveBeenCalled();
  });

  it.each([
    ["missing currency", "lookbackMonths=6"],
    ["invalid currency length", "currency=EU"],
    ["zero lookbackMonths", "currency=EUR&lookbackMonths=0"],
    ["non-integer lookbackMonths", "currency=EUR&lookbackMonths=1.5"],
    ["lookbackMonths above the cap", "currency=EUR&lookbackMonths=61"],
  ])("responds 400 INVALID_QUERY when %s", async (_label, query) => {
    const deps = makeDeps();
    const app = createApp(deps);

    const res = await app.request(`/api/v1/insights/elasticity?${query}`);

    expect(res.status).toBe(400);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("INVALID_QUERY");
    expect(deps.elasticity.execute).not.toHaveBeenCalled();
  });

  it("maps domain errors to the {code, message} envelope", async () => {
    const deps = makeDeps();
    deps.elasticity.execute.mockResolvedValue(
      err(new DomainError("TIMEZONE_INVALID", "bad tz")),
    );
    const app = createApp(deps);

    const res = await app.request(
      "/api/v1/insights/elasticity?currency=EUR",
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      code: "TIMEZONE_INVALID",
      message: "bad tz",
    });
  });
});

describe("GET /api/v1/insights/forecast/explanation", () => {
  it("returns 200 with {cached, forecast, explanation}", async () => {
    const deps = makeDeps();
    const app = createApp(deps);

    const res = await app.request(
      "/api/v1/insights/forecast/explanation?currency=EUR&horizonDays=30&locale=es",
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(EXPLANATION_RESPONSE);
  });

  it("passes currency, horizonDays, locale and the server-resolved timezone to the use case", async () => {
    const deps = makeDeps();
    const app = createApp(deps);

    await app.request(
      "/api/v1/insights/forecast/explanation?currency=PEN&horizonDays=60&locale=en",
    );

    expect(deps.forecastExplanation.execute).toHaveBeenCalledWith({
      workspaceId: WS,
      currency: "PEN",
      horizonDays: 60,
      locale: "en",
      timezone: "UTC",
    });
  });

  it("omits horizonDays and locale when the client omits them", async () => {
    const deps = makeDeps();
    const app = createApp(deps);

    const res = await app.request(
      "/api/v1/insights/forecast/explanation?currency=EUR",
    );

    expect(res.status).toBe(200);
    expect(deps.forecastExplanation.execute).toHaveBeenCalledWith({
      workspaceId: WS,
      currency: "EUR",
      timezone: "UTC",
    });
  });

  it("rejects requests without an authenticated caller", async () => {
    const deps = makeDeps({ authenticated: false });
    const app = createApp(deps);

    const res = await app.request(
      "/api/v1/insights/forecast/explanation?currency=EUR",
    );

    expect(res.status).toBe(401);
    expect(deps.forecastExplanation.execute).not.toHaveBeenCalled();
  });

  it.each([
    ["missing currency", "horizonDays=30"],
    ["invalid currency length", "currency=EU"],
    ["non-integer horizonDays", "currency=EUR&horizonDays=1.5"],
    ["zero horizonDays", "currency=EUR&horizonDays=0"],
    ["horizonDays above the cap", "currency=EUR&horizonDays=121"],
    ["empty locale", "currency=EUR&locale="],
    ["over-long locale", "currency=EUR&locale=abcdefghi"],
  ])("responds 400 INVALID_QUERY when %s", async (_label, query) => {
    const deps = makeDeps();
    const app = createApp(deps);

    const res = await app.request(
      `/api/v1/insights/forecast/explanation?${query}`,
    );

    expect(res.status).toBe(400);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("INVALID_QUERY");
    expect(deps.forecastExplanation.execute).not.toHaveBeenCalled();
  });

  it("maps a domain LOCALE_INVALID to the {code, message} envelope", async () => {
    const deps = makeDeps();
    deps.forecastExplanation.execute.mockResolvedValue(
      err(new DomainError("LOCALE_INVALID", "locale must be es or en")),
    );
    const app = createApp(deps);

    const res = await app.request(
      "/api/v1/insights/forecast/explanation?currency=EUR&locale=fr",
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      code: "LOCALE_INVALID",
      message: "locale must be es or en",
    });
  });
});

describe("insights routes when deps are absent", () => {
  it("does not mount the endpoints (fail-closed 404)", async () => {
    const deps = makeDeps();
    const {
      recurringFlows: _rf,
      forecastSnapshots: _fs,
      forecast: _f,
      anomalies: _a,
      forecastExplanation: _fe,
      elasticity: _e,
      ...rest
    } = deps;
    const app = createApp(rest);

    const flows = await app.request(
      "/api/v1/insights/recurring-flows?currency=EUR",
    );
    const snap = await app.request(
      "/api/v1/insights/forecast-snapshot?currency=EUR&date=2026-09-15&hash=hash-a",
    );
    const forecast = await app.request(
      "/api/v1/insights/forecast?currency=EUR&horizonDays=30",
    );
    const anomalies = await app.request(
      "/api/v1/insights/anomalies?currency=EUR",
    );
    const explanation = await app.request(
      "/api/v1/insights/forecast/explanation?currency=EUR",
    );
    const elasticity = await app.request(
      "/api/v1/insights/elasticity?currency=EUR",
    );

    expect(flows.status).toBe(404);
    expect(snap.status).toBe(404);
    expect(forecast.status).toBe(404);
    expect(anomalies.status).toBe(404);
    expect(explanation.status).toBe(404);
    expect(elasticity.status).toBe(404);
  });
});
