import type { Hono } from "hono";
import { z } from "zod";

import type {
  CreateBudgetEntryUseCase,
  DeleteBudgetEntryUseCase,
  GetBudgetProjectionUseCase,
  GetBudgetSummaryUseCase,
  ListBudgetEntriesUseCase,
  UpdateBudgetEntryUseCase,
} from "../../modules/budgets/index.js";
import { DomainError } from "../../modules/shared-kernel/index.js";
import {
  authContext,
  authMiddleware,
  type AuthDeps,
  type HonoEnv,
} from "../middleware/auth.js";
import { HttpError } from "../middleware/errors.js";
import { sanitizeZodIssues } from "../middleware/zod-details.js";

const entryType = z.enum(["income", "expense", "saving", "debt"]);
const frequency = z.enum(["monthly", "annual"]);

// projected-budget T3 (S2): `months` is optional — the use case applies
// the 6-month default and owns the 3–12 clamp; the route only guarantees
// a sane positive integer reaches it.
const projectionQuerySchema = z.object({
  currency: z.string().length(3),
  months: z.coerce.number().int().min(1).max(120).optional(),
});

const createEntrySchema = z.object({
  type: entryType,
  categoryId: z.string().min(1).nullish(),
  concept: z.string().min(1).max(140),
  frequency,
  currency: z.string().length(3),
  amount: z.string().min(1).max(48),
  notes: z.string().max(500).nullish(),
});

const updateEntrySchema = z
  .object({
    type: entryType.optional(),
    categoryId: z.string().min(1).nullable().optional(),
    concept: z.string().min(1).max(140).optional(),
    frequency: frequency.optional(),
    currency: z.string().length(3).optional(),
    amount: z.string().min(1).max(48).optional(),
    notes: z.string().max(500).nullable().optional(),
  })
  .refine(
    (data) =>
      data.type !== undefined ||
      data.categoryId !== undefined ||
      data.concept !== undefined ||
      data.frequency !== undefined ||
      data.currency !== undefined ||
      data.amount !== undefined ||
      data.notes !== undefined,
  );

/** Same envelope policy as the other route files. */
function toHttpError(error: DomainError): HttpError {
  const notFound = error.code.endsWith("_NOT_FOUND");
  return new HttpError(notFound ? 404 : 400, {
    code: error.code,
    message: error.message,
  });
}

export interface BudgetsRouteDeps extends AuthDeps {
  /**
   * Optional like the savings deps: the composition root always injects
   * them; route specs may omit them and the routes then simply never
   * mount (fail-closed).
   */
  readonly listBudgetEntries?: Pick<ListBudgetEntriesUseCase, "execute">;
  readonly createBudgetEntry?: Pick<CreateBudgetEntryUseCase, "execute">;
  readonly updateBudgetEntry?: Pick<UpdateBudgetEntryUseCase, "execute">;
  readonly deleteBudgetEntry?: Pick<DeleteBudgetEntryUseCase, "execute">;
  readonly getBudgetSummary?: Pick<GetBudgetSummaryUseCase, "execute">;
  readonly getBudgetProjection?: Pick<GetBudgetProjectionUseCase, "execute">;
}

/**
 * `/api/v1/budgets` surface (annual-budget T5, S1/S3 — docs/04
 * "Presupuestos"):
 *
 * - `GET /entries` — workspace entries in creation order.
 * - `POST /entries` — creates a typed planning entry; money crosses the
 *   wire as decimal strings (INV-DIN-03).
 * - `PATCH /entries/:id` — partial revision; null clears categoryId/notes.
 * - `DELETE /entries/:id` — hard delete (no dependent history in MVP).
 * - `GET /summary` — per-type totals per currency with monthly/annual
 *   normalization, never mixing currencies (INV-PRB-02).
 *
 * The workspace context comes from the auth middleware — never from
 * client input (INV-PRB-05). INV-PRB-04: the budget is informational,
 * nothing here blocks any other module.
 */
