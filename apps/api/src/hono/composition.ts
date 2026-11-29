import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  createApp,
  DEFAULT_HTTP_SECURITY,
  type HonoDeps,
  type HttpSecurityConfig,
} from "./app.js";
import { requiredEnv } from "../env.js";
import { createDrizzleDb, type DrizzleDb } from "../drizzle/db.js";
import { seedDemoWorkspace } from "../drizzle/seed-demo-workspace.js";
import {
  DemoRefreshTrigger,
  refreshDemoWorkspace,
} from "../drizzle/refresh-demo-workspace.js";
import { DevHeaderCallerResolver } from "../modules/identity-workspace/infrastructure/http/dev-header-caller.resolver.js";
import { JwtCallerResolver } from "../modules/identity-workspace/infrastructure/http/jwt-caller.resolver.js";
import { DrizzleWorkspaceAdapter } from "../modules/identity-workspace/infrastructure/drizzle-workspace.adapter.js";
import { DemoSessionWorkspaceResolver } from "../modules/identity-workspace/infrastructure/demo-session-workspace.resolver.js";
import { DrizzleDemoSessionService } from "../modules/demo/infrastructure/drizzle-demo-session.service.js";
import { UpdateWorkspacePreferencesUseCase } from "../modules/identity-workspace/application/update-workspace-preferences.use-case.js";
import { DrizzleAccountRepository } from "../modules/accounts/infrastructure/drizzle-account.repository.js";
import { CreateAccountUseCase } from "../modules/accounts/application/create-account.use-case.js";
import { ListAccountsUseCase } from "../modules/accounts/application/list-accounts.use-case.js";
import { ReviseAccountUseCase } from "../modules/accounts/application/revise-account.use-case.js";
import { ArchiveAccountUseCase } from "../modules/accounts/application/archive-account.use-case.js";
import { DrizzleCategoryRepository } from "../modules/categorization/infrastructure/drizzle-category.repository.js";
import { DrizzleCategoryValidationAdapter } from "../modules/categorization/infrastructure/drizzle-category-validation.adapter.js";
import { CreateCategoryUseCase } from "../modules/categorization/application/create-category.use-case.js";
import { ReviseCategoryUseCase } from "../modules/categorization/application/revise-category.use-case.js";
import { ArchiveCategoryUseCase } from "../modules/categorization/application/archive-category.use-case.js";
import { DrizzleCurrencyRepository } from "../modules/currencies/infrastructure/drizzle-currency.repository.js";
import { DrizzleCurrencyUsageAdapter } from "../modules/currencies/infrastructure/drizzle-currency-usage.adapter.js";
import { AddCurrencyUseCase } from "../modules/currencies/application/add-currency.use-case.js";
import { ListCurrenciesUseCase } from "../modules/currencies/application/list-currencies.use-case.js";
import { ListIsoCatalogUseCase } from "../modules/currencies/application/list-iso-catalog.use-case.js";
import { ReviseCurrencyUseCase } from "../modules/currencies/application/revise-currency.use-case.js";
import { ArchiveCurrencyUseCase } from "../modules/currencies/application/archive-currency.use-case.js";
import { CryptoIdGenerator } from "../modules/ledger/infrastructure/crypto-id-generator.adapter.js";
import { DrizzleTransactionRepository } from "../modules/ledger/infrastructure/persistence/drizzle-transaction.repository.js";
import { SystemClock } from "../modules/ledger/infrastructure/system-clock.adapter.js";
import { RecordManualTransactionUseCase } from "../modules/ledger/application/record-manual-transaction.use-case.js";
import { ListTransactionsUseCase } from "../modules/ledger/application/list-transactions.use-case.js";
import { ReviseTransactionUseCase } from "../modules/ledger/application/revise-transaction.use-case.js";
import { VoidTransactionUseCase } from "../modules/ledger/application/void-transaction.use-case.js";
import { ListTransactionRevisionsUseCase } from "../modules/ledger/application/list-transaction-revisions.use-case.js";
import { DrizzleBalanceAdapter } from "../modules/ledger/infrastructure/drizzle-balance.adapter.js";
import { GetWorkspaceBalanceUseCase } from "../modules/ledger/application/get-workspace-balance.use-case.js";
import { DrizzleNotificationRepository } from "../modules/notifications/infrastructure/drizzle-notification.repository.js";
import { ListNotificationsUseCase } from "../modules/notifications/application/list-notifications.use-case.js";
import { DrizzlePeriodCloseRepository } from "../modules/reports/infrastructure/drizzle-period-close.repository.js";
import { DrizzleCashFlowReportAdapter } from "../modules/reports/infrastructure/drizzle-cash-flow-report.adapter.js";
import { DrizzleExpensesByCategoryReportAdapter } from "../modules/reports/infrastructure/drizzle-expenses-by-category-report.adapter.js";
import { DrizzleAvoidableExpensesReportAdapter } from "../modules/reports/infrastructure/drizzle-avoidable-expenses-report.adapter.js";
import { DrizzleMonthlySavingsReportAdapter } from "../modules/reports/infrastructure/drizzle-monthly-savings-report.adapter.js";
import { DrizzleWeeklyCashFlowReportAdapter } from "../modules/reports/infrastructure/drizzle-weekly-cash-flow-report.adapter.js";
import { DrizzleRecurringFlowsQueryAdapter } from "../modules/insights/infrastructure/drizzle-recurring-flows-query.adapter.js";
import { DrizzleForecastSnapshotRepository } from "../modules/insights/infrastructure/drizzle-forecast-snapshot.repository.js";
import { DrizzleLedgerHeadAdapter } from "../modules/insights/infrastructure/drizzle-ledger-head.adapter.js";
import { GetRecurringFlowsUseCase } from "../modules/insights/application/get-recurring-flows.use-case.js";
import { GetForecastUseCase } from "../modules/insights/application/get-forecast.use-case.js";
import { GetAnomaliesUseCase } from "../modules/insights/application/get-anomalies.use-case.js";
import { GetForecastExplanationUseCase } from "../modules/insights/application/get-forecast-explanation.use-case.js";
import { CreateDebtUseCase } from "../modules/insights/application/create-debt.use-case.js";
import { UpdateDebtUseCase } from "../modules/insights/application/update-debt.use-case.js";
import { ListDebtsUseCase } from "../modules/insights/application/list-debts.use-case.js";
import { DeleteDebtUseCase } from "../modules/insights/application/delete-debt.use-case.js";
import { GetOptimizationUseCase } from "../modules/insights/application/get-optimization.use-case.js";
import { GetElasticityUseCase } from "../modules/insights/application/get-elasticity.use-case.js";
import { EvaluateScenarioUseCase } from "../modules/insights/application/evaluate-scenario.use-case.js";
import { DrizzleCategoryMonthlyTotalsAdapter } from "../modules/insights/infrastructure/drizzle-category-monthly-totals.adapter.js";
import { DrizzleDebtRepository } from "../modules/insights/infrastructure/drizzle-debt.repository.js";
import { GeminiInsightNarratorAdapter } from "../modules/insights/infrastructure/gemini-insight-narrator.adapter.js";
import type { InsightNarratorPort } from "../modules/insights/application/ports/insight-narrator.port.js";
import { ClosePeriodUseCase } from "../modules/reports/application/close-period.use-case.js";
import { ListPeriodClosesUseCase } from "../modules/reports/application/list-period-closes.use-case.js";
import { GetCashFlowReportUseCase } from "../modules/reports/application/get-cash-flow-report.use-case.js";
import { GetExpensesByCategoryUseCase } from "../modules/reports/application/get-expenses-by-category.use-case.js";
import { GetAvoidableExpensesUseCase } from "../modules/reports/application/get-avoidable-expenses.use-case.js";
import { GetMonthlySavingsUseCase } from "../modules/reports/application/get-monthly-savings.use-case.js";
import { GetWeeklyCashFlowUseCase } from "../modules/reports/application/get-weekly-cash-flow.use-case.js";
import { GetMonthlyBalanceChangeUseCase } from "../modules/reports/application/get-monthly-balance-change.use-case.js";
import { DrizzleMonthlyBalanceChangeReportAdapter } from "../modules/reports/infrastructure/drizzle-monthly-balance-change-report.adapter.js";
import { ExportMonthlyReportUseCase } from "../modules/reports/application/export-monthly-report.use-case.js";
import { ExcelJsReportExportAdapter } from "../modules/reports/infrastructure/exceljs-report-export.adapter.js";
import { DrizzleReceiptScanRepository } from "../modules/receipts/infrastructure/drizzle-receipt-scan.repository.js";
import { DrizzleTransactionDuplicatesAdapter } from "../modules/receipts/infrastructure/drizzle-transaction-duplicates.adapter.js";
import { CryptoFileHasher } from "../modules/receipts/infrastructure/crypto-file-hasher.adapter.js";
import { LocalReceiptStorage } from "../modules/receipts/infrastructure/local-receipt-storage.js";
import { S3ReceiptStorage } from "../modules/receipts/infrastructure/s3-receipt-storage.js";
import { PgBossReceiptScanDispatcher } from "../modules/receipts/infrastructure/pgboss-receipt-scan.dispatcher.js";
import { InlineReceiptScanDispatcher } from "../modules/receipts/infrastructure/inline-receipt-scan.dispatcher.js";
import {
  GeminiReceiptScanAdapter,
  GEMINI_DEFAULT_MODEL,
} from "../modules/receipts/infrastructure/gemini-receipt-scan.adapter.js";
import type { ReceiptScanDispatcher } from "../modules/receipts/application/ports/receipt-scan-dispatcher.port.js";
import type { ReceiptScanPort } from "../modules/receipts/application/ports/receipt-scan.port.js";
import {
  handleReceiptScan,
  type ReceiptScanJobDeps,
} from "../jobs/receipt-scan.js";
import { UploadReceiptUseCase } from "../modules/receipts/application/upload-receipt.use-case.js";
import { GetReceiptScanUseCase } from "../modules/receipts/application/get-receipt-scan.use-case.js";
import { ListReceiptScansUseCase } from "../modules/receipts/application/list-receipt-scans.use-case.js";
import { GetReceiptFileUseCase } from "../modules/receipts/application/get-receipt-file.use-case.js";
import { DeleteReceiptFileUseCase } from "../modules/receipts/application/delete-receipt-file.use-case.js";
import { GetReceiptDraftUseCase } from "../modules/receipts/application/get-receipt-draft.use-case.js";
import { ConfirmReceiptDraftUseCase } from "../modules/receipts/application/confirm-receipt-draft.use-case.js";
import { RejectReceiptScanUseCase } from "../modules/receipts/application/reject-receipt-scan.use-case.js";
import { RetryReceiptScanUseCase } from "../modules/receipts/application/retry-receipt-scan.use-case.js";
import { PurgeReceiptMediaUseCase } from "../modules/receipts/application/purge-receipt-media.use-case.js";
import { RECEIPT_MAX_BYTES_DEFAULT } from "../modules/receipts/domain/receipt-upload.js";
import { DrizzleVoiceNoteRepository } from "../modules/voices/infrastructure/drizzle-voice-note.repository.js";
import { DrizzleVoiceConsentRepository } from "../modules/voices/infrastructure/drizzle-voice-consent.repository.js";
import { ConsentGatedVoiceDraftDispatcher } from "../modules/voices/infrastructure/consent-gated-voice-draft.dispatcher.js";
import { VoiceDraftConsentGuard } from "../modules/voices/application/voice-draft-consent-guard.js";
import { GetVoiceConsentUseCase } from "../modules/voices/application/get-voice-consent.use-case.js";
import { SetVoiceConsentUseCase } from "../modules/voices/application/set-voice-consent.use-case.js";
import { DrizzleVoiceWorkspaceContextAdapter } from "../modules/voices/infrastructure/drizzle-voice-workspace-context.adapter.js";
import { PgBossVoiceDraftDispatcher } from "../modules/voices/infrastructure/pgboss-voice-draft.dispatcher.js";
import { InlineVoiceDraftDispatcher } from "../modules/voices/infrastructure/inline-voice-draft.dispatcher.js";
import { GeminiVoiceDraftAdapter } from "../modules/voices/infrastructure/gemini-voice-draft.adapter.js";
import type { VoiceDraftDispatcher } from "../modules/voices/application/ports/voice-draft-dispatcher.port.js";
import type { VoiceDraftPort } from "../modules/voices/application/ports/voice-draft.port.js";
import {
  handleVoiceDraft,
  type VoiceDraftJobDeps,
} from "../jobs/voice-draft.js";
import { DrizzleSavingsPlanRepository } from "../modules/savings/infrastructure/drizzle-savings-plan.repository.js";
import { DrizzleSavingsActivityAdapter } from "../modules/savings/infrastructure/drizzle-savings-activity.adapter.js";
import { DrizzleGoalRepository } from "../modules/savings/infrastructure/drizzle-goal.repository.js";
import { EnsureSavingsPlanUseCase } from "../modules/savings/application/ensure-savings-plan.use-case.js";
import { GetSavingsSummaryUseCase } from "../modules/savings/application/get-savings-summary.use-case.js";
import { UpdateSavingsPlanUseCase } from "../modules/savings/application/update-savings-plan.use-case.js";
import { DistributeSavingsUseCase } from "../modules/savings/application/distribute-savings.use-case.js";
import { CreateGoalUseCase } from "../modules/savings/application/create-goal.use-case.js";
import { ListGoalsUseCase } from "../modules/savings/application/list-goals.use-case.js";
import { UpdateGoalUseCase } from "../modules/savings/application/update-goal.use-case.js";
import { DeleteGoalUseCase } from "../modules/savings/application/delete-goal.use-case.js";
import { DrizzleBudgetEntryRepository } from "../modules/budgets/infrastructure/drizzle-budget-entry.repository.js";
import { CreateBudgetEntryUseCase } from "../modules/budgets/application/create-entry.use-case.js";
import { ListBudgetEntriesUseCase } from "../modules/budgets/application/list-entries.use-case.js";
import { UpdateBudgetEntryUseCase } from "../modules/budgets/application/update-entry.use-case.js";
import { DeleteBudgetEntryUseCase } from "../modules/budgets/application/delete-entry.use-case.js";
import { GetBudgetSummaryUseCase } from "../modules/budgets/application/get-summary.use-case.js";
import { GetBudgetProjectionUseCase } from "../modules/budgets/application/get-projection.use-case.js";
import type { SavingsTransferRunnerPort } from "../modules/savings/application/ports/savings-transfer-runner.port.js";
import {
  DomainError,
  err,
  ok,
  type Result,
} from "../modules/shared-kernel/index.js";
import type {
  RecordManualTransactionCommand,
  TransactionView,
} from "../modules/ledger/index.js";
import { UploadVoiceNoteUseCase } from "../modules/voices/application/upload-voice-note.use-case.js";
import { GetVoiceNoteUseCase } from "../modules/voices/application/get-voice-note.use-case.js";
import { GetVoiceFileUseCase } from "../modules/voices/application/get-voice-file.use-case.js";
import { GetVoiceDraftUseCase } from "../modules/voices/application/get-voice-draft.use-case.js";
import { ConfirmVoiceDraftUseCase } from "../modules/voices/application/confirm-voice-draft.use-case.js";
import { RejectVoiceNoteUseCase } from "../modules/voices/application/reject-voice-note.use-case.js";
import { RetryVoiceNoteUseCase } from "../modules/voices/application/retry-voice-note.use-case.js";
import { ListVoiceNotesUseCase } from "../modules/voices/application/list-voice-notes.use-case.js";
import { VOICE_MAX_BYTES_DEFAULT } from "../modules/voices/domain/voice-upload.js";

