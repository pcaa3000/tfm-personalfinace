import type { Hono } from "hono";
import { z } from "zod";

import {
  DEBT_KINDS,
  SCENARIO_MAX_CUTS,
  SCENARIO_MAX_HORIZON_MONTHS,
  SCENARIO_MAX_INSTALLMENTS,
  SCENARIO_MAX_PLANS,
  type CreateDebtUseCase,
  type DeleteDebtUseCase,
  type EvaluateScenarioUseCase,
  type ForecastSnapshotRepositoryPort,
  type GetAnomaliesUseCase,
  type GetElasticityUseCase,
  type GetForecastExplanationUseCase,
  type GetForecastUseCase,
  type GetOptimizationUseCase,
  type GetRecurringFlowsUseCase,
  type ListDebtsUseCase,
  type UpdateDebtUseCase,
} from "../../modules/insights/index.js";
import { DomainError } from "../../modules/shared-kernel/index.js";
import {
  authContext,
  authMiddleware,
  type AuthDeps,
  type HonoEnv,
} from "../middleware/auth.js";
import { HttpError } from "../middleware/errors.js";
import { sanitizeZodIssues } from "../middleware/zod-details.js";

// Zod schemas at the top, same convention as the other route files.
// `lookbackMonths` is optional: the use case applies its 12-month
// default when the client omits it. Shared by the lookback-window
// endpoints (recurring-flows, anomalies, elasticity).
const lookbackQuerySchema = z.object({
  currency: z.string().length(3),
  lookbackMonths: z.coerce.number().int().min(1).max(60).optional(),
});

const snapshotQuerySchema = z.object({
  currency: z.string().length(3),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  hash: z.string().min(1),
});

// `horizonDays` is optional: the use case applies its 30-day default
// and owns the {30,60} membership rule (HORIZON_INVALID). The route
// only guarantees a sane integer reaches it.
const forecastQuerySchema = z.object({
  currency: z.string().length(3),
  horizonDays: z.coerce.number().int().min(1).max(120).optional(),
});

// T5 (S5): same forecast filters plus `locale` — the route only
// guarantees a sane string reaches the use case, which owns the
// es|en membership rule (LOCALE_INVALID).
const forecastExplanationQuerySchema = z.object({
  currency: z.string().length(3),
  horizonDays: z.coerce.number().int().min(1).max(120).optional(),
  locale: z.string().min(2).max(8).optional(),
});

// T6 (S6): debt registry + optimize query. Money fields are decimal
// strings at the boundary (INV-DIN-02/03); the annual rate is a
// percent number with the shared 0.01-unit scale (validated by the
// use case via percentToUnits). `linkedAccountId` is nullable —
// null relinks/clears on PATCH.
const createDebtSchema = z.object({
  kind: z.enum(DEBT_KINDS),
  name: z.string().min(1).max(64),
  balance: z.string().min(1).max(48),
  annualRatePercent: z.number().min(0).max(100),
  minInstallment: z.string().min(1).max(48),
  currency: z.string().length(3),
  linkedAccountId: z.string().min(1).nullable().optional(),
});

const updateDebtSchema = z
  .object({
    kind: z.enum(DEBT_KINDS).optional(),
    name: z.string().min(1).max(64).optional(),
    balance: z.string().min(1).max(48).optional(),
    annualRatePercent: z.number().min(0).max(100).optional(),
    minInstallment: z.string().min(1).max(48).optional(),
    linkedAccountId: z.string().min(1).nullable().optional(),
  })
  .refine(
    (data) =>
      data.kind !== undefined ||
      data.name !== undefined ||
      data.balance !== undefined ||
      data.annualRatePercent !== undefined ||
      data.minInstallment !== undefined ||
      data.linkedAccountId !== undefined,
  );

const optimizeQuerySchema = z.object({
  currency: z.string().length(3),
});

// T8 (S8): counterfactual scenario body — an array of installment
// plans ("buy in 6 vs 12") plus per-category cuts ("restaurants
// -25% for 4 months"). The route guarantees transport bounds; the
// use case owns the semantic rules (positive amounts, known
// elasticity categories, percent units). Cuts reference the T7
// elasticity `key`.
const scenarioBodySchema = z.object({
  currency: z.string().length(3),
  horizonMonths: z
    .number()
    .int()
    .min(1)
    .max(SCENARIO_MAX_HORIZON_MONTHS)
    .optional(),
  installments: z
    .array(
      z.object({
        label: z.string().min(1).max(64),
        amount: z.string().min(1).max(48),
        installments: z
          .number()
          .int()
          .min(1)
          .max(SCENARIO_MAX_INSTALLMENTS),
        startMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
      }),
    )
    .max(SCENARIO_MAX_PLANS)
    .optional(),
  cuts: z
    .array(
      z.object({
        category: z.string().min(1).max(128),
        percent: z.number().gt(0).max(100),
        durationMonths: z
          .number()
          .int()
          .min(1)
          .max(SCENARIO_MAX_HORIZON_MONTHS),
      }),
    )
    .max(SCENARIO_MAX_CUTS)
    .optional(),
});

