import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  Alert,
  Box,
  Skeleton,
  Typography,
  useMediaQuery,
} from "@mui/material";
import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { AccountsDialog } from "../ledger/AccountsDialog";
import {
  addCurrency,
  archiveAccount,
  archiveCategory,
  archiveCurrency,
  createAccount,
  createCategory,
  getWorkspace,
  listAccounts,
  listCategories,
  listCurrencies,
  listCurrencyCatalog,
  reviseAccount,
  reviseCategory,
  reviseCurrency,
  unarchiveAccount,
  updateWorkspace,
} from "../ledger/api";
import { CategoriesDialog } from "../ledger/CategoriesDialog";
import { CurrenciesDialog } from "../ledger/CurrenciesDialog";
import { errorMessage } from "../ledger/errors";
import { currencyExponentResolver } from "../ledger/format";
import { MOBILE_FAB_BOTTOM_CLEARANCE } from "../ledger/mobile-chrome";
import { MobileNav } from "../ledger/MobileNav";
import { NewMovementDialog } from "../ledger/NewMovementDialog";
import { createTransactionOrQueue } from "../ledger/offline/create-or-queue";
import { PreferencesDialog } from "../ledger/PreferencesDialog";
import {
  persistRailCollapsed,
  railCollapsedPreference,
  Sidebar,
  storedRailCollapsed,
} from "../ledger/Sidebar";
import { TicketsDialog } from "../ledger/TicketsDialog";
import { TopBar, type ManagementSection } from "../ledger/TopBar";
import type { TransactionFormValues } from "../ledger/TransactionForm";
import type {
  CreateAccountInput,
  CreateCategoryInput,
  ReviseAccountInput,
} from "../ledger/types";
import { navigateToMovements, navigateToReports, navigateToSavings } from "../reports/route";
import { ActionPlanSection, type ActionPlanAction } from "./ActionPlanSection";
import { buildDiagnosisCopy } from "./copy";
import { CriticalAlertHighlight } from "./CriticalAlertHighlight";
import {
  DiagnosisAlertsSection,
  ExpenseDistributionSection,
} from "./DistributionAlertsSection";
import { HeroSection } from "./HeroSection";
import { IndicatorGrid } from "./IndicatorGrid";
import type { DiagnosisAction } from "./model";
import { ProjectionSection } from "./ProjectionSection";
import {
  diagnosisPeriod,
  useDiagnosisViewModel,
} from "./use-diagnosis-view-model";

/** Desktop breakpoint shared with the ledger/reports artboards (S12-6). */
const DESKTOP_QUERY = "(min-width:960px)";
const AUTO_MINI_QUERY = "(min-width:960px) and (max-width:1179.98px)";

/**
 * Action navigation map (integration decision): evidence-backed plan
 * actions only ever link to existing real hash routes — debt review lands
 * on the movements panel and spending/charge review on the reports page.
 * No backend mutation or invented destination exists.
 */
const DIAGNOSIS_ACTION_HREFS: Readonly<
  Record<DiagnosisAction["kind"], string>
> = {
  debt_interest: "#/movimientos",
  avoidable_expense: "#/reports",
  recurring_fixed_charge: "#/reports",
  restaurant_delivery_ratio: "#/reports",
};

/**
 * financial-diagnosis T1 (S12) + T3–T7 integration — the real hash
 * route '#/salud' wired into the shared app chrome (Sidebar desktop,
 * TopBar, MobileNav mobile, movement + management dialogs), exactly
 * the reports/savings page pattern (reports-monthly S15/T16), now
 * composing the full dashboard: editorial hero with the weighted
 * score, the six indicators, the projection panel, the distribution
 * and alerts rail, and the full-width action plan. All copy arrives
 * localized from the i18n resources; every figure comes from the
 * view-model derivation over real endpoints — nothing is fabricated
 * (S15) and currencies are never consolidated (S2/INV-DIN-06).
 */