/**
 * Composition root (T4): explicit wiring, no DI container.
 * `buildApp` returns the Hono app plus handles to release resources, so the
 * HTTP server (main.ts) and the e2e suites share the exact same wiring.
 */

/**
 * Receipt quarantine config (receipt-scan-drafts T3, D2): `local` writes
 * under `dir` (RECEIPT_STORAGE_DIR); `s3` targets an S3-compatible
 * endpoint (Supabase Storage S3 or MinIO) with SigV4 credentials.
 */
export type ReceiptStorageEnv =
  | { readonly driver: "local"; readonly dir: string }
  | {
      readonly driver: "s3";
      readonly endpoint: string;
      readonly region: string;
      readonly bucket: string;
      readonly accessKeyId: string;
      readonly secretAccessKey: string;
    };

/**
 * Scan dispatcher selection (receipt-scan-drafts T14, S13): `pgboss`
 * keeps the API→queue→worker topology; `inline` runs the same
 * handleReceiptScan pipeline in-process for single-component deploys
 * (Render free tier — no background worker). Inline mode needs the
 * Gemini config at API boot, identical to the worker's fail-fast.
 */
export type ReceiptScanDispatcherEnv =
  | { readonly mode: "pgboss" }
  | {
      readonly mode: "inline";
      readonly gemini: {
        readonly apiKey: string;
        readonly model: string;
      };
      /**
       * Test seam: e2e specs inject a fake ReceiptScanPort instead of
       * the real Gemini adapter. Unset → GeminiReceiptScanAdapter.
       */
      readonly scanner?: ReceiptScanPort;
    };

