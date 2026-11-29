import { useQuery } from "@tanstack/react-query";
import {
  Alert,
  Box,
  Button,
  Chip,
  Paper,
  Skeleton,
  Typography,
  useMediaQuery,
  useTheme,
} from "@mui/material";
import { alpha } from "@mui/material/styles";
import { useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { CurrencyScopeControl } from "../analysis/CurrencyScopeControl";
import { buildDiagnosisCopy } from "../diagnosis/copy";
import {
  buildDiagnosisAlertDetailArgs,
  ExpenseDistributionSection,
} from "../diagnosis/DistributionAlertsSection";
import { ActionPlanSection, type ActionPlanAction } from "../diagnosis/ActionPlanSection";
import type {
  DiagnosisAlert,
  DiagnosisAlertSeverity,
  DiagnosisScenario,
  DiagnosisViewModel,
} from "../diagnosis/model";
import {
  diagnosisPeriod,
  useDiagnosisViewModel,
} from "../diagnosis/use-diagnosis-view-model";
import {
  getWorkspace,
  listAccounts,
  listCategories,
  listCurrencies,
  listTransactions,
} from "../ledger/api";
import { formatBusinessDate } from "../ledger/format";
import { MobileNav } from "../ledger/MobileNav";
import { TopBar } from "../ledger/TopBar";
import {
  persistRailCollapsed,
  railCollapsedPreference,
  Sidebar,
  storedRailCollapsed,
} from "../ledger/Sidebar";
import type { TransactionView } from "../ledger/types";
import { formatReportAmount } from "../reports/format";
import {
  navigateToDiagnosis,
  navigateToReports,
  navigateToSavings,
} from "../reports/route";

/** The artboard desktop breakpoint (panel-summary S9). */
const DESKTOP_QUERY = "(min-width:1024px)";
const AUTO_MINI_QUERY = "(min-width:1024px) and (max-width:1179.98px)";
const PANEL_ACTION_LIMIT = 3;
const RECENT_MOVEMENTS_LIMIT = 5;
const PANEL_CURRENCY_STORAGE_KEY = "tfm.panel.currency";

function readStoredPanelCurrency(): string | null {
  try {
    return window.sessionStorage.getItem(PANEL_CURRENCY_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStoredPanelCurrency(currency: string): void {
  try {
    window.sessionStorage.setItem(PANEL_CURRENCY_STORAGE_KEY, currency);
  } catch {
    // Storage is a convenience only; the in-memory selection still works.
  }
}

function money(
  amount: string | null,
  currency: string,
  locale: string,
  signed = false,
): string {
  if (amount === null) return "—";
  const formatted = formatReportAmount(amount, currency, locale);
  return signed && !amount.startsWith("-") ? `+${formatted}` : formatted;
}

function severityColor(severity: DiagnosisAlertSeverity): string {
  if (severity === "critical") return "#b3261e";
  if (severity === "attention") return "#9a6200";
  return "#3855a3";
}

function severitySurface(severity: DiagnosisAlertSeverity, dark: boolean): string {
  const color = severityColor(severity);
  if (!dark) {
    if (severity === "critical") return "#fdecea";
    if (severity === "attention") return "#fff4d6";
    return "#eef2ff";
  }
  return alpha(color, 0.16);
}

function SectionHead({
  title,
  hint,
  tag,
}: {
  readonly title: string;
  readonly hint?: string | undefined;
  readonly tag?: string | undefined;
}) {
  return (
    <Box
      sx={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "flex-start",
        gap: 1.5,
        mb: 1.5,
      }}
    >
      <Box sx={{ minWidth: 0 }}>
        <Typography component="h2" sx={{ fontSize: { xs: 14, md: 16 }, fontWeight: 800 }}>
          {title}
        </Typography>
        {hint ? (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.35, fontSize: { xs: 11, md: 12 } }}>
            {hint}
          </Typography>
        ) : null}
      </Box>
      {tag ? <Chip size="small" color="primary" variant="outlined" label={tag} /> : null}
    </Box>
  );
}

function ScoreRing({ score, label }: { readonly score: number | null; readonly label: string }) {
  const radius = 48;
  const circumference = 2 * Math.PI * radius;
  const progress = score === null ? 0 : Math.max(0, Math.min(100, score)) / 100;
  return (
    <Box
      component="svg"
      viewBox="0 0 120 120"
      role="img"
      aria-label={label}
      sx={{ width: { xs: 92, md: 122 }, height: { xs: 92, md: 122 }, flex: "0 0 auto" }}
    >
      <circle cx="60" cy="60" r={radius} fill="none" stroke="#e6e1f4" strokeWidth="11" />
      <circle
        cx="60"
        cy="60"
        r={radius}
        fill="none"
        stroke="#7c3aed"
        strokeWidth="11"
        strokeLinecap="round"
        strokeDasharray={`${circumference * progress} ${circumference}`}
        transform="rotate(-90 60 60)"
      />
      <text x="60" y="59" textAnchor="middle" fill="currentColor" fontSize="28" fontWeight="900">
        {score ?? "—"}
      </text>
      <text x="60" y="77" textAnchor="middle" fill="#5d6472" fontSize="10" fontWeight="700">
        / 100
      </text>
    </Box>
  );
}

function ExecutiveHero({
  viewModel,
  currency,
  locale,
  currencyControl,
}: {
  readonly viewModel: DiagnosisViewModel;
  readonly currency: string;
  readonly locale: string;
  readonly currencyControl: ReactNode;
}) {
  const { t } = useTranslation();
  const score = viewModel.score.value;
  const liquidity = viewModel.indicators.liquidity.value;
  const insufficient = viewModel.score.availability === "insufficient";
  const facts = [
    {
      label: t("panel.hero.netFlow"),
      value: money(viewModel.monthly.netFlow, currency, locale, true),
      tone: viewModel.monthly.netFlow?.startsWith("-") ? "error.main" : "success.main",
    },
    {
      label: t("panel.hero.liquidity"),
      value: liquidity === null ? t("panel.hero.unavailable") : `${liquidity} ${t("panel.hero.liquidityUnit")}`,
      tone: liquidity !== null && Number(liquidity) < 3 ? "warning.main" : "success.main",
    },
    {
      label: t("panel.hero.alertsActive"),
      value: String(viewModel.alerts.length),
      tone: "text.primary",
    },
  ];
  return (
    <Paper
      component="section"
      variant="outlined"
      aria-label={t("panel.hero.title")}
      sx={{
        borderRadius: { xs: "18px", md: "24px" },
        p: { xs: 2, md: 3 },
        display: "grid",
        gridTemplateColumns: { xs: "1fr", md: "minmax(0,1fr) auto" },
        gap: { xs: 2, md: 3 },
        alignItems: "center",
        boxShadow: "0 20px 50px -30px rgb(76 29 149 / 0.28)",
      }}
    >
      {/* Artboard order: thesis, score, then the full-width fact strip. */}
      <Box sx={{ minWidth: 0 }}>
        <Box sx={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", flexWrap: "wrap", gap: 1.25 }}>
          <Typography color="primary" sx={{ fontSize: 11, letterSpacing: "0.09em", textTransform: "uppercase", fontWeight: 850 }}>
            {t("panel.hero.eyebrow")}
          </Typography>
          {currencyControl}
        </Box>
        <Typography component="h1" sx={{ mt: 0.75, fontSize: { xs: 23, md: 29 }, lineHeight: 1.15, letterSpacing: "-0.02em", fontWeight: 850 }}>
          {insufficient ? t("panel.hero.insufficientTitle") : t("panel.hero.title")}
        </Typography>
        <Typography color="text.secondary" sx={{ mt: 0.75, maxWidth: 680, fontSize: { xs: 13, md: 14.5 } }}>
          {insufficient ? t("panel.hero.insufficientBody") : t("panel.hero.lede")}
        </Typography>
        {currency !== "" ? (
          <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 0.75, fontWeight: 700 }}>
            {t("panel.hero.currencyScope", { currency })}
          </Typography>
        ) : null}
      </Box>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1.75 }}>
        <ScoreRing score={score} label={t("panel.hero.scoreCaption")} />
        <Box>
          <Typography sx={{ fontWeight: 800 }}>{t("panel.hero.scoreCaption")}</Typography>
          <Typography variant="body2" color="text.secondary">
            {score === null ? t("panel.hero.scoreUnavailable") : `${score}/100`}
          </Typography>
        </Box>
      </Box>
      <Box
        aria-label={t("panel.hero.title")}
        sx={{
          gridColumn: { md: "1 / -1" },
          display: "grid",
          gridTemplateColumns: { xs: "repeat(3, minmax(0,1fr))" },
          gap: 1,
        }}
      >
        {facts.map((fact) => (
          <Box key={fact.label} sx={{ border: "1px solid", borderColor: "divider", borderRadius: "14px", p: { xs: 1, md: 1.25 }, minWidth: 0 }}>
            <Typography component="span" color="text.secondary" sx={{ display: "block", fontSize: { xs: 9, md: 10 }, textTransform: "uppercase", letterSpacing: "0.05em", fontWeight: 800 }}>
              {fact.label}
            </Typography>
            <Typography component="strong" sx={{ display: "block", mt: 0.4, color: fact.tone, fontSize: { xs: 13, md: 18 }, lineHeight: 1.2, fontVariantNumeric: "tabular-nums", overflowWrap: "anywhere" }}>
              {fact.value}
            </Typography>
          </Box>
        ))}
      </Box>
    </Paper>
  );
}