export function DiagnosisPage() {
  const { t, i18n } = useTranslation();
  const desktop = useMediaQuery(DESKTOP_QUERY);
  const autoMiniRail = useMediaQuery(AUTO_MINI_QUERY);
  const [railCollapsed, setRailCollapsed] = useState(storedRailCollapsed);
  const effectiveRailCollapsed =
    railCollapsedPreference() === null ? autoMiniRail : railCollapsed;
  const toggleRail = () => {
    const next = !effectiveRailCollapsed;
    persistRailCollapsed(next);
    setRailCollapsed(next);
  };

  const [movementOpen, setMovementOpen] = useState(false);
  const [management, setManagement] = useState<ManagementSection | null>(
    null,
  );

  const queryClient = useQueryClient();
  const workspaceQuery = useQuery({
    queryKey: ["workspace"],
    queryFn: getWorkspace,
  });
  const currenciesQuery = useQuery({
    queryKey: ["currencies"],
    queryFn: listCurrencies,
  });
  const categoriesQuery = useQuery({
    queryKey: ["categories"],
    queryFn: listCategories,
  });
  const accountsQuery = useQuery({
    queryKey: ["accounts"],
    queryFn: () => listAccounts({ includeArchived: true }),
  });
  const catalogQuery = useQuery({
    queryKey: ["currencies", "catalog"],
    queryFn: listCurrencyCatalog,
    enabled: management === "currencies",
  });

  const workspace = workspaceQuery.data;
  const currencies = currenciesQuery.data ?? [];
  const exponentOf = currencyExponentResolver(currencies);
  const currencyCodes = currencies
    .filter((c) => c.archivedAt === null)
    .map((c) => c.code);

  // --- Diagnosis data composition (T3–T7 integration) ----------------
  // Same currency-source pattern as the reports page: the workspace
  // catalog of active currencies, the workspace default, and a local
  // selection that never consolidates (S2/INV-DIN-06).
  const [selectedCurrency, setSelectedCurrency] = useState<string | null>(
    null,
  );
  const currency =
    selectedCurrency ??
    workspace?.defaultCurrency ??
    currencyCodes[0] ??
    "";
  const { year, month } = diagnosisPeriod(workspace?.timezone, new Date());
  const { viewModel, heroFacts } = useDiagnosisViewModel({
    currency,
    year,
    month,
  });
  const lifecycle = viewModel.lifecycle;
  // The hero control lists the active catalog; while it loads, the
  // current scope is the only honest option.
  const heroCurrencies =
    currencyCodes.length > 0
      ? currencyCodes
      : currency !== ""
        ? [currency]
        : [];
  const locale = i18n.language;
  const copy = useMemo(() => buildDiagnosisCopy(t), [t]);
  const planActions: readonly ActionPlanAction[] = viewModel.actions.map(
    (action) => ({ ...action, href: DIAGNOSIS_ACTION_HREFS[action.kind] }),
  );

  // T14 (S20): the critical highlight escalates to the full alerts
  // panel through a React ref with scrollIntoView + programmatic focus
  // — never fragment hash navigation, because the app already uses
  // hash routing. The panel root is focusable via tabIndex={-1} only.
  const alertsPanelRef = useRef<HTMLElement>(null);
  const reviewAlerts = () => {
    const panel = alertsPanelRef.current;
    if (!panel) return;
    panel.scrollIntoView({ block: "start" });
    panel.focus({ preventScroll: true });
  };

  const categories = categoriesQuery.data ?? [];
  const allAccounts = accountsQuery.data ?? [];
  const accounts = allAccounts.filter((a) => a.archivedAt === null);

  // --- Shared-chrome mutations (same wiring as ReportsPage/SavingsPage) ---

  // A new movement changes every input of the diagnosis: the reports
  // keys this page shares with the reports page, plus the insights
  // (forecast/optimize/anomalies) and savings reads behind the score.
  const invalidateAfterMovement = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["transactions"] }),
      queryClient.invalidateQueries({ queryKey: ["balance"] }),
      queryClient.invalidateQueries({ queryKey: ["categories"] }),
      queryClient.invalidateQueries({ queryKey: ["reports"] }),
      queryClient.invalidateQueries({ queryKey: ["insights"] }),
      queryClient.invalidateQueries({ queryKey: ["savings"] }),
    ]);

  const createMutation = useMutation({
    mutationFn: createTransactionOrQueue,
    onSuccess: async () => {
      await invalidateAfterMovement();
      setMovementOpen(false);
    },
  });

  const onSubmit = (values: TransactionFormValues) => {
    createMutation.mutate({ ...values, idempotencyKey: crypto.randomUUID() });
  };

  const createCategoryInline = async (input: CreateCategoryInput) => {
    const category = await createCategory(input);
    await queryClient.invalidateQueries({ queryKey: ["categories"] });
    return category;
  };

  const accountMutation = useMutation({
    mutationFn: async (
      action:
        | { kind: "create"; input: CreateAccountInput }
        | { kind: "revise"; id: string; input: ReviseAccountInput }
        | { kind: "archive"; id: string }
        | { kind: "unarchive"; id: string },
    ) => {
      if (action.kind === "create") return createAccount(action.input);
      if (action.kind === "revise")
        return reviseAccount(action.id, action.input);
      if (action.kind === "unarchive") return unarchiveAccount(action.id);
      return archiveAccount(action.id);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["accounts"] });
      await queryClient.invalidateQueries({ queryKey: ["balance"] });
    },
  });

  const categoryMutation = useMutation({
    mutationFn: async (
      action:
        | { kind: "create"; input: { label: string; nature: string } }
        | {
            kind: "revise";
            id: string;
            input: { label?: string; nature?: string };
          }
        | { kind: "archive"; id: string },
    ) => {
      if (action.kind === "create") return createCategory(action.input);
      if (action.kind === "revise")
        return reviseCategory(action.id, action.input);
      return archiveCategory(action.id);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["categories"] });
    },
  });

  const currencyMutation = useMutation({
    mutationFn: async (
      action:
        | { kind: "add"; code: string }
        | { kind: "revise"; id: string; code: string }
        | { kind: "archive"; id: string },
    ) => {
      if (action.kind === "add") return addCurrency({ code: action.code });
      if (action.kind === "revise")
        return reviseCurrency(action.id, { code: action.code });
      return archiveCurrency(action.id);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["currencies"] });
    },
  });

  const settingsMutation = useMutation({
    mutationFn: updateWorkspace,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["workspace"] });
    },
  });

  return (
    <Box sx={{ display: "flex", minHeight: "100vh", alignItems: "stretch" }}>
      {/* S11 skip-link: first focusable element of the page, revealed
          on keyboard focus, targeting the main diagnosis anchor. */}
      <Box
        component="a"
        href="#diagnosis-content"
        sx={{
          position: "fixed",
          left: 18,
          top: -64,
          zIndex: (theme) => theme.zIndex.tooltip + 1,
          bgcolor: "text.primary",
          color: "background.paper",
          px: 1.75,
          py: 1.25,
          borderRadius: "10px",
          fontWeight: 700,
          fontSize: 13,
          lineHeight: 1.2,
          textDecoration: "none",
          transition: "none",
          "&:focus, &:focus-visible": { top: 12 },
        }}
      >
        {t("diagnosis.skipLink")}
      </Box>
      {desktop ? (
        <Sidebar
          collapsed={effectiveRailCollapsed}
          onToggleCollapsed={toggleRail}
          onOpenManagement={setManagement}
          onNavigateList={navigateToMovements}
          onNavigateReports={navigateToReports}
          onNavigateSavings={navigateToSavings}
          active="diagnosis"
        />
      ) : null}

      <Box
        sx={{
          flex: 1,
          minWidth: 0,
          display: "flex",
          flexDirection: "column",
        }}
      >
        <TopBar
          crumbKey="nav.health"
          pendingCount={0}
          desktop={desktop}
          onNewMovement={() => setMovementOpen(true)}
          onOpenManagement={setManagement}
        />

        <Box
          sx={{
            px: { xs: 1.75, md: 2.75 },
            pt: { xs: 1.5, md: 2 },
            pb: { xs: 1.25, md: 1.75 },
            borderBottom: "1px solid",
            borderColor: "divider",
          }}
        >
          <Box sx={{ display: "flex", alignItems: "baseline", gap: 1.25 }}>
            <Typography
              component="h2"
              sx={{ fontSize: { xs: 13, md: 14 }, fontWeight: 750 }}
            >
              {t("diagnosis.title")}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {t("diagnosis.subtitle")}
            </Typography>
          </Box>
        </Box>

        <Box
          component="main"
          id="diagnosis-content"
          tabIndex={-1}
          aria-label={t("diagnosis.title")}
          sx={{
            px: { xs: 1.75, md: 2.75 },
            pt: { xs: 1.75, md: 2.25 },
            pb: {
              xs: MOBILE_FAB_BOTTOM_CLEARANCE,
              md: 7.5,
            },
            outline: "none",
            // S11: the artboard's reduced-motion rule, applied through
            // the MUI/CSS cascade to everything this page composes.
            "@media (prefers-reduced-motion: reduce)": {
              "&, & *, & *::before, & *::after": {
                transition: "none !important",
                animation: "none !important",
                scrollBehavior: "auto !important",
              },
            },
          }}
        >
          {lifecycle === "loading" ? (
            <Box
              role="status"
              aria-label={t("diagnosis.loading")}
              sx={{ display: "grid", gap: 2 }}
            >
              <Skeleton variant="rounded" height={220} />
              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: {
                    xs: "repeat(2, minmax(0, 1fr))",
                    md: "repeat(3, minmax(0, 1fr))",
                  },
                  gap: 1.5,
                }}
              >
                {Array.from({ length: 6 }, (_, index) => (
                  <Skeleton key={index} variant="rounded" height={120} />
                ))}
              </Box>
              <Skeleton variant="rounded" height={320} />
              <Skeleton variant="rounded" height={160} />
            </Box>
          ) : (
            <>
              {lifecycle === "error" ? (
                <Alert severity="error" sx={{ mb: 2 }}>
                  {t("diagnosis.errorBanner")}
                </Alert>
              ) : null}

              <HeroSection
                score={viewModel.score}
                currency={currency}
                currencies={heroCurrencies}
                onCurrencyChange={setSelectedCurrency}
                facts={heroFacts}
                locale={locale}
                copy={copy.hero}
              />

              {/* T14 (S9/S20): compact critical-alert escalation summary
                  immediately after the hero and before the indicators.
                  It renders nothing when no critical alert exists, and
                  the complete alerts stay in the detailed panel below. */}
              {viewModel.alerts.some((alert) => alert.severity === "critical") ? (
                <Box sx={{ mt: { xs: 1.5, md: 2 } }}>
                  <CriticalAlertHighlight
                    alerts={viewModel.alerts}
                    currency={currency}
                    locale={locale}
                    onReview={reviewAlerts}
                    copy={copy.criticalBanner}
                  />
                </Box>
              ) : null}

              <Box sx={{ mt: { xs: 1.5, md: 2 } }}>
                <IndicatorGrid
                  indicators={viewModel.indicators}
                  currency={currency}
                  locale={locale}
                  copy={copy.indicators}
                />
              </Box>

              {/* S11 layout: rail left + main right on desktop >980px
                  (DOM order keeps the projection first for reading
                  order), rail splits in two columns on tablet
                  621–980px, everything stacks on mobile ≤620px. */}
              <Box
                sx={{
                  display: "grid",
                  gap: { xs: 1.5, md: 2 },
                  mt: { xs: 1.5, md: 2 },
                  alignItems: "start",
                  "@media (min-width: 981px)": {
                    gridTemplateColumns:
                      "minmax(330px, 0.88fr) minmax(0, 1.12fr)",
                  },
                }}
              >
                <Box
                  sx={{
                    minWidth: 0,
                    "@media (min-width: 981px)": { gridColumn: 2 },
                  }}
                >
                  <ProjectionSection
                    lifecycle={lifecycle}
                    balance={viewModel.balance}
                    cashFlowDrivers={viewModel.cashFlowDrivers}
                    scenarios={viewModel.scenarios}
                    currency={currency}
                    locale={locale}
                    copy={copy.projection}
                  />
                </Box>
                <Box
                  sx={{
                    display: "grid",
                    gap: { xs: 1.5, md: 2 },
                    alignContent: "start",
                    alignItems: "start",
                    minWidth: 0,
                    "@media (min-width: 621px) and (max-width: 980.98px)": {
                      gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                    },
                    "@media (min-width: 981px)": {
                      gridColumn: 1,
                      gridRow: 1,
                    },
                  }}
                >
                  <ExpenseDistributionSection
                    distribution={viewModel.distribution}
                    currency={currency}
                    locale={locale}
                    copy={copy.distribution}
                  />
                  <DiagnosisAlertsSection
                    ref={alertsPanelRef}
                    alerts={viewModel.alerts}
                    currency={currency}
                    locale={locale}
                    copy={copy.alerts}
                  />
                </Box>
              </Box>

              {/* S10: the sequenced plan is full-width, outside the
                  two-column dashboard grid. */}
              <Box sx={{ mt: { xs: 1.5, md: 2 } }}>
                <ActionPlanSection
                  actions={planActions}
                  currency={currency}
                  locale={locale}
                  copy={copy.plan}
                />
              </Box>
            </>
          )}
        </Box>
      </Box>

      {desktop ? null : (
        <MobileNav
          onNavigateList={navigateToMovements}
          onNavigateReports={navigateToReports}
          onNavigateSavings={navigateToSavings}
          onNewMovement={() => setMovementOpen(true)}
          active="diagnosis"
        />
      )}

      {/* Shared chrome (reports-monthly S15/T16 pattern): the same
          movement and management dialogs the ledger, reports and
          savings pages own. */}
      <NewMovementDialog
        open={movementOpen}
        categories={categories}
        accounts={accounts}
        defaultCurrency={workspace?.defaultCurrency ?? "PEN"}
        currencies={currencyCodes}
        timezone={workspace?.timezone}
        exponentOf={exponentOf}
        submitting={createMutation.isPending}
        error={
          createMutation.error ? errorMessage(createMutation.error, t) : null
        }
        onClose={() => setMovementOpen(false)}
        onSubmit={onSubmit}
        onCreateCategory={createCategoryInline}
        onReceiptConfirmed={() => {
          void invalidateAfterMovement().then(() => setMovementOpen(false));
        }}
        onVoiceConfirmed={() => {
          void invalidateAfterMovement().then(() => setMovementOpen(false));
        }}
      />
      <AccountsDialog
        open={management === "accounts"}
        accounts={allAccounts}
        currencies={
          currencyCodes.length
            ? currencyCodes
            : [workspace?.defaultCurrency ?? "PEN"]
        }
        submitting={accountMutation.isPending}
        error={
          accountMutation.error ? errorMessage(accountMutation.error, t) : null
        }
        onClose={() => setManagement(null)}
        onCreate={(input) =>
          accountMutation.mutate({ kind: "create", input })
        }
        onRevise={(id, input) =>
          accountMutation.mutate({ kind: "revise", id, input })
        }
        onArchive={(id) => accountMutation.mutate({ kind: "archive", id })}
        onUnarchive={(id) =>
          accountMutation.mutate({ kind: "unarchive", id })
        }
      />
      <CategoriesDialog
        open={management === "categories"}
        categories={categories}
        submitting={categoryMutation.isPending}
        error={
          categoryMutation.error
            ? errorMessage(categoryMutation.error, t)
            : null
        }
        onClose={() => setManagement(null)}
        onCreate={(input) =>
          categoryMutation.mutate({ kind: "create", input })
        }
        onRevise={(id, input) =>
          categoryMutation.mutate({ kind: "revise", id, input })
        }
        onArchive={(id) => categoryMutation.mutate({ kind: "archive", id })}
      />
      <CurrenciesDialog
        open={management === "currencies"}
        currencies={currencies}
        catalog={catalogQuery.data ?? []}
        submitting={currencyMutation.isPending}
        error={
          currencyMutation.error
            ? errorMessage(currencyMutation.error, t)
            : null
        }
        loadError={(() => {
          const queryError =
            currenciesQuery.error ??
            (management === "currencies" ? catalogQuery.error : null);
          return queryError ? errorMessage(queryError, t) : null;
        })()}
        onClose={() => setManagement(null)}
        onAdd={(code) => currencyMutation.mutate({ kind: "add", code })}
        onRevise={(id, input) =>
          currencyMutation.mutate({ kind: "revise", id, code: input.code })
        }
        onArchive={(id) => currencyMutation.mutate({ kind: "archive", id })}
      />
      <TicketsDialog
        open={management === "tickets"}
        onClose={() => setManagement(null)}
      />
      <PreferencesDialog
        open={management === "preferences"}
        workspace={workspace}
        currencies={currencyCodes}
        submitting={settingsMutation.isPending}
        error={
          settingsMutation.error
            ? errorMessage(settingsMutation.error, t)
            : null
        }
        onClose={() => setManagement(null)}
        onPatch={(patch) => settingsMutation.mutate(patch)}
      />
    </Box>
  );
}