/**
 * Voice-draft dispatcher selection (voice-drafts T1, S5): `pgboss`
 * keeps the API→queue→worker topology; `inline` — the DEFAULT, same
 * single-component deploy constraint as receipts on Render free —
 * runs the draft pipeline in-process — T2 wires `handleVoiceDraft`
 * there, so `inline` needs the Gemini config at API boot (fail-fast,
 * identical to the receipts inline policy).
 */
export type VoiceDraftDispatcherEnv =
  | { readonly mode: "pgboss" }
  | {
      readonly mode: "inline";
      readonly gemini: {
        readonly apiKey: string;
        readonly model: string;
      };
      /**
       * Test seam: e2e specs inject a fake VoiceDraftPort instead of
       * the real Gemini adapter. Unset → GeminiVoiceDraftAdapter.
       */
      readonly processor?: VoiceDraftPort;
    };

export interface AppEnv {
  readonly databaseUrl: string;
  readonly authMode: "dev" | "oidc";
  /**
   * demo-maria-session T3+T6 (S4/S5/S7): DEMO_SUBJECT gates
   * POST/DELETE /demo/session, POST /demo/refresh, the demo workspace
   * resolver and the receipts paid-provider gate. Dev mode defaults
   * to "demo-maria"; under oidc an unset value leaves the endpoints
   * refusing everyone (fail closed).
   */
  readonly demoSubject?: string;
  readonly oidc?: {
    readonly issuer: string;
    readonly audience: string;
    readonly jwksUri: string;
  };
  readonly security: HttpSecurityConfig;
  readonly receipts: {
    readonly maxBytes: number;
    readonly storage: ReceiptStorageEnv;
    readonly scanDispatcher: ReceiptScanDispatcherEnv;
  };
  readonly voices: {
    readonly maxBytes: number;
    readonly draftDispatcher: VoiceDraftDispatcherEnv;
  };
  /**
   * analytics-insights T5 (S5): the forecast explanation layer. Unlike
   * the voice/receipt pipelines the LLM is OPTIONAL here — without
   * GEMINI_API_KEY the endpoint still answers via the deterministic
   * template fallback, so no env var is ever required for this.
   */
  readonly insights?: {
    /** Present when GEMINI_API_KEY is set — enables the LLM narrator. */
    readonly gemini?: {
      readonly apiKey: string;
      readonly model: string;
    };
    /**
     * Test seam: specs inject a fake InsightNarratorPort instead of
     * the real Gemini adapter. Unset → Gemini adapter when `gemini`
     * config exists, otherwise the template-only path.
     */
    readonly narrator?: InsightNarratorPort;
  };
}

export interface BuiltApp {
  readonly app: ReturnType<typeof createApp>;
  readonly db: DrizzleDb;
  readonly close: () => Promise<void>;
}

