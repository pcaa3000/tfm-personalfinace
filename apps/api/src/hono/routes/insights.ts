import type { Hono } from "hono";
import { z } from "zod";

import type {
  ForecastSnapshotRepositoryPort,
  GetAnomaliesUseCase,
  GetForecastExplanationUseCase,
  GetForecastUseCase,
  GetRecurringFlowsUseCase,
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
// endpoints (recurring-flows, anomalies).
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

function toHttpError(error: DomainError): HttpError {
  return new HttpError(400, {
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
