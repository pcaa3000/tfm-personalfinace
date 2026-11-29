import type { Hono } from "hono";
import { z } from "zod";

import type {
  ExportMonthlyReportUseCase,
  GetAvoidableExpensesUseCase,
  GetCashFlowReportUseCase,
  GetExpensesByCategoryUseCase,
  GetMonthlyBalanceChangeUseCase,
  GetMonthlySavingsUseCase,
  GetWeeklyCashFlowUseCase,
} from "../../modules/reports/index.js";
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
// `month` is required: every monthly report resolves a calendar month
// (closed or provisional); year/month arrive as query strings and are
// coerced to ints.
const reportPeriodQuerySchema = z.object({
  currency: z.string().length(3),
  year: z.coerce.number().int().min(1).max(9999),
  month: z.coerce.number().int().min(1).max(12),
});

/**
 * financial-diagnosis T17 (S24): the balance-change endpoint derives
 * the previous complete month server-side — the only accepted input is
 * the currency, never a client-supplied period.
 */
const balanceChangeQuerySchema = z.object({
  currency: z.string().length(3),
});

/** T10 (S9): the export endpoint adds a required `format` discriminator. */
const reportExportQuerySchema = reportPeriodQuerySchema.extend({
  format: z.enum(["csv", "xlsx"]),
});

/** Report validation failures (period, currency, timezone) are all 400s. */
function toHttpError(error: DomainError): HttpError {
  return new HttpError(400, {
    code: error.code,
    message: error.message,
  });
}

export interface ReportsRouteDeps extends AuthDeps {
  readonly cashFlowReport?: Pick<GetCashFlowReportUseCase, "execute">;
  readonly expensesByCategory?: Pick<
    GetExpensesByCategoryUseCase,
    "execute"
  >;
  readonly avoidableExpenses?: Pick<
    GetAvoidableExpensesUseCase,
    "execute"
  >;
  readonly monthlySavings?: Pick<GetMonthlySavingsUseCase, "execute">;
  readonly weeklyCashFlow?: Pick<GetWeeklyCashFlowUseCase, "execute">;
  readonly monthlyBalanceChange?: Pick<
    GetMonthlyBalanceChangeUseCase,
    "execute"
  >;
  readonly exportReport?: Pick<ExportMonthlyReportUseCase, "execute">;
}

function parsePeriodQuery(c: {
  req: { query: () => Record<string, string | undefined> };
}) {
  const parsed = reportPeriodQuerySchema.safeParse(c.req.query());
  if (!parsed.success) {
    throw new HttpError(400, {
      code: "INVALID_QUERY",
      message: "Invalid report filters",
      details: sanitizeZodIssues(parsed.error.issues),
    });
  }
  return parsed.data;
}

function parseBalanceChangeQuery(c: {
  req: { query: () => Record<string, string | undefined> };
}) {
  const parsed = balanceChangeQuerySchema.safeParse(c.req.query());
  if (!parsed.success) {
    throw new HttpError(400, {
      code: "INVALID_QUERY",
      message: "Invalid report filters",
      details: sanitizeZodIssues(parsed.error.issues),
    });
  }
  return parsed.data;
}

function parseExportQuery(c: {
  req: { query: () => Record<string, string | undefined> };
}) {
  const parsed = reportExportQuerySchema.safeParse(c.req.query());
  if (!parsed.success) {
    throw new HttpError(400, {
      code: "INVALID_QUERY",
      message: "Invalid report filters",
      details: sanitizeZodIssues(parsed.error.issues),
    });
  }
  return parsed.data;
}

/**
 * Registers the `/api/v1/reports/*` surface (reports-monthly T3–T6,
 * T12): GET /cash-flow (S1), GET /expenses-by-category (S2),
 * GET /avoidable-expenses (S3+S11) and GET /monthly-savings (S4). All share the
 * same query — `?currency=X&year=Y&month=M` — and the workspace
 * timezone comes from the auth context, never from the client.
 *
 * The deps are optional — like the period-closes/demo routes — so
 * shells built without the reports wiring never mount the endpoints
 * (fail-closed, 404).
 */