function AttentionSection({
  alerts,
  currency,
  locale,
}: {
  readonly alerts: readonly DiagnosisAlert[];
  readonly currency: string;
  readonly locale: string;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const dark = theme.palette.mode === "dark";
  const copy = useMemo(() => buildDiagnosisCopy(t).alerts, [t]);
  const visible = alerts.slice(0, PANEL_ACTION_LIMIT);
  const severityLabels: Record<DiagnosisAlertSeverity, string> = {
    critical: t("panel.attention.critical"),
    attention: t("panel.attention.attention"),
    opportunity: t("panel.attention.opportunity"),
  };
  return (
    <Paper component="section" variant="outlined" aria-label={t("panel.attention.title")} sx={{ borderRadius: "20px", p: { xs: 1.75, md: 2.25 } }}>
      <SectionHead title={t("panel.attention.title")} hint={t("panel.attention.hint")} tag={visible.length > 0 ? String(visible.length) : undefined} />
      {visible.length === 0 ? (
        <Box>
          <Typography sx={{ fontWeight: 750 }}>{t("panel.attention.emptyTitle")}</Typography>
          <Typography variant="body2" color="text.secondary">{t("panel.attention.emptyBody")}</Typography>
        </Box>
      ) : (
        <Box sx={{ display: "grid", gap: 1.25 }}>
          {visible.map((item) => {
            const label = item.source === "indicator"
              ? copy.indicatorLabels[item.type] ?? item.label
              : item.label;
            const detail = copy.detailText(buildDiagnosisAlertDetailArgs(item, currency, locale));
            return (
              <Box
                key={item.id}
                component="article"
                sx={{
                  display: "grid",
                  gridTemplateColumns: "34px minmax(0,1fr)",
                  gap: 1.25,
                  p: 1.35,
                  borderRadius: "16px",
                  border: "1px solid",
                  borderColor: alpha(severityColor(item.severity), 0.24),
                  bgcolor: severitySurface(item.severity, dark),
                }}
              >
                <Box sx={{ width: 34, height: 34, borderRadius: "11px", display: "grid", placeItems: "center", color: severityColor(item.severity), bgcolor: alpha(severityColor(item.severity), dark ? 0.22 : 0.14), fontWeight: 900 }}>
                  {item.severity === "critical" ? "!" : item.severity === "attention" ? "▲" : "i"}
                </Box>
                <Box sx={{ minWidth: 0 }}>
                  <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 0.8 }}>
                    <Chip size="small" label={severityLabels[item.severity]} sx={{ bgcolor: alpha(severityColor(item.severity), 0.14), color: severityColor(item.severity), fontWeight: 850, fontSize: 10 }} />
                    <Typography component="h3" sx={{ fontSize: 13, fontWeight: 800 }}>{label}</Typography>
                  </Box>
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 0.55, fontSize: 12 }}>
                    {detail}
                  </Typography>
                  <Button component="a" href="#/salud" size="small" variant="contained" sx={{ mt: 1, bgcolor: severityColor(item.severity), fontSize: 12 }}>
                    {t("panel.attention.reviewHealth")}
                  </Button>
                </Box>
              </Box>
            );
          })}
        </Box>
      )}
    </Paper>
  );
}