export function registerBudgetsRoutes(
  app: Hono<HonoEnv>,
  deps: BudgetsRouteDeps,
): void {
  const auth = authMiddleware(deps);

  if (deps.listBudgetEntries) {
    const listBudgetEntries = deps.listBudgetEntries;
    app.get("/api/v1/budgets/entries", auth, async (c) => {
      const { workspace } = authContext(c);
      return c.json(
        await listBudgetEntries.execute({ workspaceId: workspace.workspaceId }),
      );
    });
  }

  if (deps.createBudgetEntry) {
    const createBudgetEntry = deps.createBudgetEntry;
    app.post("/api/v1/budgets/entries", auth, async (c) => {
      const parsed = createEntrySchema.safeParse(
        await c.req.json().catch(() => undefined),
      );
      if (!parsed.success) {
        throw new HttpError(400, {
          code: "INVALID_BODY",
          message: "Invalid budget entry payload",
          details: sanitizeZodIssues(parsed.error.issues),
        });
      }
      const { workspace } = authContext(c);
      const result = await createBudgetEntry.execute({
        workspaceId: workspace.workspaceId,
        type: parsed.data.type,
        categoryId: parsed.data.categoryId ?? null,
        concept: parsed.data.concept,
        frequency: parsed.data.frequency,
        currency: parsed.data.currency,
        amount: parsed.data.amount,
        notes: parsed.data.notes ?? null,
      });
      if (!result.ok) {
        throw toHttpError(result.error);
      }
      return c.json(result.value, 201);
    });
  }

  if (deps.updateBudgetEntry) {
    const updateBudgetEntry = deps.updateBudgetEntry;
    app.patch("/api/v1/budgets/entries/:id", auth, async (c) => {
      const parsed = updateEntrySchema.safeParse(
        await c.req.json().catch(() => undefined),
      );
      if (!parsed.success) {
        throw new HttpError(400, {
          code: "INVALID_BODY",
          message: "Invalid budget entry revision payload",
          details: sanitizeZodIssues(parsed.error.issues),
        });
      }
      const { workspace } = authContext(c);
      const result = await updateBudgetEntry.execute({
        workspaceId: workspace.workspaceId,
        entryId: c.req.param("id"),
        ...(parsed.data.type !== undefined ? { type: parsed.data.type } : {}),
        ...(parsed.data.categoryId !== undefined
          ? { categoryId: parsed.data.categoryId }
          : {}),
        ...(parsed.data.concept !== undefined ? { concept: parsed.data.concept } : {}),
        ...(parsed.data.frequency !== undefined
          ? { frequency: parsed.data.frequency }
          : {}),
        ...(parsed.data.currency !== undefined ? { currency: parsed.data.currency } : {}),
        ...(parsed.data.amount !== undefined ? { amount: parsed.data.amount } : {}),
        ...(parsed.data.notes !== undefined ? { notes: parsed.data.notes } : {}),
      });
      if (!result.ok) {
        throw toHttpError(result.error);
      }
      return c.json(result.value);
    });
  }

  if (deps.deleteBudgetEntry) {
    const deleteBudgetEntry = deps.deleteBudgetEntry;
    app.delete("/api/v1/budgets/entries/:id", auth, async (c) => {
      const { workspace } = authContext(c);
      const result = await deleteBudgetEntry.execute({
        workspaceId: workspace.workspaceId,
        entryId: c.req.param("id"),
      });
      if (!result.ok) {
        throw toHttpError(result.error);
      }
      return c.body(null, 204);
    });
  }

  if (deps.getBudgetSummary) {
    const getBudgetSummary = deps.getBudgetSummary;
    app.get("/api/v1/budgets/summary", auth, async (c) => {
      const { workspace } = authContext(c);
      return c.json(
        await getBudgetSummary.execute({ workspaceId: workspace.workspaceId }),
      );
    });
  }

  // projected-budget T3 (S2/S7): statistical projection proposal — a
  // read over confirmed history, never persisted (INV-PRB-10). `months`
  // is optional; the use case owns the 3–12 clamp and the default.
  if (deps.getBudgetProjection) {
    const getBudgetProjection = deps.getBudgetProjection;
    app.get("/api/v1/budgets/projection", auth, async (c) => {
      const parsed = projectionQuerySchema.safeParse(c.req.query());
      if (!parsed.success) {
        throw new HttpError(400, {
          code: "INVALID_QUERY",
          message: "Invalid projection filters",
          details: sanitizeZodIssues(parsed.error.issues),
        });
      }
      const { workspace } = authContext(c);
      const result = await getBudgetProjection.execute({
        workspaceId: workspace.workspaceId,
        currency: parsed.data.currency,
        timezone: workspace.timezone,
        ...(parsed.data.months === undefined ? {} : { months: parsed.data.months }),
      });
      if (!result.ok) {
        throw toHttpError(result.error);
      }
      return c.json(result.value);
    });
  }
}