export function registerReportsRoutes(
  app: Hono<HonoEnv>,
  deps: ReportsRouteDeps,
): void {
  const cashFlowReport = deps.cashFlowReport;
  const expensesByCategory = deps.expensesByCategory;
  const avoidableExpenses = deps.avoidableExpenses;
  const monthlySavings = deps.monthlySavings;
  if (
    !cashFlowReport ||
    !expensesByCategory ||
    !avoidableExpenses ||
    !monthlySavings
  ) {
    return;
  }
  const auth = authMiddleware(deps);

  app.get("/api/v1/reports/cash-flow", auth, async (c) => {
    const query = parsePeriodQuery(c);
    const { workspace } = authContext(c);
    const result = await cashFlowReport.execute({
      workspaceId: workspace.workspaceId,
      currency: query.currency,
      year: query.year,
      month: query.month,
      timezone: workspace.timezone,
    });
    if (!result.ok) {
      throw toHttpError(result.error);
    }
    return c.json(result.value);
  });

  app.get("/api/v1/reports/expenses-by-category", auth, async (c) => {
    const query = parsePeriodQuery(c);
    const { workspace } = authContext(c);
    const result = await expensesByCategory.execute({
      workspaceId: workspace.workspaceId,
      currency: query.currency,
      year: query.year,
      month: query.month,
      timezone: workspace.timezone,
    });
    if (!result.ok) {
      throw toHttpError(result.error);
    }
    return c.json(result.value);
  });

  app.get("/api/v1/reports/avoidable-expenses", auth, async (c) => {
    const query = parsePeriodQuery(c);
    const { workspace } = authContext(c);
    const result = await avoidableExpenses.execute({
      workspaceId: workspace.workspaceId,
      currency: query.currency,
      year: query.year,
      month: query.month,
      timezone: workspace.timezone,
    });
    if (!result.ok) {
      throw toHttpError(result.error);
    }
    return c.json(result.value);
  });

  app.get("/api/v1/reports/monthly-savings", auth, async (c) => {
    const query = parsePeriodQuery(c);
    const { workspace } = authContext(c);
    const result = await monthlySavings.execute({
      workspaceId: workspace.workspaceId,
      currency: query.currency,
      year: query.year,
      month: query.month,
      timezone: workspace.timezone,
    });
    if (!result.ok) {
      throw toHttpError(result.error);
    }
    return c.json(result.value);
  });

  // financial-diagnosis T12 (S18): GET /weekly-cash-flow buckets
  // income/expense into Monday–Sunday weeks over the same shared
  // period resolution. Same optional-dep policy as /export — a shell
  // wired without it answers 404 here (fail-closed).
  const weeklyCashFlow = deps.weeklyCashFlow;
  if (weeklyCashFlow) {
    app.get("/api/v1/reports/weekly-cash-flow", auth, async (c) => {
      const query = parsePeriodQuery(c);
      const { workspace } = authContext(c);
      const result = await weeklyCashFlow.execute({
        workspaceId: workspace.workspaceId,
        currency: query.currency,
        year: query.year,
        month: query.month,
        timezone: workspace.timezone,
      });
      if (!result.ok) {
        throw toHttpError(result.error);
      }
      return c.json(result.value);
    });
  }

  // financial-diagnosis T17 (S24): GET /monthly-balance-change exposes
  // the opening/closing balance evidence of the previous complete
  // calendar month. Same optional-dep policy as /weekly-cash-flow — a
  // shell wired without it answers 404 here (fail-closed).
  const monthlyBalanceChange = deps.monthlyBalanceChange;
  if (monthlyBalanceChange) {
    app.get("/api/v1/reports/monthly-balance-change", auth, async (c) => {
      const query = parseBalanceChangeQuery(c);
      const { workspace } = authContext(c);
      const result = await monthlyBalanceChange.execute({
        workspaceId: workspace.workspaceId,
        currency: query.currency,
        timezone: workspace.timezone,
      });
      if (!result.ok) {
        throw toHttpError(result.error);
      }
      return c.json(result.value);
    });
  }

  // T10 (S9): GET /export streams the four sections as one attachment.
  // The dep stays optional — a shell wired without it keeps the read
  // endpoints mounted and answers 404 here (fail-closed).
  const exportReport = deps.exportReport;
  if (exportReport) {
    app.get("/api/v1/reports/export", auth, async (c) => {
      const query = parseExportQuery(c);
      const { workspace } = authContext(c);
      const result = await exportReport.execute({
        workspaceId: workspace.workspaceId,
        currency: query.currency,
        year: query.year,
        month: query.month,
        timezone: workspace.timezone,
        format: query.format,
      });
      if (!result.ok) {
        throw toHttpError(result.error);
      }
      const file = result.value;
      return c.body(file.body, 200, {
        "Content-Type": file.contentType,
        "Content-Disposition": `attachment; filename="${file.filename}"`,
      });
    });
  }
}
