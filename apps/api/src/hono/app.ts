import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { secureHeaders } from "hono/secure-headers";

import { httpErrorHandler } from "./middleware/errors.js";
import { rateLimitMiddleware } from "./middleware/rate-limit.js";
import type { HonoEnv } from "./middleware/auth.js";
import type { AccountRouteDeps } from "./routes/accounts.js";
import { registerAccountRoutes } from "./routes/accounts.js";
import type { BalanceRouteDeps } from "./routes/balance.js";
import type { BudgetsRouteDeps } from "./routes/budgets.js";
import { registerBudgetsRoutes } from "./routes/budgets.js";
import { registerBalanceRoutes } from "./routes/balance.js";
import type { CategoryRouteDeps } from "./routes/categories.js";
import { registerCategoryRoutes } from "./routes/categories.js";
import type { CurrencyRouteDeps } from "./routes/currencies.js";
import { registerCurrencyRoutes } from "./routes/currencies.js";
import type { DemoRouteDeps } from "./routes/demo.js";
import { registerDemoRoutes } from "./routes/demo.js";
import type { NotificationRouteDeps } from "./routes/notifications.js";
import { registerNotificationRoutes } from "./routes/notifications.js";
import type { InsightsRouteDeps } from "./routes/insights.js";
import { registerInsightsRoutes } from "./routes/insights.js";
import type { PeriodClosesRouteDeps } from "./routes/period-closes.js";
import { registerPeriodClosesRoutes } from "./routes/period-closes.js";
import type { ReceiptRouteDeps } from "./routes/receipts.js";
import { registerReceiptRoutes } from "./routes/receipts.js";
import type { ReportsRouteDeps } from "./routes/reports.js";
import { registerReportsRoutes } from "./routes/reports.js";
import type { SavingsRouteDeps } from "./routes/savings.js";
import { registerSavingsRoutes } from "./routes/savings.js";
import type { TransactionRouteDeps } from "./routes/transactions.js";
import { registerTransactionRoutes } from "./routes/transactions.js";
import type { VoiceRouteDeps } from "./routes/voices.js";
import { registerVoiceRoutes } from "./routes/voices.js";
import type { WorkspaceRouteDeps } from "./routes/workspace.js";
import { registerWorkspaceRoutes } from "./routes/workspace.js";

export type { HonoEnv } from "./middleware/auth.js";

/** Everything the Hono slice needs: auth ports + the use cases per resource. */
export type HonoDeps = TransactionRouteDeps &
  AccountRouteDeps &
  BalanceRouteDeps &
  BudgetsRouteDeps &
  CategoryRouteDeps &
  CurrencyRouteDeps &
  WorkspaceRouteDeps &
  NotificationRouteDeps &
  PeriodClosesRouteDeps &
  ReportsRouteDeps &
  InsightsRouteDeps &
  SavingsRouteDeps &
  ReceiptRouteDeps &
  VoiceRouteDeps &
  DemoRouteDeps;

/** HTTP hardening knobs (S4/S5) — resolved from env in the composition root. */
export interface HttpSecurityConfig {
  readonly corsOrigins: readonly string[];
  readonly bodyLimitBytes: number;
  /** Fixed-window cap for write methods (POST/PATCH/PUT/DELETE). */
  readonly rateLimit: {
    readonly max: number;
    readonly windowMs: number;
  };
  /** S2: separate (higher) cap for every other method on /api/v1/*. */
  readonly rateLimitRead: {
    readonly max: number;
    readonly windowMs: number;
  };
  /**
   * Multipart cap for `POST /api/v1/receipts` only (receipt-scan-drafts
   * T3): image uploads need more than the 1 MiB JSON write cap. Set to
   * RECEIPT_MAX_BYTES + multipart slack in the composition root.
   */
  readonly receiptUploadBodyLimitBytes: number;
  /**
   * Multipart cap for `POST /api/v1/voices` only (voice-drafts T1):
   * audio uploads need more than the 1 MiB JSON write cap. Set to
   * VOICE_MAX_BYTES + multipart slack in the composition root.
   */
  readonly voiceUploadBodyLimitBytes: number;
}

/**
 * Dev defaults: the Vite origin, 1 MiB bodies, 60 writes/minute and
 * 240 reads/minute per IP (S2 — reads get their own looser bucket).
 */
export const DEFAULT_HTTP_SECURITY: HttpSecurityConfig = {
  corsOrigins: ["http://localhost:5173"],
  bodyLimitBytes: 1024 * 1024,
  rateLimit: { max: 60, windowMs: 60_000 },
  rateLimitRead: { max: 240, windowMs: 60_000 },
  receiptUploadBodyLimitBytes: 5 * 1024 * 1024 + 256 * 1024,
  voiceUploadBodyLimitBytes: 5 * 1024 * 1024 + 256 * 1024,
};