function scenarioCoordinates(
  scenario: DiagnosisScenario,
  currentBalance: string,
  bounds: { readonly min: number; readonly max: number },
): readonly { readonly x: number; readonly y: number }[] {
  const values = [Number(currentBalance), ...scenario.points.map((point) => Number(point.balance))];
  const usable = values.every(Number.isFinite);
  if (!usable || bounds.max <= bounds.min) return [];
  const width = 290;
  const left = 34;
  const top = 26;
  const height = 102;
  const step = width / Math.max(1, values.length - 1);
  return values.map((value, index) => ({
    x: left + index * step,
    y: top + (1 - (value - bounds.min) / (bounds.max - bounds.min)) * height,
  }));
}

function scenarioPointPath(points: readonly { readonly x: number; readonly y: number }[]): string {
  return points
    .map((point, index) => `${index === 0 ? "M" : "L"}${point.x.toFixed(1)} ${point.y.toFixed(1)}`)
    .join(" ");
}

function ScenarioMini({
  scenarios,
  balance,
  currency,
  locale,
}: {
  readonly scenarios: DiagnosisViewModel["scenarios"];
  readonly balance: DiagnosisViewModel["balance"];
  readonly currency: string;
  readonly locale: string;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const dark = theme.palette.mode === "dark";
  const plotSurface = dark ? alpha("#7c3aed", 0.18) : "#f5f0ff";
  const gridStroke = dark ? alpha("#ffffff", 0.12) : "#edf0f4";
  const svgText = dark ? "#eef0f8" : "#1b1533";
  const svgMuted = dark ? "#b4bacb" : "#5d6472";
  const available = scenarios.availability === "available" && balance.amount !== null && scenarios.items.length > 0;
  const labels = {
    optimal: t("panel.scenarios.optimal"),
    medium: t("panel.scenarios.medium"),
    bad: t("panel.scenarios.bad"),
  } as const;
  const colors = { optimal: "#0d7a4c", medium: "#f0ab45", bad: "#b3261e" } as const;
  const allValues = available
    ? [Number(balance.amount), ...scenarios.items.flatMap((scenario) => scenario.points.map((point) => Number(point.balance)))]
    : [];
  const min = Math.min(...allValues);
  const max = Math.max(...allValues);
  const padding = Math.max((max - min) * 0.08, 1);
  const bounds = { min: min - padding, max: max + padding };
  return (
    <Paper component="section" variant="outlined" aria-label={t("panel.scenarios.title")} sx={{ borderRadius: "20px", p: { xs: 1.75, md: 2.25 } }}>
      <SectionHead title={t("panel.scenarios.title")} hint={t("panel.scenarios.hint")} tag={t("panel.scenarios.tag")} />
      {available ? (
        <>
          <Box component="svg" viewBox="0 0 340 170" role="img" aria-label={t("panel.scenarios.title")} sx={{ width: "100%", height: "auto", display: "block" }}>
            <rect x="170" y="10" width="158" height="132" rx="10" fill={plotSurface} />
            <text x="182" y="28" fontSize="10" fill={svgMuted}>{t("panel.scenarios.tag")}</text>
            {[38, 68, 98, 128].map((y) => <line key={y} x1="26" y1={y} x2="328" y2={y} stroke={gridStroke} />)}
            {scenarios.items.map((scenario) => {
              const points = scenarioCoordinates(scenario, balance.amount ?? "0", bounds);
              return (
                <path
                  key={scenario.key}
                  d={scenarioPointPath(points)}
                  fill="none"
                  stroke={colors[scenario.key]}
                  strokeWidth="2.7"
                  strokeLinecap="round"
                  strokeDasharray="6 5"
                />
              );
            })}
            {(() => {
              const first = scenarios.items[0];
              const start = first ? scenarioCoordinates(first, balance.amount ?? "0", bounds)[0] : undefined;
              return start ? <circle cx={start.x} cy={start.y} r="4" fill="#7c3aed" /> : null;
            })()}
            {scenarios.items.map((scenario, index) => (
              <text key={scenario.key} x="328" y={50 + index * 26} textAnchor="end" fontSize="10" fontWeight="800" fill={svgText}>
                {money(scenario.finalBalance, currency, locale)}
              </text>
            ))}
            <text x="34" y="156" fontSize="9.5" fill={svgMuted}>{t("panel.scenarios.realBalance")}</text>
            <text x="328" y="156" textAnchor="end" fontSize="9.5" fill={svgMuted}>+30</text>
          </Box>
          <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75, mt: 1 }}>
            {scenarios.items.map((scenario) => (
              <Chip
                key={scenario.key}
                size="small"
                label={`${labels[scenario.key]} · ${money(scenario.finalBalance, currency, locale)}`}
                sx={{ color: colors[scenario.key], bgcolor: alpha(colors[scenario.key], 0.1), fontWeight: 800 }}
              />
            ))}
          </Box>
          <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1 }}>
            {t("panel.scenarios.disclaimer")}
          </Typography>
        </>
      ) : (
        <Box>
          <Typography sx={{ fontWeight: 750 }}>{t("panel.scenarios.unavailableTitle")}</Typography>
          <Typography variant="body2" color="text.secondary">{t("panel.scenarios.unavailableBody")}</Typography>
        </Box>
      )}
    </Paper>
  );
}

