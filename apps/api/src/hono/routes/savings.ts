import type { Hono } from "hono";
import { z } from "zod";

import type {
  DistributeSavingsUseCase,
  GetSavingsSummaryUseCase,
  UpdateSavingsPlanUseCase,
} from "../../modules/savings/index.js";
import { DomainError } from "../../modules/shared-kernel/index.js";
import {
  authContext,
  authMiddleware,
  type AuthDeps,
  type HonoEnv,
} from "../middleware/auth.js";
import { HttpError } from "../middleware/errors.js";
import { sanitizeZodIssues } from "../middleware/zod-details.js";

const percentNumber = z.number().min(0).max(100);

const updatePlanSchema = z
  .object({
    targetPercent: percentNumber.optional(),
    percentages: z
      .array(
        z.object({
          accountId: z.string().min(1),
          percent: percentNumber,
        }),
      )
      .min(1)
      .optional(),
  })
  .refine(
    (data) =>
      data.targetPercent !== undefined || data.percentages !== undefined,
  );

const distributeSchema = z.object({
  sourceAccountId: z.string().min(1),
  amountMinor: z
    .union([
      z.number().int().positive(),
      z.string().regex(/^\d+$/),
    ])
    .transform((value) => BigInt(value)),
  currency: z.string().length(3).optional(),
  businessDate: z.string().min(10).max(10).optional(),
  idempotencyKey: z.string().min(8).max(128).optional(),
});

/** Same envelope policy as the other route files. */
function toHttpError(error: DomainError): HttpError {
  const notFound = error.code.endsWith("_NOT_FOUND");
  return new HttpError(notFound ? 404 : 400, {
    code: error.code,
    message: error.message,
  });
}

export interface SavingsRouteDeps extends AuthDeps {
  /**
   * Optional like the reports/demo deps: the composition root always
   * injects them; route specs may omit them and the routes then simply
   * never mount (fail-closed).
   */
  readonly getSavingsSummary?: Pick<GetSavingsSummaryUseCase, "execute">;
  readonly updateSavingsPlan?: Pick<UpdateSavingsPlanUseCase, "execute">;
  readonly distributeSavings?: Pick<DistributeSavingsUseCase, "execute">;
}

/**
 * `/api/v1/savings` surface (savings-plan-accounts T2–T4):
 *
 * - `GET /summary` — lazy-bootstraps the six template savings accounts
 *   + the plan on first access, then answers per-account balance,
 *   percent, suggested and transferred inflow of the current month and
 *   the recommendation block (S3/S5).
 * - `PATCH /plan` — target percent and/or a complete percent
 *   re-allocation covering every plan account (S4).
 * - `POST /distribute` — mass transfer source → plan accounts split by
 *   the configured percents with deterministic residue (S6). All legs
 *   commit in one transaction. Individual transfers keep using
 *   `POST /api/v1/transactions` (`type:"transfer"`).
 *
 * The workspace context (id, timezone, defaultCurrency) comes from the
 * auth middleware — never from client input.
 */
export function registerSavingsRoutes(
  app: Hono<HonoEnv>,
  deps: SavingsRouteDeps,
): void {
  const auth = authMiddleware(deps);

  if (deps.getSavingsSummary) {
    const getSavingsSummary = deps.getSavingsSummary;
    app.get("/api/v1/savings/summary", auth, async (c) => {
      const { workspace } = authContext(c);
      const result = await getSavingsSummary.execute({
        workspaceId: workspace.workspaceId,
        currency: workspace.defaultCurrency,
        timezone: workspace.timezone,
      });
      if (!result.ok) {
        throw toHttpError(result.error);
      }
      return c.json(result.value);
    });
  }

  if (deps.updateSavingsPlan) {
    const updateSavingsPlan = deps.updateSavingsPlan;
    app.patch("/api/v1/savings/plan", auth, async (c) => {
      const parsed = updatePlanSchema.safeParse(
        await c.req.json().catch(() => undefined),
      );
      if (!parsed.success) {
        throw new HttpError(400, {
          code: "INVALID_BODY",
          message: "Invalid savings plan payload",
          details: sanitizeZodIssues(parsed.error.issues),
        });
      }
      const { workspace } = authContext(c);
      const result = await updateSavingsPlan.execute({
        workspaceId: workspace.workspaceId,
        currency: workspace.defaultCurrency,
        ...(parsed.data.targetPercent !== undefined
          ? { targetPercent: parsed.data.targetPercent }
          : {}),
        ...(parsed.data.percentages !== undefined
          ? { percentages: parsed.data.percentages }
          : {}),
      });
      if (!result.ok) {
        throw toHttpError(result.error);
      }
      return c.json(result.value);
    });
  }

  if (deps.distributeSavings) {
    const distributeSavings = deps.distributeSavings;
    app.post("/api/v1/savings/distribute", auth, async (c) => {
      const parsed = distributeSchema.safeParse(
        await c.req.json().catch(() => undefined),
      );
      if (!parsed.success) {
        throw new HttpError(400, {
          code: "INVALID_BODY",
          message: "Invalid savings distribution payload",
          details: sanitizeZodIssues(parsed.error.issues),
        });
      }
      const { caller, workspace } = authContext(c);
      const result = await distributeSavings.execute({
        workspaceId: workspace.workspaceId,
        timezone: workspace.timezone,
        sourceAccountId: parsed.data.sourceAccountId,
        amountMinor: parsed.data.amountMinor,
        ...(parsed.data.currency !== undefined
          ? { currency: parsed.data.currency }
          : {}),
        ...(parsed.data.businessDate !== undefined
          ? { businessDate: parsed.data.businessDate }
          : {}),
        ...(parsed.data.idempotencyKey !== undefined
          ? { idempotencyKey: parsed.data.idempotencyKey }
          : {}),
        actor: caller.subject,
      });
      if (!result.ok) {
        throw toHttpError(result.error);
      }
      return c.json(result.value, 201);
    });
  }
}