function toHttpError(error: DomainError): HttpError {
  // Same envelope policy as the other route files (T6): *_NOT_FOUND
  // codes map to 404 — no existing insights error uses the suffix, so
  // the read endpoints keep their previous 400 mapping.
  const notFound = error.code.endsWith("_NOT_FOUND");
  return new HttpError(notFound ? 404 : 400, {
    code: error.code,
    message: error.message,
  });
}

export interface InsightsRouteDeps extends AuthDeps {
  readonly recurringFlows?: Pick<GetRecurringFlowsUseCase, "execute">;
  readonly forecastSnapshots?: Pick<
    ForecastSnapshotRepositoryPort,
    "find"
  >;
  readonly forecast?: Pick<GetForecastUseCase, "execute">;
  readonly anomalies?: Pick<GetAnomaliesUseCase, "execute">;
  readonly forecastExplanation?: Pick<
    GetForecastExplanationUseCase,
    "execute"
  >;
  // analytics-insights T6 (S6): the declared-debt registry lives under
  // /api/v1/insights/debts — debts exist to feed the LP optimizer, so
  // they extend THIS feature surface (the same call goals made for
  // /api/v1/savings/goals) instead of a parallel /api/v1/debts one.
  readonly listDebts?: Pick<ListDebtsUseCase, "execute">;
  readonly createDebt?: Pick<CreateDebtUseCase, "execute">;
  readonly updateDebt?: Pick<UpdateDebtUseCase, "execute">;
  readonly deleteDebt?: Pick<DeleteDebtUseCase, "execute">;
  readonly getOptimization?: Pick<GetOptimizationUseCase, "execute">;
  // analytics-insights T7 (S7): the elasticity surface — rigid vs
  // flexible categories from the last complete months of history.
  readonly elasticity?: Pick<GetElasticityUseCase, "execute">;
  // analytics-insights T8 (S8): the counterfactual scenario engine —
  // deterministic month-by-month viability + feature attribution.
  readonly evaluateScenario?: Pick<EvaluateScenarioUseCase, "execute">;
}

/**
 * Registers the `/api/v1/insights/*` surface (analytics-insights T1):
 * GET /recurring-flows (S1) and GET /forecast-snapshot (S3 cache read).
 * Deps stay optional — a shell wired without them never mounts the
 * endpoints (fail-closed, 404), same convention as the reports routes.
 */