export function buildApp(env: AppEnv): BuiltApp {
  const { db, pool } = createDrizzleDb(env.databaseUrl);

  // Persistence (Drizzle) — one adapter instance per port group.
  const transactions = new DrizzleTransactionRepository(db);
  const accounts = new DrizzleAccountRepository(db);
  const currencies = new DrizzleCurrencyRepository(db);
  const currencyUsage = new DrizzleCurrencyUsageAdapter(db);
  const categories = new DrizzleCategoryRepository(db);
  const categoryValidation = new DrizzleCategoryValidationAdapter(db);
  const workspace = new DrizzleWorkspaceAdapter(
    db,
    (tx) => new DrizzleCurrencyRepository(tx),
    (tx) => new DrizzleCategoryRepository(tx),
  );
  // demo-maria-session T6 (S5): for DEMO_SUBJECT the workspace comes
  // from the x-demo-session sid (issuer|subject|sid, kind='demo') —
  // fail closed; every other caller delegates to the lazy-create path.
  const workspaceResolver = new DemoSessionWorkspaceResolver(
    db,
    workspace,
    env.demoSubject,
  );
  const callerResolver =
    env.authMode === "oidc" && env.oidc
      ? new JwtCallerResolver(env.oidc)
      : new DevHeaderCallerResolver();

  const clock = new SystemClock();
  const ids = new CryptoIdGenerator();
  const fileHasher = new CryptoFileHasher();

  // reports-monthly T2 (S5): one repository serves both the reports use
  // cases and the ledger staleness hook — revise/void mark closes whose
  // period contains the transaction business date as invalidated.
  const periodCloses = new DrizzlePeriodCloseRepository(db);

  // receipt-scan-drafts D2: storage driver selected via STORAGE_DRIVER.
  const receiptStorage = createReceiptStorage(env.receipts.storage);
  const receiptScans = new DrizzleReceiptScanRepository(db);
  const receiptDispatcher = createReceiptScanDispatcher(
    env.receipts.scanDispatcher,
    {
      databaseUrl: env.databaseUrl,
      scans: receiptScans,
      storage: receiptStorage,
      categories: categoryValidation,
      clock,
    },
  );

  // voice-drafts T1 (S5): the same storage driver instance serves the
  // voices module — VoiceStoragePort is structurally the receipts
  // contract, no second driver/env surface.
  const voiceNotes = new DrizzleVoiceNoteRepository(db);
  // voice-drafts T5 (S6 — docs/05 revocación): the consent record +
  // the gate that stops pending audio from reaching the provider
  // after a revoke — wired into BOTH dispatch paths below.
  const voiceConsents = new DrizzleVoiceConsentRepository(db);
  const voiceConsentGuard = new VoiceDraftConsentGuard(
    voiceNotes,
    voiceConsents,
    clock,
  );
  const voiceDraftDispatcher = createVoiceDraftDispatcher(
    env.voices.draftDispatcher,
    {
      databaseUrl: env.databaseUrl,
      notes: voiceNotes,
      storage: receiptStorage,
      categories: categoryValidation,
      workspaceContext: new DrizzleVoiceWorkspaceContextAdapter(db),
      clock,
      consentGuard: voiceConsentGuard,
    },
  );

  const recordManual = new RecordManualTransactionUseCase(
    transactions,
    accounts,
    categoryValidation,
    clock,
    ids,
  );
  const createCategory = new CreateCategoryUseCase(categories, ids);

  // analytics-insights T2+T4+T5: shared instances — the forecast use
  // case (S2+S3) feeds the explanation orchestrator verbatim, the
  // anomalies use case (S4) enriches the narrative input, and the
  // narrator port (S5) is the Gemini adapter when a key exists,
  // otherwise the use case's template fallback carries the endpoint.
  const forecast = new GetForecastUseCase(
    new DrizzleRecurringFlowsQueryAdapter(db),
    new DrizzleBalanceAdapter(db),
    new DrizzleLedgerHeadAdapter(db),
    new DrizzleForecastSnapshotRepository(db),
    fileHasher,
    clock,
  );
  // analytics-insights T6 (S6): the declared-debt registry — hoisted
  // above the anomaly surface because financial-diagnosis T16 (S23)
  // feeds it to the vehicle-installment burden detector.
  const debtsRepository = new DrizzleDebtRepository(db);
  const anomalies = new GetAnomaliesUseCase(
    new DrizzleRecurringFlowsQueryAdapter(db),
    clock,
    debtsRepository,
  );
  // analytics-insights T1 (S1): shared with the T6 optimizer (the
  // radar's fixed-expense groups feed the emergency-floor target).
  const recurringFlows = new GetRecurringFlowsUseCase(
    new DrizzleRecurringFlowsQueryAdapter(db),
    clock,
  );
  const insightNarrator: InsightNarratorPort | null =
    env.insights?.narrator ??
    (env.insights?.gemini
      ? new GeminiInsightNarratorAdapter(env.insights.gemini)
      : null);

  // savings-plan-accounts T1–T4 (S1–S6): plan persistence + activity
  // reads + the three use cases. The distribution runner executes the
  // real RecordManualTransactionUseCase inside ONE db transaction
  // (tx-scoped repositories) so the N transfer legs commit or roll
  // back together — every ledger invariant is reused, none re-implemented.
  const savingsPlans = new DrizzleSavingsPlanRepository(db);
  const savingsActivity = new DrizzleSavingsActivityAdapter(db);
  const savingsGoals = new DrizzleGoalRepository(db);
  // annual-budget T5 (S1/S6): planning budget entries persistence.
  const budgetEntries = new DrizzleBudgetEntryRepository(db);
  // analytics-insights T7+T8 (S7+S8): the elasticity use case is
  // shared between the read endpoint and the scenario engine's
  // cut-ceiling clamp.
  const elasticityUseCase = new GetElasticityUseCase(
    new DrizzleCategoryMonthlyTotalsAdapter(db),
    clock,
  );
  const listAccounts = new ListAccountsUseCase(accounts);
  const createAccount = new CreateAccountUseCase(accounts, currencies, ids);
  const ensureSavingsPlan = new EnsureSavingsPlanUseCase(
    savingsPlans,
    listAccounts,
    createAccount,
    ids,
  );
  const savingsTransferRunner: SavingsTransferRunnerPort = {
    async run(
      commands: readonly RecordManualTransactionCommand[],
    ): Promise<Result<TransactionView[], DomainError>> {
      try {
        return await db.transaction(async (tx) => {
          const recordInTx = new RecordManualTransactionUseCase(
            new DrizzleTransactionRepository(tx),
            new DrizzleAccountRepository(tx),
            new DrizzleCategoryValidationAdapter(tx),
            clock,
            ids,
          );
          const views: TransactionView[] = [];
          for (const command of commands) {
            const result = await recordInTx.execute(command);
            if (!result.ok) {
              // Throwing inside the tx rolls back every leg already
              // saved — atomic distribution (S6).
              throw result.error;
            }
            views.push(result.value);
          }
          return ok(views);
        });
      } catch (error) {
        if (error instanceof DomainError) {
          return err(error);
        }
        throw error;
      }
    },
  };

  // reports-monthly T3–T6 (S1–S4): one instance per report use case,
  // shared by the JSON endpoints and the T10 export orchestrator.
  const cashFlowReport = new GetCashFlowReportUseCase(
    periodCloses,
    new DrizzleCashFlowReportAdapter(db),
    clock,
  );
  const expensesByCategory = new GetExpensesByCategoryUseCase(
    periodCloses,
    new DrizzleExpensesByCategoryReportAdapter(db),
    clock,
  );
  const avoidableExpenses = new GetAvoidableExpensesUseCase(
    periodCloses,
    new DrizzleAvoidableExpensesReportAdapter(db),
    clock,
  );
  const monthlySavings = new GetMonthlySavingsUseCase(
    periodCloses,
    new DrizzleMonthlySavingsReportAdapter(db),
    clock,
  );
  // financial-diagnosis T12 (S18): weekly cash flow over the same
  // shared period resolution and confirmed-transaction universe.
  const weeklyCashFlow = new GetWeeklyCashFlowUseCase(
    periodCloses,
    new DrizzleWeeklyCashFlowReportAdapter(db),
    clock,
  );
  // financial-diagnosis T17 (S24): opening/closing balance evidence of
  // the previous complete month over the same shared period resolution
  // and the authoritative balance semantics.
  const monthlyBalanceChange = new GetMonthlyBalanceChangeUseCase(
    periodCloses,
    new DrizzleMonthlyBalanceChangeReportAdapter(db),
    clock,
  );

  const deps: HonoDeps = {
    callerResolver,
    workspaceContext: workspaceResolver,
    // demo-maria-session T6 (S2–S5, S8; L10): ephemeral per-session
    // demo workspaces + the orphan sweep — injected in ALL auth modes.
    demoSession: new DrizzleDemoSessionService(db),
    // demo-maria-session T3 (S5/S8) + T2 (S7): the shared demo workspace
    // refresher + the paid-provider gate subject — injected in ALL auth
    // modes. The trigger serializes runs in-process; the routine's
    // pg_advisory_xact_lock serializes across processes. The run's
    // outcome (S6 wipe + re-seed counts) is logged here — failures are
    // logged inside the trigger itself.
    demoRefresh: new DemoRefreshTrigger(async (caller) => {
      const result = await refreshDemoWorkspace(db, {
        identityKey: `${caller.issuer}|${caller.subject}`,
        workspaceId: randomUUID(),
      });
      console.log(
        `[api] demo refresh ${result.identityKey}: ` +
          `wiped ${result.purgedTransactions} transactions, ` +
          `re-seeded ${result.insertedTransactions} across ` +
          `${result.generatedMonths.join(", ") || "no months"}`,
      );
    }),
    ...(env.demoSubject === undefined
      ? {}
      : { demoSubject: env.demoSubject }),
    // transactions
    recordManual,
    listTransactions: new ListTransactionsUseCase(transactions),
    reviseTransaction: new ReviseTransactionUseCase(
      transactions,
      accounts,
      categoryValidation,
      clock,
      periodCloses,
    ),
    voidTransaction: new VoidTransactionUseCase(
      transactions,
      clock,
      periodCloses,
    ),
    listRevisions: new ListTransactionRevisionsUseCase(transactions),
    // balance aggregate (GET /api/v1/balance)
    getBalance: new GetWorkspaceBalanceUseCase(new DrizzleBalanceAdapter(db)),
    // accounts
    createAccount,
    listAccounts,
    reviseAccount: new ReviseAccountUseCase(accounts),
    archiveAccount: new ArchiveAccountUseCase(accounts),
    // categories
    categoryCatalog: categoryValidation,
    createCategory,
    reviseCategory: new ReviseCategoryUseCase(categories),
    archiveCategory: new ArchiveCategoryUseCase(categories),
    // currencies
    listCurrencies: new ListCurrenciesUseCase(currencies),
    listIsoCatalog: new ListIsoCatalogUseCase(),
    addCurrency: new AddCurrencyUseCase(currencies, ids),
    reviseCurrency: new ReviseCurrencyUseCase(currencies, currencyUsage),
    archiveCurrency: new ArchiveCurrencyUseCase(currencies, currencyUsage),
    // workspace
    updatePreferences: new UpdateWorkspacePreferencesUseCase(workspace),
    // notifications (worker consumer output)
    listNotifications: new ListNotificationsUseCase(
      new DrizzleNotificationRepository(db),
    ),
    // reports-monthly T2 (S5): minimal monthly close per
    // workspace+currency+period.
    closePeriod: new ClosePeriodUseCase(periodCloses, clock, ids),
    listPeriodCloses: new ListPeriodClosesUseCase(periodCloses),
    // reports-monthly T3+T4 (S1/S2): monthly reports share the period
    // resolution (closed vs provisional 30-day window) over the same
    // closes repository.
    cashFlowReport,
    expensesByCategory,
    // reports-monthly T5+T6+T12 (S3/S4/S11): avoidable-expenses
    // detection and the monthly savings report over the same shared
    // period resolution.
    avoidableExpenses,
    monthlySavings,
    weeklyCashFlow,
    monthlyBalanceChange,
    // savings-plan-accounts T2–T4 (S3–S6): summary, plan update and
    // the atomic mass distribution.
    getSavingsSummary: new GetSavingsSummaryUseCase(
      ensureSavingsPlan,
      savingsActivity,
      clock,
    ),
    updateSavingsPlan: new UpdateSavingsPlanUseCase(
      ensureSavingsPlan,
      savingsPlans,
    ),
    distributeSavings: new DistributeSavingsUseCase(
      ensureSavingsPlan,
      listAccounts,
      savingsTransferRunner,
      clock,
      ids,
    ),
    // analytics-insights T9 (S6): goal CRUD anchored to the savings
    // accounts — the same lister port enforces the kind="savings"
    // invariant on every mutation path, the shared activity adapter
    // projects progress = account balance vs target.
    listGoals: new ListGoalsUseCase(
      savingsGoals,
      listAccounts,
      savingsActivity,
    ),
    createGoal: new CreateGoalUseCase(
      savingsGoals,
      listAccounts,
      savingsActivity,
      ids,
    ),
    updateGoal: new UpdateGoalUseCase(
      savingsGoals,
      listAccounts,
      savingsActivity,
    ),
    deleteGoal: new DeleteGoalUseCase(savingsGoals),
    // annual-budget T5 (S1/S3/S6): planning budget entries CRUD + the
    // per-currency normalized summary — workspace-scoped like every
    // read (INV-PRB-05), decimal strings on the wire (INV-DIN-03).
    listBudgetEntries: new ListBudgetEntriesUseCase(budgetEntries),
    createBudgetEntry: new CreateBudgetEntryUseCase(budgetEntries, ids),
    updateBudgetEntry: new UpdateBudgetEntryUseCase(budgetEntries),
    deleteBudgetEntry: new DeleteBudgetEntryUseCase(budgetEntries),
    getBudgetSummary: new GetBudgetSummaryUseCase(budgetEntries),
    // projected-budget T3 (S2/S7): statistical projection proposal —
    // composes the insights detection machinery through the narrow
    // budgets ports, satisfied here by the same drizzle adapters the
    // insights module uses (read-only, split-aware where it matters).
    getBudgetProjection: new GetBudgetProjectionUseCase(
      new DrizzleRecurringFlowsQueryAdapter(db),
      new DrizzleCategoryMonthlyTotalsAdapter(db),
      clock,
    ),
    // analytics-insights T1 (S1+S3): liquidity radar + the on-demand
    // forecast snapshot cache (no worker dependency).
    recurringFlows,
    forecastSnapshots: new DrizzleForecastSnapshotRepository(db),
    // analytics-insights T2 (S2+S3): Monte Carlo forecast + the
    // ledger-head-keyed snapshot cache (recompute synchronously on a
    // miss — still no worker dependency).
    forecast,
    // analytics-insights T4 (S4): anomaly detection over the same T1
    // confirmed-flow universe — flagged, never removed.
    anomalies,
    // analytics-insights T7 (S7): category elasticity — rigid vs
    // flexible classification from the last complete months; a
    // split-aware grouped query (INV-TRX-SPLIT-01), read-only.
    elasticity: elasticityUseCase,
    // analytics-insights T8 (S8): counterfactual scenario engine —
    // deterministic month-by-month viability over the T1 flows, cuts
    // clamped to the T7 elasticity ceilings, mandatory debt minimums
    // from the T6 registry. Read-only, per-currency.
    evaluateScenario: new EvaluateScenarioUseCase(
      new DrizzleRecurringFlowsQueryAdapter(db),
      elasticityUseCase,
      new DrizzleBalanceAdapter(db),
      debtsRepository,
      clock,
    ),
    // analytics-insights T5 (S5): forecast explanation — the LLM only
    // narrates verified figures; the template fallback keeps the
    // endpoint working with no key and on provider errors.
    forecastExplanation: new GetForecastExplanationUseCase(
      forecast,
      anomalies,
      insightNarrator,
    ),
    // analytics-insights T6 (S6): declared-debt registry CRUD — the
    // same account lister enforces the loan/credit_card link invariant
    // on every mutation path (goal-anchor policy, mirrored).
    listDebts: new ListDebtsUseCase(debtsRepository, listAccounts),
    createDebt: new CreateDebtUseCase(debtsRepository, listAccounts, ids),
    updateDebt: new UpdateDebtUseCase(debtsRepository, listAccounts),
    deleteDebt: new DeleteDebtUseCase(debtsRepository),
    // analytics-insights T6 (S6): LP surplus allocation — recovered
    // savings (avoidable-expenses report) across the emergency floor
    // (radar fixed expenses net of savings balances) plus debts or,
    // without debts, the anchored goals.
    getOptimization: new GetOptimizationUseCase(
      avoidableExpenses,
      recurringFlows,
      debtsRepository,
      savingsGoals,
      listAccounts,
      savingsActivity,
      clock,
    ),
    // reports-monthly T10 (S9): the export orchestrates the four
    // reports; exceljs stays behind the XLSX serializer port.
    exportReport: new ExportMonthlyReportUseCase(
      cashFlowReport,
      expensesByCategory,
      avoidableExpenses,
      monthlySavings,
      new ExcelJsReportExportAdapter(),
      clock,
    ),
    // receipts (receipt-scan-drafts T3: upload + quarantine + polling)
    uploadReceipt: new UploadReceiptUseCase(
      receiptStorage,
      receiptScans,
      // T13 (S12): exact-hash dedup index + SHA-256 hasher.
      receiptScans,
      fileHasher,
      receiptDispatcher,
      clock,
      ids,
      { maxBytes: env.receipts.maxBytes },
    ),
    // receipt-review-link T1 (S1): workspace ticket-review list.
    listReceiptScans: new ListReceiptScansUseCase(receiptScans),
    getReceiptScan: new GetReceiptScanUseCase(receiptScans),
    getReceiptFile: new GetReceiptFileUseCase(receiptScans, receiptStorage),
    // receipt-retention-30d T3 (S3): early media deletion.
    deleteReceiptFile: new DeleteReceiptFileUseCase(
      receiptScans,
      receiptStorage,
      clock,
    ),
    // receipt draft review + confirm (receipt-scan-drafts T6);
    // T13 (S12): read-time semantic duplicates over ledger expenses.
    getReceiptDraft: new GetReceiptDraftUseCase(
      receiptScans,
      new DrizzleTransactionDuplicatesAdapter(db),
    ),
    confirmReceiptDraft: new ConfirmReceiptDraftUseCase(
      receiptScans,
      transactions,
      recordManual,
      createCategory,
      categoryValidation,
      categories,
      clock,
    ),
    rejectReceiptScan: new RejectReceiptScanUseCase(receiptScans, clock),
    // retry without re-upload (receipt-scan-drafts T12, S11)
    retryReceiptScan: new RetryReceiptScanUseCase(
      receiptScans,
      receiptDispatcher,
      clock,
    ),
    // receipt-retention-30d T6 (S6): manual media purge by capture
    // age, workspace-scoped (unlike the cron purge in the worker).
    purgeReceiptMedia: new PurgeReceiptMediaUseCase(
      receiptScans,
      receiptStorage,
      clock,
    ),
    // voices (voice-drafts T1: upload + quarantine + polling)
    uploadVoiceNote: new UploadVoiceNoteUseCase(
      receiptStorage,
      voiceNotes,
      // S5: exact-hash dedup index + shared SHA-256 hasher.
      voiceNotes,
      fileHasher,
      voiceDraftDispatcher,
      clock,
      ids,
      { maxBytes: env.voices.maxBytes },
    ),
    listVoiceNotes: new ListVoiceNotesUseCase(voiceNotes),
    getVoiceNote: new GetVoiceNoteUseCase(voiceNotes),
    getVoiceFile: new GetVoiceFileUseCase(voiceNotes, receiptStorage),
    // voice-drafts T3: draft review + confirm (same wiring shape as
    // receipts — read-time duplicates, create-or-reuse categories,
    // retry without re-upload).
    getVoiceDraft: new GetVoiceDraftUseCase(
      voiceNotes,
      new DrizzleTransactionDuplicatesAdapter(db),
    ),
    confirmVoiceDraft: new ConfirmVoiceDraftUseCase(
      voiceNotes,
      transactions,
      recordManual,
      createCategory,
      categoryValidation,
      categories,
      clock,
    ),
    rejectVoiceNote: new RejectVoiceNoteUseCase(voiceNotes, clock),
    retryVoiceNote: new RetryVoiceNoteUseCase(
      voiceNotes,
      voiceDraftDispatcher,
      clock,
    ),
    // voice-drafts T5 (S6): provider consent read/write — the client
    // gates the first audio send on this flag (docs/05 RF-070).
    getVoiceConsent: new GetVoiceConsentUseCase(voiceConsents),
    setVoiceConsent: new SetVoiceConsentUseCase(voiceConsents, clock, ids),
    // demo-maria-login T1 (S2/S4): POST /api/v1/demo/reset exists ONLY
    // in dev auth mode — the dep is absent under oidc, so createApp
    // never mounts the route (fail-closed, same policy as the
    // x-dev-user dev caller above).
    ...(env.authMode === "dev"
      ? { demoReset: { reset: async () => (await seedDemoWorkspace(db)).counts } }
      : {}),
  };

  return {
    app: createApp(deps, env.security),
    db,
    close: async () => {
      await voiceDraftDispatcher.close();
      await receiptDispatcher.close();
      await pool.end();
    },
  };
}