const WRITE_METHODS = new Set(["POST", "PATCH", "PUT", "DELETE"]);

/**
 * Builds the Hono app for the migrated HTTP slice. Routes are mounted
 * under the same paths the Nest controllers declare, plus the `/health`
 * parity endpoint. Testable via `app.request()` without a server.
 *
 * GAP-SEC-02 (S4): `secureHeaders` on every response, a CORS origin
 * allowlist (the web client authenticates via Authorization header, so no
 * credentials), and a deliberate body cap on write methods.
 * GAP-SEC-05 (S5 + second pass S2): per-IP rate limiting on all of
 * /api/v1 — writes at `rateLimit`, every other method at `rateLimitRead`.
 */
export function createApp(
  deps: HonoDeps,
  security: Partial<HttpSecurityConfig> = {},
): Hono<HonoEnv> {
  const config: HttpSecurityConfig = { ...DEFAULT_HTTP_SECURITY, ...security };
  const app = new Hono<HonoEnv>();

  app.use("*", secureHeaders());
  app.use(
    "*",
    cors({
      origin: [...config.corsOrigins],
      allowHeaders: ["Content-Type", "Authorization"],
      allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
      maxAge: 600,
    }),
  );
  // receipt-scan-drafts T3 + voice-drafts T1: the upload endpoints get
  // their own larger caps BEFORE the generic write limiter, which
  // skips them below.
  app.use("/api/v1/receipts", async (c, next) => {
    if (c.req.method !== "POST") {
      return next();
    }
    return bodyLimit({
      maxSize: config.receiptUploadBodyLimitBytes,
      onError: (ctx) =>
        ctx.json(
          { code: "PAYLOAD_TOO_LARGE", message: "Request body too large" },
          413,
        ),
    })(c, next);
  });
  app.use("/api/v1/voices", async (c, next) => {
    if (c.req.method !== "POST") {
      return next();
    }
    return bodyLimit({
      maxSize: config.voiceUploadBodyLimitBytes,
      onError: (ctx) =>
        ctx.json(
          { code: "PAYLOAD_TOO_LARGE", message: "Request body too large" },
          413,
        ),
    })(c, next);
  });
  app.use("/api/*", async (c, next) => {
    if (
      !WRITE_METHODS.has(c.req.method) ||
      (c.req.method === "POST" &&
        (c.req.path === "/api/v1/receipts" || c.req.path === "/api/v1/voices"))
    ) {
      return next();
    }
    return bodyLimit({
      maxSize: config.bodyLimitBytes,
      onError: (ctx) =>
        ctx.json(
          { code: "PAYLOAD_TOO_LARGE", message: "Request body too large" },
          413,
        ),
    })(c, next);
  });
  // S2: two limiter instances — two window maps — so writes and reads
  // each get their own budget and neither consumes the other's.
  if (config.rateLimit.max > 0) {
    app.use("/api/v1/*", rateLimitMiddleware(config.rateLimit));
  }
  if (config.rateLimitRead.max > 0) {
    app.use(
      "/api/v1/*",
      rateLimitMiddleware({
        ...config.rateLimitRead,
        shouldLimit: (method) => !WRITE_METHODS.has(method),
      }),
    );
  }

  app.get("/health", (c) =>
    c.json({
      status: "ok",
      service: "tfm-api",
      timestamp: new Date().toISOString(),
    }),
  );

  registerTransactionRoutes(app, deps);
  registerAccountRoutes(app, deps);
  registerBalanceRoutes(app, deps);
  registerCategoryRoutes(app, deps);
  registerCurrencyRoutes(app, deps);
  registerWorkspaceRoutes(app, deps);
  registerNotificationRoutes(app, deps);
  registerPeriodClosesRoutes(app, deps);
  registerReportsRoutes(app, deps);
  registerInsightsRoutes(app, deps);
  registerSavingsRoutes(app, deps);
  registerBudgetsRoutes(app, deps);
  registerReceiptRoutes(app, deps);
  registerVoiceRoutes(app, deps);
  // demo-maria-login T1 (S4): /demo/reset stays dev-only — the
  // composition root injects demoReset only under AUTH_MODE=dev.
  // demo-maria-session T3+T6 (S5/S8): /demo/refresh and /demo/session
  // mount in EVERY auth mode (the composition root always injects
  // demoRefresh + demoSession); each route inside mounts only when its
  // dep exists — fail-closed everywhere.
  registerDemoRoutes(app, deps);

  app.notFound((c) =>
    c.json(
      {
        statusCode: 404,
        message: `Cannot ${c.req.method} ${c.req.path}`,
        error: "Not Found",
      },
      404,
    ),
  );

  app.onError(httpErrorHandler());

  return app;
}