export function registerInsightsRoutes(
  app: Hono<HonoEnv>,
  deps: InsightsRouteDeps,
): void {
  const auth = authMiddleware(deps);

  const recurringFlows = deps.recurringFlows;
  if (recurringFlows) {
    app.get("/api/v1/insights/recurring-flows", auth, async (c) => {
      const parsed = lookbackQuerySchema.safeParse(c.req.query());
      if (!parsed.success) {
        throw new HttpError(400, {
          code: "INVALID_QUERY",
          message: "Invalid insights filters",
          details: sanitizeZodIssues(parsed.error.issues),
        });
      }
      const { workspace } = authContext(c);
      const result = await recurringFlows.execute({
        workspaceId: workspace.workspaceId,
        currency: parsed.data.currency,
        timezone: workspace.timezone,
        ...(parsed.data.lookbackMonths === undefined
          ? {}
          : { lookbackMonths: parsed.data.lookbackMonths }),
      });
      if (!result.ok) {
        throw toHttpError(result.error);
      }
      return c.json(result.value);
    });
  }

  const forecastSnapshots = deps.forecastSnapshots;
  if (forecastSnapshots) {
    app.get("/api/v1/insights/forecast-snapshot", auth, async (c) => {
      const parsed = snapshotQuerySchema.safeParse(c.req.query());
      if (!parsed.success) {
        throw new HttpError(400, {
          code: "INVALID_QUERY",
          message: "Invalid snapshot filters",
          details: sanitizeZodIssues(parsed.error.issues),
        });
      }
      const { workspace } = authContext(c);
      const found = await forecastSnapshots.find({
        workspaceId: workspace.workspaceId,
        currency: parsed.data.currency,
        snapshotDate: parsed.data.date,
        lastTxHash: parsed.data.hash,
      });
      if (!found) {
        throw new HttpError(404, {
          code: "SNAPSHOT_NOT_FOUND",
          message: "No forecast snapshot stored for that key",
        });
      }
      return c.json({
        workspaceId: found.workspaceId.value,
        currency: found.currency,
        snapshotDate: found.snapshotDate,
        lastTxHash: found.lastTxHash,
        payload: found.payload,
        createdAt: found.createdAt.toISOString(),
      });
    });
  }

  const forecast = deps.forecast;
  if (forecast) {
    // T2 (S2+S3): the use case resolves the ledger-head hash, honours
    // the snapshot cache (cached:true on a hit) and recomputes on a
    // miss — no worker dependency.
    app.get("/api/v1/insights/forecast", auth, async (c) => {
      const parsed = forecastQuerySchema.safeParse(c.req.query());
      if (!parsed.success) {
        throw new HttpError(400, {
          code: "INVALID_QUERY",
          message: "Invalid forecast filters",
          details: sanitizeZodIssues(parsed.error.issues),
        });
      }
      const { workspace } = authContext(c);
      const result = await forecast.execute({
        workspaceId: workspace.workspaceId,
        currency: parsed.data.currency,
        timezone: workspace.timezone,
        ...(parsed.data.horizonDays === undefined
          ? {}
          : { horizonDays: parsed.data.horizonDays }),
      });
      if (!result.ok) {
        throw toHttpError(result.error);
      }
      return c.json(result.value);
    });
  }

  const forecastExplanation = deps.forecastExplanation;
  if (forecastExplanation) {
    // T5 (S5): forecast + LLM narrative — the LLM only translates
    // verified figures; the template fallback keeps the endpoint
    // up without a provider.
    app.get("/api/v1/insights/forecast/explanation", auth, async (c) => {
      const parsed = forecastExplanationQuerySchema.safeParse(
        c.req.query(),
      );
      if (!parsed.success) {
        throw new HttpError(400, {
          code: "INVALID_QUERY",
          message: "Invalid forecast explanation filters",
          details: sanitizeZodIssues(parsed.error.issues),
        });
      }
      const { workspace } = authContext(c);
      const result = await forecastExplanation.execute({
        workspaceId: workspace.workspaceId,
        currency: parsed.data.currency,
        timezone: workspace.timezone,
        ...(parsed.data.horizonDays === undefined
          ? {}
          : { horizonDays: parsed.data.horizonDays }),
        ...(parsed.data.locale === undefined
          ? {}
          : { locale: parsed.data.locale }),
      });
      if (!result.ok) {
        throw toHttpError(result.error);
      }
      return c.json(result.value);
    });
  }

  if (deps.listDebts) {
    const listDebts = deps.listDebts;
    app.get("/api/v1/insights/debts", auth, async (c) => {
      const { workspace } = authContext(c);
      return c.json(
        await listDebts.execute({ workspaceId: workspace.workspaceId }),
      );
    });
  }

  if (deps.createDebt) {
    const createDebt = deps.createDebt;
    app.post("/api/v1/insights/debts", auth, async (c) => {
      const parsed = createDebtSchema.safeParse(
        await c.req.json().catch(() => undefined),
      );
      if (!parsed.success) {
        throw new HttpError(400, {
          code: "INVALID_BODY",
          message: "Invalid debt payload",
          details: sanitizeZodIssues(parsed.error.issues),
        });
      }
      const { workspace } = authContext(c);
      const result = await createDebt.execute({
        workspaceId: workspace.workspaceId,
        kind: parsed.data.kind,
        name: parsed.data.name,
        balance: parsed.data.balance,
        annualRatePercent: parsed.data.annualRatePercent,
        minInstallment: parsed.data.minInstallment,
        currency: parsed.data.currency,
        ...(parsed.data.linkedAccountId !== undefined
          ? { linkedAccountId: parsed.data.linkedAccountId }
          : {}),
      });
      if (!result.ok) {
        throw toHttpError(result.error);
      }
      return c.json(result.value, 201);
    });
  }

  if (deps.updateDebt) {
    const updateDebt = deps.updateDebt;
    app.patch("/api/v1/insights/debts/:id", auth, async (c) => {
      const parsed = updateDebtSchema.safeParse(
        await c.req.json().catch(() => undefined),
      );
      if (!parsed.success) {
        throw new HttpError(400, {
          code: "INVALID_BODY",
          message: "Invalid debt revision payload",
          details: sanitizeZodIssues(parsed.error.issues),
        });
      }
      const { workspace } = authContext(c);
      const result = await updateDebt.execute({
        workspaceId: workspace.workspaceId,
        debtId: c.req.param("id"),
        ...(parsed.data.kind !== undefined ? { kind: parsed.data.kind } : {}),
        ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
        ...(parsed.data.balance !== undefined
          ? { balance: parsed.data.balance }
          : {}),
        ...(parsed.data.annualRatePercent !== undefined
          ? { annualRatePercent: parsed.data.annualRatePercent }
          : {}),
        ...(parsed.data.minInstallment !== undefined
          ? { minInstallment: parsed.data.minInstallment }
          : {}),
        ...(parsed.data.linkedAccountId !== undefined
          ? { linkedAccountId: parsed.data.linkedAccountId }
          : {}),
      });
      if (!result.ok) {
        throw toHttpError(result.error);
      }
      return c.json(result.value);
    });
  }

  if (deps.deleteDebt) {
    const deleteDebt = deps.deleteDebt;
    app.delete("/api/v1/insights/debts/:id", auth, async (c) => {
      const { workspace } = authContext(c);
      const result = await deleteDebt.execute({
        workspaceId: workspace.workspaceId,
        debtId: c.req.param("id"),
      });
      if (!result.ok) {
        throw toHttpError(result.error);
      }
      return c.body(null, 204);
    });
  }

  const getOptimization = deps.getOptimization;
  if (getOptimization) {
    // T6 (S6): the LP allocation plan + full input traceability — a
    // read over verified figures, never a mutation.
    app.get("/api/v1/insights/optimize", auth, async (c) => {
      const parsed = optimizeQuerySchema.safeParse(c.req.query());
      if (!parsed.success) {
        throw new HttpError(400, {
          code: "INVALID_QUERY",
          message: "Invalid optimization filters",
          details: sanitizeZodIssues(parsed.error.issues),
        });
      }
      const { workspace } = authContext(c);
      const result = await getOptimization.execute({
        workspaceId: workspace.workspaceId,
        currency: parsed.data.currency,
        timezone: workspace.timezone,
      });
      if (!result.ok) {
        throw toHttpError(result.error);
      }
      return c.json(result.value);
    });
  }

  const elasticity = deps.elasticity;
  if (elasticity) {
    // T7 (S7): statistical rigid-vs-flexible classification — a read
    // over confirmed ledger rows, never a mutation (docs/04).
    app.get("/api/v1/insights/elasticity", auth, async (c) => {
      const parsed = lookbackQuerySchema.safeParse(c.req.query());
      if (!parsed.success) {
        throw new HttpError(400, {
          code: "INVALID_QUERY",
          message: "Invalid insights filters",
          details: sanitizeZodIssues(parsed.error.issues),
        });
      }
      const { workspace } = authContext(c);
      const result = await elasticity.execute({
        workspaceId: workspace.workspaceId,
        currency: parsed.data.currency,
        timezone: workspace.timezone,
        ...(parsed.data.lookbackMonths === undefined
          ? {}
          : { lookbackMonths: parsed.data.lookbackMonths }),
      });
      if (!result.ok) {
        throw toHttpError(result.error);
      }
      return c.json(result.value);
    });
  }

  const evaluateScenario = deps.evaluateScenario;
  if (evaluateScenario) {
    // T8 (S8): "if this happens, does the balance break" — a
    // counterfactual read over verified figures, never a mutation.
    app.post("/api/v1/insights/scenarios", auth, async (c) => {
      const parsed = scenarioBodySchema.safeParse(
        await c.req.json().catch(() => undefined),
      );
      if (!parsed.success) {
        throw new HttpError(400, {
          code: "INVALID_BODY",
          message: "Invalid scenario payload",
          details: sanitizeZodIssues(parsed.error.issues),
        });
      }
      const { workspace } = authContext(c);
      const result = await evaluateScenario.execute({
        workspaceId: workspace.workspaceId,
        currency: parsed.data.currency,
        timezone: workspace.timezone,
        ...(parsed.data.horizonMonths === undefined
          ? {}
          : { horizonMonths: parsed.data.horizonMonths }),
        ...(parsed.data.installments === undefined
          ? {}
          : { installments: parsed.data.installments }),
        ...(parsed.data.cuts === undefined
          ? {}
          : { cuts: parsed.data.cuts }),
      });
      if (!result.ok) {
        throw toHttpError(result.error);
      }
      return c.json(result.value);
    });
  }

  const anomalies = deps.anomalies;
  if (anomalies) {
    // T4 (S4): deterministic anomaly surface — flagged, never removed.
    app.get("/api/v1/insights/anomalies", auth, async (c) => {
      const parsed = lookbackQuerySchema.safeParse(c.req.query());
      if (!parsed.success) {
        throw new HttpError(400, {
          code: "INVALID_QUERY",
          message: "Invalid insights filters",
          details: sanitizeZodIssues(parsed.error.issues),
        });
      }
      const { workspace } = authContext(c);
      const result = await anomalies.execute({
        workspaceId: workspace.workspaceId,
        currency: parsed.data.currency,
        timezone: workspace.timezone,
        ...(parsed.data.lookbackMonths === undefined
          ? {}
          : { lookbackMonths: parsed.data.lookbackMonths }),
      });
      if (!result.ok) {
        throw toHttpError(result.error);
      }
      return c.json(result.value);
    });
  }
}