/** HTTP hardening config (S4/S5): env-driven with dev-safe defaults. */
function securityFromProcess(): HttpSecurityConfig {
  const corsOrigins = process.env.CORS_ORIGINS?.split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
  return {
    corsOrigins:
      corsOrigins && corsOrigins.length > 0
        ? corsOrigins
        : DEFAULT_HTTP_SECURITY.corsOrigins,
    bodyLimitBytes: DEFAULT_HTTP_SECURITY.bodyLimitBytes,
    rateLimit: {
      max: parsePositiveInt(
        "RATE_LIMIT_MAX",
        process.env.RATE_LIMIT_MAX,
        DEFAULT_HTTP_SECURITY.rateLimit.max,
      ),
      windowMs: parsePositiveInt(
        "RATE_LIMIT_WINDOW_MS",
        process.env.RATE_LIMIT_WINDOW_MS,
        DEFAULT_HTTP_SECURITY.rateLimit.windowMs,
      ),
    },
    // S2 (second OWASP pass): reads get their own limit — same fail-fast
    // parsing so a bad value can never silently disable the limiter.
    rateLimitRead: {
      max: parsePositiveInt(
        "RATE_LIMIT_READ_MAX",
        process.env.RATE_LIMIT_READ_MAX,
        DEFAULT_HTTP_SECURITY.rateLimitRead.max,
      ),
      windowMs: parsePositiveInt(
        "RATE_LIMIT_READ_WINDOW_MS",
        process.env.RATE_LIMIT_READ_WINDOW_MS,
        DEFAULT_HTTP_SECURITY.rateLimitRead.windowMs,
      ),
    },
    // receipt-scan-drafts T3: multipart cap = RECEIPT_MAX_BYTES + slack
    // for boundary/field overhead, so an over-limit file still reaches
    // the quarantine check (typed RECEIPT_TOO_LARGE) instead of a bare
    // 413. A misconfigured value fails fast like the rate limits.
    receiptUploadBodyLimitBytes:
      parsePositiveInt(
        "RECEIPT_MAX_BYTES",
        process.env.RECEIPT_MAX_BYTES,
        RECEIPT_MAX_BYTES_DEFAULT,
      ) +
      256 * 1024,
    // voice-drafts T1: same multipart cap policy as receipts —
    // VOICE_MAX_BYTES + slack for boundary/field overhead.
    voiceUploadBodyLimitBytes:
      parsePositiveInt(
        "VOICE_MAX_BYTES",
        process.env.VOICE_MAX_BYTES,
        VOICE_MAX_BYTES_DEFAULT,
      ) +
      256 * 1024,
  };
}