function movementTone(type: TransactionView["type"]): string {
  if (type === "income") return "#0d7a4c";
  if (type === "expense") return "#b3261e";
  return "#7c6bad";
}

function MovementsPreview({ currency, locale }: { readonly currency: string; readonly locale: string }) {
  const { t } = useTranslation();
  const transactionsQuery = useQuery({
    queryKey: ["panel", "recent-transactions", currency],
    queryFn: () => listTransactions({ currency, limit: RECENT_MOVEMENTS_LIMIT }),
    enabled: currency !== "",
  });
  const accountsQuery = useQuery({ queryKey: ["accounts"], queryFn: () => listAccounts({ includeArchived: true }) });
  const categoriesQuery = useQuery({ queryKey: ["categories"], queryFn: listCategories });
  const accounts = new Map((accountsQuery.data ?? []).map((account) => [account.id, account.name]));
  const categories = new Map((categoriesQuery.data ?? []).map((category) => [category.id, category.label]));
  // panel-summary verification B2 (S5/S13): the executive preview is a
  // current-position sample, so voided ledger history never appears as a
  // normal signed movement. The operational register remains the place
  // where voided rows stay visible for auditability.
  const rows = (transactionsQuery.data ?? [])
    .filter((row) => row.status === "confirmed")
    .slice(0, RECENT_MOVEMENTS_LIMIT);
  return (
    <Paper component="section" variant="outlined" aria-label={t("panel.movements.title")} sx={{ borderRadius: "20px", p: { xs: 1.75, md: 2.25 } }}>
      <SectionHead title={t("panel.movements.title")} hint={t("panel.movements.hint")} tag={t("panel.movements.previewTag")} />
      {transactionsQuery.isLoading ? (
        <Box role="status" sx={{ display: "grid", gap: 1 }}>
          <Skeleton variant="rounded" height={46} />
          <Skeleton variant="rounded" height={46} />
          <Skeleton variant="rounded" height={46} />
        </Box>
      ) : transactionsQuery.isError ? (
        <Alert severity="error">{t("panel.movements.error")}</Alert>
      ) : rows.length === 0 ? (
        <Typography variant="body2" color="text.secondary">{t("panel.movements.empty")}</Typography>
      ) : (
        <Box component="ul" sx={{ listStyle: "none", m: 0, p: 0, display: "grid", gap: 0.9 }}>
          {rows.map((row) => {
            const typeLabel = t(`panel.movements.${row.type}`);
            const sign = row.type === "income" ? "+" : row.type === "expense" ? "−" : "";
            return (
              <Box key={row.id} component="li" sx={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", gap: 1, alignItems: "center", p: 1.1, border: "1px solid", borderColor: "divider", borderRadius: "14px" }}>
                <Box sx={{ minWidth: 0 }}>
                  <Typography sx={{ fontSize: 13, fontWeight: 750, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {row.concept}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {formatBusinessDate(row.businessDate, locale)} · {accounts.get(row.accountId ?? "") ?? t("panel.movements.unknownAccount")} · {categories.get(row.categoryId ?? "") ?? t("panel.movements.uncategorized")}
                  </Typography>
                </Box>
                <Box sx={{ textAlign: "right" }}>
                  <Typography sx={{ color: movementTone(row.type), fontWeight: 850, fontSize: 13, fontVariantNumeric: "tabular-nums" }}>
                    {sign}{formatReportAmount(row.amount, row.currency, locale)}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">{typeLabel}</Typography>
                </Box>
              </Box>
            );
          })}
        </Box>
      )}
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1.25, mt: 1.5, pt: 1.5, borderTop: "1px dashed", borderColor: "divider" }}>
        <Typography variant="caption" color="text.secondary" sx={{ flex: 1, minWidth: 180 }}>
          {t("panel.movements.note")}
        </Typography>
        <Button component="a" href="#/movimientos" variant="outlined" size="small">
          {t("panel.movements.viewAll")}
        </Button>
      </Box>
    </Paper>
  );
}

function DiagnosisCta() {
  const { t } = useTranslation();
  return (
    <Paper
      component="section"
      aria-labelledby="panel-cta-title"
      sx={{
        borderRadius: "24px",
        p: { xs: 2, md: 3 },
        display: "grid",
        gridTemplateColumns: { xs: "1fr", md: "minmax(0,1fr) auto" },
        alignItems: "center",
        gap: 1.5,
        color: "#fff",
        background: "linear-gradient(135deg,#4c1d95 0%,#7c3aed 55%,#9333ea 100%)",
        boxShadow: "0 18px 40px -18px rgb(76 29 149 / 0.6)",
      }}
    >
      <Box>
        <Typography component="h2" id="panel-cta-title" sx={{ fontSize: { xs: 17, md: 19 }, fontWeight: 850 }}>
          {t("panel.cta.title")}
        </Typography>
        <Typography sx={{ mt: 0.6, color: "rgb(255 255 255 / 0.82)", fontSize: { xs: 12.5, md: 13.5 }, maxWidth: 680 }}>
          {t("panel.cta.body")}
        </Typography>
      </Box>
      <Button component="a" href="#/salud" variant="contained" sx={{ bgcolor: "#fff", color: "#4c1d95", fontWeight: 850, "&:hover": { bgcolor: "#f4f0ff" } }}>
        {t("panel.cta.action")}
      </Button>
    </Paper>
  );
}

/**
 * panel-summary T2–T5: the executive home. It deliberately reuses the
 * diagnosis derivation and horizontal-distribution/action-plan
 * components instead of duplicating financial rules, while its own
 * sections compress them into the executive-summary shape of the
 * artboard. The full operational ledger remains at '#/movimientos'.
 */
export function PanelPage() {
  const { t, i18n } = useTranslation();
  const desktop = useMediaQuery(DESKTOP_QUERY);
  const autoMiniRail = useMediaQuery(AUTO_MINI_QUERY);
  const [railCollapsed, setRailCollapsed] = useState(storedRailCollapsed);
  const effectiveRailCollapsed = railCollapsedPreference() === null ? autoMiniRail : railCollapsed;
  const toggleRail = () => {
    const next = !effectiveRailCollapsed;
    persistRailCollapsed(next);
    setRailCollapsed(next);
  };

  const workspaceQuery = useQuery({ queryKey: ["workspace"], queryFn: getWorkspace });
  const currenciesQuery = useQuery({ queryKey: ["currencies"], queryFn: listCurrencies });
  const workspace = workspaceQuery.data;
  const locale = i18n.language;
  const activeCurrencies = useMemo(
    () => (currenciesQuery.data ?? []).filter((item) => item.archivedAt === null),
    [currenciesQuery.data],
  );
  const currencyCodes = activeCurrencies.map((item) => item.code);
  const [selectedCurrency, setSelectedCurrency] = useState<string | null>(readStoredPanelCurrency);
  const workspaceDefaultCurrency = workspace?.defaultCurrency;
  // A missing catalog must not disable every query forever: the
  // workspace default remains the only honest scope when the catalog
  // cannot prove alternatives. Once a non-empty catalog arrives, only
  // active codes are selectable and an archived/default-missing code is
  // never chosen merely because workspace metadata still names it.
  const catalogUnavailable = currenciesQuery.isError
    || (currenciesQuery.data !== undefined && currencyCodes.length === 0);
  const defaultCurrency = workspaceDefaultCurrency !== undefined
    && (catalogUnavailable || currencyCodes.includes(workspaceDefaultCurrency))
    ? workspaceDefaultCurrency
    : currencyCodes[0] ?? "";
  // sessionStorage is only a convenience scope memory. A code that left
  // the active catalog is ignored rather than silently queried (S15).
  const currency = selectedCurrency !== null && currencyCodes.includes(selectedCurrency)
    ? selectedCurrency
    : defaultCurrency;
  const chooseCurrency = (next: string) => {
    setSelectedCurrency(next);
    writeStoredPanelCurrency(next);
  };
  const currencyNames = useMemo(
    () => Object.fromEntries(activeCurrencies.map((item) => [
      item.code,
      locale.startsWith("es") ? item.nameEs : item.nameEn,
    ])),
    [activeCurrencies, locale],
  );
  const selectorCurrencies = currencyCodes.length > 0
    ? currencyCodes
    : currency !== ""
      ? [currency]
      : [];
  const { year, month } = diagnosisPeriod(workspace?.timezone, new Date());
  const { viewModel } = useDiagnosisViewModel({ currency, year, month });
  const diagnosisCopy = useMemo(() => buildDiagnosisCopy(t), [t]);
  const planActions: readonly ActionPlanAction[] = viewModel.actions.slice(0, PANEL_ACTION_LIMIT).map((action) => ({
    ...action,
    href: action.kind === "debt_interest" ? "#/movimientos" : "#/reports",
  }));
  const planCopy = {
    ...diagnosisCopy.plan,
    title: t("panel.plan.title"),
    hint: t("panel.plan.hint"),
  };
  const lifecycle = viewModel.lifecycle;
  const currencyControl = currency === "" ? null : (
    <CurrencyScopeControl
      currency={currency}
      currencies={selectorCurrencies}
      defaultCurrency={workspace?.defaultCurrency}
      currencyNames={currencyNames}
      defaultBadge={t("panel.currencyDefaultBadge")}
      presentation="analysis-scope"
      label={t("panel.currencySelectorLabel")}
      onCurrencyChange={chooseCurrency}
    />
  );

  return (
    <Box sx={{ display: "flex", minHeight: "100vh", alignItems: "stretch" }}>
      <Box
        component="a"
        href="#panel-content"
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
          textDecoration: "none",
          "&:focus, &:focus-visible": { top: 12 },
        }}
      >
        {t("panel.skipLink")}
      </Box>
      {desktop ? (
        <Sidebar
          collapsed={effectiveRailCollapsed}
          onToggleCollapsed={toggleRail}
          onNavigateReports={navigateToReports}
          onNavigateSavings={navigateToSavings}
          active="panel"
        />
      ) : null}

      <Box sx={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
        <TopBar crumbKey="nav.panel" pendingCount={0} desktop={desktop} />

        <Box
          component="main"
          id="panel-content"
          tabIndex={-1}
          aria-label={t("panel.title")}
          sx={{
            px: { xs: 1.75, md: 2.75 },
            pt: { xs: 1.75, md: 2.25 },
            pb: { xs: "calc(58px + env(safe-area-inset-bottom, 0px) + 34px)", md: 7.5 },
            outline: "none",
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
            <Box role="status" aria-label={t("panel.loading")} sx={{ display: "grid", gap: 2 }}>
              <Skeleton variant="rounded" height={220} />
              <Skeleton variant="rounded" height={170} />
              <Skeleton variant="rounded" height={260} />
            </Box>
          ) : (
            <>
              {lifecycle === "error" ? <Alert severity="error" sx={{ mb: 2 }}>{t("panel.errorBanner")}</Alert> : null}
              <ExecutiveHero viewModel={viewModel} currency={currency} locale={locale} currencyControl={currencyControl} />
              <Box
                sx={{
                  display: "grid",
                  gap: { xs: 1.5, md: 2 },
                  mt: { xs: 1.5, md: 2 },
                  alignItems: "start",
                  "@media (min-width:1024px)": {
                    gridTemplateColumns: "minmax(0,1.15fr) minmax(300px,.85fr)",
                  },
                }}
              >
                <Box sx={{ display: "grid", gap: { xs: 1.5, md: 2 }, minWidth: 0 }}>
                  <AttentionSection alerts={viewModel.alerts} currency={currency} locale={locale} />
                  <MovementsPreview currency={currency} locale={locale} />
                </Box>
                <Box sx={{ display: "grid", gap: { xs: 1.5, md: 2 }, minWidth: 0 }}>
                  <ScenarioMini scenarios={viewModel.scenarios} balance={viewModel.balance} currency={currency} locale={locale} />
                  <ExpenseDistributionSection
                    distribution={viewModel.distribution}
                    currency={currency}
                    locale={locale}
                    copy={diagnosisCopy.distribution}
                  />
                </Box>
              </Box>
              <Box
                sx={{
                  mt: { xs: 1.5, md: 2 },
                  "@media (min-width:1024px)": {
                    "& [data-part='action-plan-list']": {
                      gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                    },
                  },
                }}
              >
                <ActionPlanSection actions={planActions} currency={currency} locale={locale} copy={planCopy} />
              </Box>
              <Box sx={{ mt: { xs: 1.5, md: 2 } }}>
                <DiagnosisCta />
              </Box>
            </>
          )}
        </Box>
      </Box>

      {desktop ? null : (
        <MobileNav
          onNavigateReports={navigateToReports}
          onNavigateSavings={navigateToSavings}
          onNavigateDiagnosis={navigateToDiagnosis}
          active="panel"
        />
      )}
    </Box>
  );
}
