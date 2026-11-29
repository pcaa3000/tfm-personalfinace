import { describe, expect, it } from "vitest";

import type {
  CallerIdentity,
  WorkspaceContext,
} from "../../modules/identity-workspace/index.js";
import type { ScenarioEvaluationView } from "../../modules/insights/index.js";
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
  defaultCurrency: "EUR",
};

const SCENARIO_VIEW: ScenarioEvaluationView = {
  currency: "EUR",
  startMonth: "2026-10",
  horizonMonths: 3,
  baseline: {
    startBalance: "2000.00",
    monthlyIncome: "3000.00",
    monthlyExpense: "1014.75",
    monthlyDebtMinimum: "50.00",
    floorTarget: "900.00",
    window: { from: "2025-09-15", to: "2026-09-15" },
    lookbackMonths: 12,
  },
  plans: [
    {
      label: "laptop",
      amount: "1200.00",
      installments: 12,
      installmentAmount: "100.00",
      residual: "0.04",
      startMonth: "2026-11",
      payments: [
        { month: "2026-11", amount: "100.00", inHorizon: true },
        { month: "2026-12", amount: "100.00", inHorizon: true },
      ],
    },
  ],
  cuts: [
    {
      category: "restaurants",
      label: "Restaurantes",
      elasticity: "flexible",
      requestedPercent: 50,
      appliedPercent: 37.5,
      requestedCut: "200.00",
      appliedCut: "150.00",
      cutCeiling: "150.00",
      clamped: true,
      durationMonths: 2,
      activeMonths: ["2026-10", "2026-11"],
    },
  ],
  months: [
    {
      month: "2026-10",
      baselineBalance: "3935.25",
      balance: "3935.25",
      delta: "0.00",
      floorBreached: false,
      belowZero: false,
      attributions: [],
    },
  ],
  viable: true,
  firstBreachedMonth: null,
};

function deps(overrides: Record<string, unknown> = {}) {
  return {
    callerResolver: {
      resolve: async () => CALLER,
    },
    workspaceContext: {
      resolve: async () => WORKSPACE,
    },
    evaluateScenario: { execute: async () => ok(SCENARIO_VIEW) },
    ...overrides,
  } as unknown as HonoDeps;
}

const AUTH = { "x-dev-user": "spec-user" };

function post(
  app: ReturnType<typeof createApp>,
  body: unknown,
) {
  return app.request("/api/v1/insights/scenarios", {
    method: "POST",
    headers: { "content-type": "application/json", ...AUTH },
    body: JSON.stringify(body),
  });
}

describe("POST /api/v1/insights/scenarios (analytics-insights T8, S8)", () => {
  it("returns 200 with the scenario evaluation payload", async () => {
    const app = createApp(deps());

    const res = await post(app, { currency: "EUR" });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(SCENARIO_VIEW);
  });

  it("forwards currency, horizon and both change lists to the use case", async () => {
    let received: unknown;
    const evaluateScenario = {
      execute: async (command: unknown) => {
        received = command;
        return ok(SCENARIO_VIEW);
      },
    };
    const app = createApp(deps({ evaluateScenario }));

    const res = await post(app, {
      currency: "PEN",
      horizonMonths: 6,
      installments: [
        {
          label: "laptop",
          amount: "1200.00",
          installments: 12,
          startMonth: "2026-11",
        },
      ],
      cuts: [
        { category: "restaurants", percent: 25, durationMonths: 4 },
      ],
    });

    expect(res.status).toBe(200);
    expect(received).toEqual({
      workspaceId: WS,
      currency: "PEN",
      timezone: "UTC",
      horizonMonths: 6,
      installments: [
        {
          label: "laptop",
          amount: "1200.00",
          installments: 12,
          startMonth: "2026-11",
        },
      ],
      cuts: [
        { category: "restaurants", percent: 25, durationMonths: 4 },
      ],
    });
  });

  it("omits absent optional sections from the command", async () => {
    let received: unknown;
    const evaluateScenario = {
      execute: async (command: unknown) => {
        received = command;
        return ok(SCENARIO_VIEW);
      },
    };
    const app = createApp(deps({ evaluateScenario }));

    const res = await post(app, { currency: "EUR" });

    expect(res.status).toBe(200);
    expect(received).toEqual({
      workspaceId: WS,
      currency: "EUR",
      timezone: "UTC",
    });
  });

  it.each([
    ["missing currency", {}],
    ["invalid currency length", { currency: "EU" }],
    ["horizon above the cap", { currency: "EUR", horizonMonths: 13 }],
    ["non-integer horizon", { currency: "EUR", horizonMonths: 1.5 }],
    [
      "malformed startMonth",
      {
        currency: "EUR",
        installments: [
          {
            label: "x",
            amount: "100.00",
            installments: 6,
            startMonth: "2026-13",
          },
        ],
      },
    ],
    [
      "zero installments",
      {
        currency: "EUR",
        installments: [
          {
            label: "x",
            amount: "100.00",
            installments: 0,
            startMonth: "2026-11",
          },
        ],
      },
    ],
    [
      "percent above 100",
      {
        currency: "EUR",
        cuts: [{ category: "restaurants", percent: 150, durationMonths: 2 }],
      },
    ],
    [
      "zero percent cut",
      {
        currency: "EUR",
        cuts: [{ category: "restaurants", percent: 0, durationMonths: 2 }],
      },
    ],
    [
      "zero cut duration",
      {
        currency: "EUR",
        cuts: [{ category: "restaurants", percent: 25, durationMonths: 0 }],
      },
    ],
  ])(
    "responds 400 INVALID_BODY when %s",
    async (_label, body) => {
      const app = createApp(deps());

      const res = await post(app, body);

      expect(res.status).toBe(400);
      const parsed = (await res.json()) as { code: string };
      expect(parsed.code).toBe("INVALID_BODY");
    },
  );

  it("maps domain errors to the {code, message} envelope", async () => {
    const evaluateScenario = {
      execute: async () =>
        err(new DomainError("SCENARIO_CATEGORY_UNKNOWN", "unknown: crypto")),
    };
    const app = createApp(deps({ evaluateScenario }));

    const res = await post(app, {
      currency: "EUR",
      cuts: [{ category: "crypto", percent: 25, durationMonths: 2 }],
    });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      code: "SCENARIO_CATEGORY_UNKNOWN",
      message: "unknown: crypto",
    });
  });

  it("rejects requests without an authenticated caller", async () => {
    const callerResolver = { resolve: async () => null };
    const app = createApp(deps({ callerResolver }));

    const res = await post(app, { currency: "EUR" });

    expect(res.status).toBe(401);
  });

  it("does not mount the endpoint when the dep is absent (fail-closed 404)", async () => {
    const app = createApp(deps({ evaluateScenario: undefined }));

    const res = await post(app, { currency: "EUR" });

    expect(res.status).toBe(404);
  });
});