/**
 * Positive-int env parse (R3-rate-limit-env-unvalidated): an explicit
 * misconfiguration must fail fast at boot — NaN or non-positive values
 * would silently disable the limiter or make windows never expire.
 */
function parsePositiveInt(
  name: string,
  raw: string | undefined,
  fallback: number,
): number {
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || !Number.isInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer, got ${JSON.stringify(raw)}`);
  }
  return value;
}

/**
 * Convenience env builder for main.ts; e2e helpers pass explicit values.
 * GAP-SEC-01 (S3): AUTH_MODE fails closed — anything other than the
 * explicit "dev" or "oidc" throws at boot. NEW-SEC-13 (S8): DATABASE_URL
 * is required, no localhost fallback. S1 (second OWASP pass): the dev
 * auth mode is dev-only — under NODE_ENV=production it refuses to boot,
 * so a misconfigured deploy can never serve the implicit dev identity.
 */
export function envFromProcess(): AppEnv {
  const databaseUrl = requiredEnv("DATABASE_URL");
  const security = securityFromProcess();
  const receipts = receiptsFromProcess();
  const voices = voicesFromProcess();
  const authMode = process.env.AUTH_MODE;
  if (authMode === "oidc") {
    const required = (name: string): string => {
      const value = process.env[name];
      if (!value) {
        throw new Error(`AUTH_MODE=oidc requires ${name} to be set`);
      }
      return value;
    };
    return {
      databaseUrl,
      authMode: "oidc",
      security,
      receipts,
      voices,
      insights: insightsFromProcess(),
      ...(process.env.DEMO_SUBJECT
        ? { demoSubject: process.env.DEMO_SUBJECT }
        : {}),
      oidc: {
        issuer: required("OIDC_ISSUER"),
        audience: required("OIDC_AUDIENCE"),
        jwksUri: required("OIDC_JWKS_URI"),
      },
    };
  }
  if (authMode === "dev") {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "AUTH_MODE=dev is forbidden when NODE_ENV=production",
      );
    }
    return {
      databaseUrl,
      authMode: "dev",
      security,
      receipts,
      voices,
      insights: insightsFromProcess(),
      demoSubject: process.env.DEMO_SUBJECT || "demo-maria",
    };
  }
  throw new Error(
    `AUTH_MODE must be "dev" or "oidc"; got ${
      authMode === undefined ? "unset" : JSON.stringify(authMode)
    }`,
  );
}

/**
 * Receipt storage + quarantine config (receipt-scan-drafts T3, D2).
 * `STORAGE_DRIVER` fails closed like AUTH_MODE; `local` needs no config
 * in dev (RECEIPT_STORAGE_DIR defaults to the repo-local
 * apps/api/s3/tickets, gitignored) while `s3` fails fast when any of its
 * settings is missing — a half-configured object store must never
 * silently downgrade.
 */
/**
 * Default local receipt dir = `<api package root>/s3/tickets` (L18).
 * Resolved by walking up from this module to the nearest package.json —
 * correct from `src/hono` (tsx dev) and `dist/src/hono` (built worker),
 * independent of the process cwd (R4-STORAGE-CWD).
 */
function defaultLocalReceiptDir(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 8 && !existsSync(join(dir, "package.json")); i += 1) {
    dir = dirname(dir);
  }
  return join(dir, "s3", "tickets");
}

function receiptsFromProcess(): AppEnv["receipts"] {
  return {
    maxBytes: parsePositiveInt(
      "RECEIPT_MAX_BYTES",
      process.env.RECEIPT_MAX_BYTES,
      RECEIPT_MAX_BYTES_DEFAULT,
    ),
    storage: receiptStorageFromProcess(),
    scanDispatcher: receiptScanDispatcherFromProcess(),
  };
}

/**
 * Dispatcher env parsing (receipt-scan-drafts T14, S13): Render free
 * tier runs ONE web service — `inline` processes the scan in-process
 * and therefore requires GEMINI_API_KEY at API boot (fail-fast, same
 * policy the worker applies); in `pgboss` mode the key stays
 * worker-only and the API must NOT require it. Fails closed on any
 * other value, like STORAGE_DRIVER.
 */
function receiptScanDispatcherFromProcess(): ReceiptScanDispatcherEnv {
  const mode = process.env.RECEIPT_SCAN_DISPATCHER ?? "pgboss";
  if (mode === "pgboss") {
    return { mode: "pgboss" };
  }
  if (mode === "inline") {
    return {
      mode: "inline",
      gemini: {
        apiKey: requiredEnv("GEMINI_API_KEY"),
        model: process.env.GEMINI_MODEL ?? GEMINI_DEFAULT_MODEL,
      },
    };
  }
  throw new Error(
    `RECEIPT_SCAN_DISPATCHER must be "inline" or "pgboss"; got ${JSON.stringify(mode)}`,
  );
}

/**
 * Builds the dispatcher for the parsed mode (receipt-scan-drafts T14,
 * S13). `inline` wires the EXACT same job deps the worker builds
 * (worker.ts) — shared scans repo, storage, category catalog and clock
 * instances — and reuses `handleReceiptScan` verbatim; nothing is
 * duplicated. The scan runs fire-and-forget: if the process dies
 * mid-scan the row stays `pending` and T12's retry is the recovery.
 */
function createReceiptScanDispatcher(
  config: ReceiptScanDispatcherEnv,
  context: { readonly databaseUrl: string } & Omit<
    ReceiptScanJobDeps,
    "scanner"
  >,
): ReceiptScanDispatcher & { close(): Promise<void> } {
  if (config.mode === "pgboss") {
    return new PgBossReceiptScanDispatcher(context.databaseUrl);
  }
  const deps: ReceiptScanJobDeps = {
    scans: context.scans,
    storage: context.storage,
    categories: context.categories,
    scanner:
      config.scanner ??
      new GeminiReceiptScanAdapter({
        apiKey: config.gemini.apiKey,
        model: config.gemini.model,
      }),
    clock: context.clock,
  };
  return new InlineReceiptScanDispatcher((job) =>
    handleReceiptScan(deps, job),
  );
}

/**
 * Storage-driver env parsing (receipt-scan-drafts T3+T4, D2) — shared by
 * the HTTP composition root and the standalone worker, which needs the
 * same driver to read quarantined bytes.
 */
export function receiptStorageFromProcess(): ReceiptStorageEnv {
  const driver = process.env.STORAGE_DRIVER ?? "local";
  if (driver === "local") {
    return {
      driver: "local",
      dir:
        process.env.RECEIPT_STORAGE_DIR ??
        defaultLocalReceiptDir(),
    };
  }
  if (driver === "s3") {
    return {
      driver: "s3",
      endpoint: requiredEnv("S3_ENDPOINT"),
      region: requiredEnv("S3_REGION"),
      bucket: requiredEnv("RECEIPT_S3_BUCKET"),
      accessKeyId: requiredEnv("S3_ACCESS_KEY_ID"),
      secretAccessKey: requiredEnv("S3_SECRET_ACCESS_KEY"),
    };
  }
  throw new Error(
    `STORAGE_DRIVER must be "local" or "s3"; got ${JSON.stringify(driver)}`,
  );
}

/** Builds the storage adapter for a parsed {@link ReceiptStorageEnv}. */
export function createReceiptStorage(
  config: ReceiptStorageEnv,
): LocalReceiptStorage | S3ReceiptStorage {
  return config.driver === "s3"
    ? new S3ReceiptStorage(config)
    : new LocalReceiptStorage(config.dir);
}

/**
 * Voice quarantine + dispatcher config (voice-drafts T1, S1+S5).
 * `VOICE_MAX_BYTES` mirrors RECEIPT_MAX_BYTES (default 5 MiB); the
 * storage driver/env is SHARED with receipts — `STORAGE_DRIVER`,
 * `RECEIPT_STORAGE_DIR` and the `S3_*`/`RECEIPT_S3_BUCKET` credentials
 * already cover both modules.
 */
/**
 * Insights narrator env (analytics-insights T5, S5): GEMINI_API_KEY
 * enables the Gemini narration adapter; its ABSENCE is the supported
 * template-fallback mode, not a boot error — unlike the voice/receipt
 * inline dispatchers this key is never required.
 */
function insightsFromProcess(): NonNullable<AppEnv["insights"]> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return {};
  }
  return {
    gemini: {
      apiKey,
      model: process.env.GEMINI_MODEL ?? GEMINI_DEFAULT_MODEL,
    },
  };
}

function voicesFromProcess(): AppEnv["voices"] {
  return {
    maxBytes: parsePositiveInt(
      "VOICE_MAX_BYTES",
      process.env.VOICE_MAX_BYTES,
      VOICE_MAX_BYTES_DEFAULT,
    ),
    draftDispatcher: voiceDraftDispatcherFromProcess(),
  };
}

/**
 * Dispatcher env parsing (voice-drafts T1, S5): `inline` is the
 * DEFAULT — the single-component deploy (Render free tier, no worker
 * service) must run the draft pipeline in-process, the same call
 * receipts made for RECEIPT_SCAN_DISPATCHER=inline — and the same
 * consequence (T2): `inline` requires GEMINI_API_KEY at API boot
 * (fail-fast); in `pgboss` mode the key stays worker-only and the API
 * must NOT require it. Fails closed on any other value, like
 * STORAGE_DRIVER.
 */
function voiceDraftDispatcherFromProcess(): VoiceDraftDispatcherEnv {
  const mode = process.env.VOICE_DISPATCHER ?? "inline";
  if (mode === "pgboss") {
    return { mode: "pgboss" };
  }
  if (mode === "inline") {
    // T2: inline runs the real LLM pipeline in-process — same fail-fast
    // policy receipts applies (GEMINI_API_KEY mandatory, model optional).
    return {
      mode: "inline",
      gemini: {
        apiKey: requiredEnv("GEMINI_API_KEY"),
        model: process.env.GEMINI_MODEL ?? GEMINI_DEFAULT_MODEL,
      },
    };
  }
  throw new Error(
    `VOICE_DISPATCHER must be "inline" or "pgboss"; got ${JSON.stringify(mode)}`,
  );
}

/**
 * Builds the dispatcher for the parsed mode (voice-drafts T2, S5).
 * `inline` wires the EXACT same job deps the worker builds (worker.ts)
 * — shared notes repo, storage, category catalog, workspace context
 * and clock instances — and reuses `handleVoiceDraft` verbatim. The
 * draft runs fire-and-forget: if the process dies mid-draft the row
 * stays `pending` and T3's retry is the recovery. `pgboss` enqueues on
 * the `voice-draft` queue the worker consumer drains.
 */
function createVoiceDraftDispatcher(
  config: VoiceDraftDispatcherEnv,
  context: { readonly databaseUrl: string } & Omit<
    VoiceDraftJobDeps,
    "processor"
  > & {
    /** T5 (S6): the revocation gate wrapping every dispatch path. */
    readonly consentGuard: VoiceDraftConsentGuard;
  },
): VoiceDraftDispatcher & { close(): Promise<void> } {
  if (config.mode === "pgboss") {
    // S6: gate at enqueue — a revoked uploader's note never reaches
    // the queue. The drain-side check lives in the worker, out of
    // this composition's reach.
    return new ConsentGatedVoiceDraftDispatcher(
      new PgBossVoiceDraftDispatcher(context.databaseUrl),
      context.consentGuard,
    );
  }
  const deps: VoiceDraftJobDeps = {
    notes: context.notes,
    storage: context.storage,
    categories: context.categories,
    processor:
      config.processor ??
      new GeminiVoiceDraftAdapter({
        apiKey: config.gemini.apiKey,
        model: config.gemini.model,
      }),
    workspaceContext: context.workspaceContext,
    clock: context.clock,
  };
  // S6: the inline runner re-checks consent at EXECUTION time — a
  // revoke between dispatch and the deferred run still stops the
  // send (docs/05 "detiene nuevos envíos inmediatamente").
  const inner = new InlineVoiceDraftDispatcher(async (job) => {
    if (
      await context.consentGuard.ensureDispatchable(
        job.voiceNoteId,
        job.workspaceId,
      )
    ) {
      await handleVoiceDraft(deps, job);
    }
  });
  return new ConsentGatedVoiceDraftDispatcher(inner, context.consentGuard);
}
