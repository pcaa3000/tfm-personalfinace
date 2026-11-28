import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Box,
  Paper,
  Typography,
  useTheme,
} from "@mui/material";
import { alpha } from "@mui/material/styles";
import { useId, type Ref } from "react";

import { formatBusinessDate } from "../ledger/format";
import { formatReportAmount, formatReportPercent } from "../reports/format";
import type {
  DiagnosisAlert,
  DiagnosisAlertSeverity,
  DiagnosisDistribution,
} from "./model";

/**
 * financial-diagnosis T6/T11 (S8–S9, S15) — presentational rail panels
 * for the expense distribution by category and the alerts that explain
 * the score. T11 replaced the desktop donut: the distribution renders
 * as horizontal bars in every viewport — ranked rows pairing each
 * category label with a proportional track and its exact percent/amount
 * text, plus a visible total summary — because comparison, ranking,
 * long-category legibility and responsive consistency win over the
 * pie aesthetic. Color is only a secondary encoding: every datum also
 * appears as text. Empty or insufficient distributions produce an
 * honest explanation instead of fabricated bars. Alerts are collapsible
 * disclosure items (MUI Accordion semantics: a button with
 * aria-expanded controlling a region) whose severity is always textual
 * and colored, critical alerts open by default and attention/opportunity
 * closed. Alerts and categories render exactly what the view model
 * carries — nothing is invented here. Every user-facing string arrives
 * through the typed `copy` contracts so the integration localizes
 * centrally; the exported Spanish defaults follow the artboard voice
 * and are overridable field by field. Responsive behavior is
 * component-level (sx) — no global CSS.
 */

// --- Shared helpers -----------------------------------------------------------

function numeric(value: string): number | null {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

// --- Expense distribution (S8) -------------------------------------------------

export interface ExpenseDistributionCopy {
  readonly title: string;
  readonly hint: string;
  readonly emptyTitle: string;
  readonly emptyBody: string;
  readonly insufficientTitle: string;
  readonly insufficientBody: string;
  /** Caption labeling the formatted total in the visible summary row. */
  readonly totalCaption: string;
  /** Accessible name of the horizontal bar list. */
  readonly barsAriaLabel: string;
}

/** Copy input accepted by the component: every field is overridable. */
export type ExpenseDistributionCopyInput = Partial<ExpenseDistributionCopy>;

/** Spanish defaults aligned with the artboard voice (S8). */
export const defaultExpenseDistributionCopy: ExpenseDistributionCopy = {
  title: "Distribución del gasto",
  hint: "Participación por categoría del hogar",
  emptyTitle: "Sin gastos registrados en el período.",
  emptyBody:
    "Cuando existan gastos confirmados, esta vista mostrará cómo se reparten por categoría.",
  insufficientTitle: "No se pudo calcular la distribución del gasto.",
  insufficientBody:
    "Faltan datos reales de gastos por categoría; no se muestran porcentajes ni montos inventados.",
  totalCaption: "gasto total",
  barsAriaLabel: "Distribución del gasto en barras horizontales",
};

function mergeDistributionCopy(
  input: ExpenseDistributionCopyInput | undefined,
): ExpenseDistributionCopy {
  return { ...defaultExpenseDistributionCopy, ...input };
}

export interface ExpenseDistributionSectionProps {
  /** Distribution slice exactly as derived by the diagnosis view model. */
  readonly distribution: DiagnosisDistribution;
  readonly currency: string;
  readonly locale: string;
  readonly copy?: ExpenseDistributionCopyInput;
}

interface DistributionSlice {
  readonly key: string;
  readonly label: string;
  readonly total: string;
  readonly percentOfExpenses: number;
  readonly fraction: number;
  readonly color: string;
}

/**
 * Display-only slice proportions. Fractions derive from the exact
 * decimal strings of the model; converting to Number happens only here,
 * for bar widths — never for money arithmetic (same display rule as the
 * reports formatting helpers).
 */
function buildSlices(
  distribution: {
    readonly totalExpenses: string;
    readonly categories: readonly {
      readonly key: string;
      readonly label: string;
      readonly total: string;
      readonly percentOfExpenses: number;
    }[];
  },
  palette: readonly string[],
): readonly DistributionSlice[] | null {
  const total = numeric(distribution.totalExpenses);
  if (total === null || total <= 0) return null;
  const slices: DistributionSlice[] = [];
  for (const [index, category] of distribution.categories.entries()) {
    const amount = numeric(category.total);
    if (amount === null || amount < 0) return null;
    slices.push({
      key: category.key,
      label: category.label,
      total: category.total,
      percentOfExpenses: category.percentOfExpenses,
      fraction: amount / total,
      color: palette[index % palette.length]!,
    });
  }
  return slices;
}

function DistributionBars({
  slices,
  currency,
  locale,
  copy,
}: {
  readonly slices: readonly DistributionSlice[];
  readonly currency: string;
  readonly locale: string;
  readonly copy: ExpenseDistributionCopy;
}) {
  return (
    <Box
      component="ul"
      data-part="distribution-bars"
      aria-label={copy.barsAriaLabel}
      sx={{
        display: "grid",
        gap: { xs: 1.25, md: 1.5 },
        m: 0,
        p: 0,
        listStyle: "none",
      }}
    >
      {slices.map((slice) => {
        const percent = formatReportPercent(slice.percentOfExpenses, locale);
        const amount = formatReportAmount(slice.total, currency, locale);
        const width = Math.min(100, Math.max(0, slice.percentOfExpenses));
        return (
          <Box
            component="li"
            key={slice.key}
            data-category-key={slice.key}
            sx={{
              display: "grid",
              // Mobile: label and figures share the first row, the track
              // spans the full width below. Desktop: one ranked row —
              // label, proportional track, exact figures — so categories
              // compare at a glance and long labels stay legible.
              gridTemplateColumns: {
                xs: "minmax(0, 1fr) auto",
                md: "minmax(120px, 180px) minmax(0, 1fr) auto",
              },
              columnGap: { xs: 1.25, md: 1.75 },
              rowGap: 0.625,
              alignItems: "center",
              fontSize: { xs: 12, md: 13 },
            }}
          >
            <Typography
              component="span"
              variant="body2"
              sx={{
                gridColumn: 1,
                gridRow: 1,
                minWidth: 0,
                fontSize: "inherit",
              }}
            >
              {slice.label}
            </Typography>
            <Box
              aria-hidden="true"
              sx={{
                gridColumn: { xs: "1 / -1", md: 2 },
                gridRow: { xs: 2, md: 1 },
                height: { xs: 8, md: 10 },
                borderRadius: 999,
                backgroundColor: "action.hover",
                overflow: "hidden",
              }}
            >
              <Box
                component="span"
                data-part="expense-bar-fill"
                data-category-key={slice.key}
                style={{ width: `${width}%` }}
                sx={{
                  display: "block",
                  height: "100%",
                  borderRadius: "inherit",
                  backgroundColor: slice.color,
                }}
              />
            </Box>
            <Typography
              component="strong"
              variant="body2"
              sx={{
                gridColumn: { xs: 2, md: 3 },
                gridRow: 1,
                fontSize: "inherit",
                fontVariantNumeric: "tabular-nums",
                whiteSpace: "nowrap",
              }}
            >
              {percent} · {amount}
            </Typography>
          </Box>
        );
      })}
    </Box>
  );
}

/**
 * Rail panel: expense distribution by category. Horizontal bars are the
 * primary visualization in every viewport (T11) — ranked rows with the
 * exact category/%/amount data and a visible total summary, color only
 * as a secondary encoding. Empty and insufficient inputs render an
 * honest explanation — never fabricated bars.
 */
export function ExpenseDistributionSection({
  distribution,
  currency,
  locale,
  copy: copyInput,
}: ExpenseDistributionSectionProps) {
  const copy = mergeDistributionCopy(copyInput);
  const theme = useTheme();
  const titleId = useId();
  const palette = [
    theme.palette.primary.main,
    theme.palette.success.main,
    theme.palette.warning.main,
    theme.palette.error.main,
    theme.palette.secondary.main,
    theme.palette.info.main,
  ];

  const slices =
    distribution.availability === "available"
      ? buildSlices(distribution, palette)
      : null;

  return (
    <Paper
      component="section"
      variant="outlined"
      aria-labelledby={titleId}
      sx={{
        position: "relative",
        minWidth: 0,
        borderRadius: { xs: "16px", md: "20px" },
        px: { xs: 1.625, md: 2.375 },
        py: { xs: 1.625, md: 2.375 },
      }}
    >
      <Box sx={{ mb: 1.5 }}>
        <Typography
          component="h2"
          id={titleId}
          sx={{ m: 0, fontSize: { xs: 14, md: 16 }, fontWeight: 800 }}
        >
          {copy.title}
        </Typography>
        <Typography
          variant="body2"
          color="text.secondary"
          sx={{ mt: 0.5, fontSize: { xs: 11, md: 12 } }}
        >
          {copy.hint}
        </Typography>
      </Box>

      {distribution.availability === "empty" ? (
        <Box data-part="distribution-empty">
          <Typography variant="body2" sx={{ fontWeight: 700 }}>
            {copy.emptyTitle}
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            {copy.emptyBody}
          </Typography>
        </Box>
      ) : distribution.availability !== "available" ||
        slices === null ||
        slices.length === 0 ? (
        <Box data-part="distribution-insufficient">
          <Typography variant="body2" sx={{ fontWeight: 700 }}>
            {copy.insufficientTitle}
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            {copy.insufficientBody}
          </Typography>
        </Box>
      ) : (
        <Box sx={{ display: "grid", gap: { xs: 1.5, md: 1.75 } }}>
          <Box
            data-part="distribution-total"
            sx={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "baseline",
              gap: 1.25,
              pb: { xs: 1, md: 1.25 },
              borderBottom: "1px solid",
              borderColor: "divider",
            }}
          >
            <Typography
              variant="body2"
              color="text.secondary"
              sx={{
                fontSize: { xs: 11, md: 12 },
                textTransform: "uppercase",
                letterSpacing: "0.05em",
                fontWeight: 700,
              }}
            >
              {copy.totalCaption}
            </Typography>
            <Typography
              component="strong"
              variant="body2"
              sx={{
                fontSize: { xs: 14, md: 16 },
                fontWeight: 900,
                fontVariantNumeric: "tabular-nums",
                whiteSpace: "nowrap",
              }}
            >
              {formatReportAmount(
                distribution.totalExpenses,
                currency,
                locale,
              )}
            </Typography>
          </Box>
          <DistributionBars
            slices={slices}
            currency={currency}
            locale={locale}
            copy={copy}
          />
        </Box>
      )}
    </Paper>
  );
}

// --- Alerts (S9) ---------------------------------------------------------------

export interface DiagnosisAlertDetailArgs {
  readonly alert: DiagnosisAlert;
  /** Locale-formatted amount, or null when the alert carries none. */
  readonly amount: string | null;
  /** Locale-formatted date, or null when the alert carries none. */
  readonly date: string | null;
}

export interface DiagnosisAlertsCopy {
  readonly title: string;
  readonly hint: string;
  readonly emptyTitle: string;
  readonly emptyBody: string;
  readonly severityLabels: Readonly<
    Record<DiagnosisAlertSeverity, string>
  >;
  /**
   * Localized visible labels for indicator-sourced alerts, keyed by the
   * stable alert `type` (e.g. `net_flow_deficit`). Only applied to alerts
   * whose `source` is `"indicator"` — backend anomaly, merchant and
   * category labels are user data and always render raw. Indicator types
   * unknown to this record fall back to the model's `alert.label`.
   */
  readonly indicatorLabels: Readonly<Record<string, string>>;
  /** Detail sentence for one expanded alert; receives formatted values. */
  readonly detailText: (args: DiagnosisAlertDetailArgs) => string;
}

/** Copy input accepted by the component: every field is overridable. */
export type DiagnosisAlertsCopyInput = Partial<
  Omit<DiagnosisAlertsCopy, "severityLabels" | "indicatorLabels">
> & {
  readonly severityLabels?: Partial<
    Readonly<Record<DiagnosisAlertSeverity, string>>
  >;
  readonly indicatorLabels?: Readonly<Record<string, string>>;
};

const ALERT_TYPE_BASE_SENTENCES: Readonly<Record<string, string>> = {
  net_flow_deficit:
    "El flujo neto del mes es negativo: los gastos confirmados superan los ingresos.",
  liquidity_below_safe_floor:
    "El colchón de liquidez cubre menos de la meta de meses de gasto esencial.",
  spending_spike: "Se detectó un gasto inusualmente alto frente a tu ritmo habitual.",
  duplicate_charge: "Se detectaron dos cargos muy similares que podrían ser un duplicado.",
  subscription_price_increase: "El monto de esta suscripción aumentó frente a cobros anteriores.",
};

/**
 * Default detail sentence shared by the alerts panel and the critical
 * highlight (T14): type-specific base sentence plus the formatted
 * amount/date when the alert carries them.
 */
export function defaultDiagnosisAlertDetailText({
  alert,
  amount,
  date,
}: DiagnosisAlertDetailArgs): string {
  const base =
    ALERT_TYPE_BASE_SENTENCES[alert.type] ??
    "Revisa este movimiento para entender su impacto en tu salud financiera.";
  const parts = [base];
  if (amount !== null) parts.push(`Monto: ${amount}.`);
  if (date !== null) parts.push(`Fecha: ${date}.`);
  return parts.join(" ");
}

/** Spanish defaults aligned with the artboard voice (S9 exact phrases). */
export const defaultDiagnosisAlertsCopy: DiagnosisAlertsCopy = {
  title: "Alertas que explican el score",
  hint: "Cada alerta indica severidad con texto y color; despliega para ver el detalle",
  emptyTitle: "Sin alertas en este período.",
  emptyBody:
    "No se detectaron anomalías ni indicadores en zona de riesgo con los datos confirmados disponibles.",
  severityLabels: {
    critical: "Crítica",
    attention: "Atención",
    opportunity: "Oportunidad",
  },
  indicatorLabels: {
    net_flow_deficit: "Flujo neto",
    liquidity_below_safe_floor: "Liquidez",
  },
  detailText: defaultDiagnosisAlertDetailText,
};

function mergeAlertsCopy(
  input: DiagnosisAlertsCopyInput | undefined,
): DiagnosisAlertsCopy {
  return {
    ...defaultDiagnosisAlertsCopy,
    ...input,
    severityLabels: {
      ...defaultDiagnosisAlertsCopy.severityLabels,
      ...input?.severityLabels,
    },
    indicatorLabels: {
      ...defaultDiagnosisAlertsCopy.indicatorLabels,
      ...input?.indicatorLabels,
    },
  };
}

/**
 * Visible label for one alert. Indicator-sourced alerts are localized
 * through copy by their stable type key, falling back to the model label
 * for unknown future types; anomaly-sourced labels are backend/user data
 * and always render raw — never translated. Shared by the alerts panel
 * and the critical highlight (T14).
 */
export function resolveDiagnosisAlertLabel(
  alert: DiagnosisAlert,
  indicatorLabels: Readonly<Record<string, string>>,
): string {
  if (alert.source !== "indicator") return alert.label;
  return indicatorLabels[alert.type] ?? alert.label;
}

function resolveAlertLabel(
  alert: DiagnosisAlert,
  copy: DiagnosisAlertsCopy,
): string {
  return resolveDiagnosisAlertLabel(alert, copy.indicatorLabels);
}

export interface DiagnosisAlertsSectionProps {
  /** Alerts exactly as derived by the diagnosis view model. */
  readonly alerts: readonly DiagnosisAlert[];
  readonly currency: string;
  readonly locale: string;
  readonly copy?: DiagnosisAlertsCopyInput;
  /**
   * Optional ref to the panel root (React 19 ref-as-prop). The
   * diagnosis page uses it as the scroll/focus target of the critical
   * highlight review action (T14, S20) — the panel root is
   * programmatically focusable via `tabIndex={-1}`, never in tab order.
   */
  readonly ref?: Ref<HTMLElement>;
}

const SEVERITY_GLYPHS: Readonly<Record<DiagnosisAlertSeverity, string>> = {
  critical: "!",
  attention: "▲",
  opportunity: "i",
};

function severityColors(
  themeSeverity: { main: string },
): { readonly background: string; readonly border: string } {
  return {
    background: alpha(themeSeverity.main, 0.08),
    border: alpha(themeSeverity.main, 0.32),
  };
}

function AlertItem({
  alert,
  currency,
  locale,
  copy,
}: {
  readonly alert: DiagnosisAlert;
  readonly currency: string;
  readonly locale: string;
  readonly copy: DiagnosisAlertsCopy;
}) {
  const theme = useTheme();
  const severityColor =
    alert.severity === "critical"
      ? theme.palette.error
      : alert.severity === "attention"
        ? theme.palette.warning
        : theme.palette.info;
  const colors = severityColors(severityColor);
  const amount =
    alert.amount !== null
      ? formatReportAmount(alert.amount, currency, locale)
      : null;
  const date =
    alert.date !== null ? formatBusinessDate(alert.date, locale) : null;
  const detail = copy.detailText({ alert, amount, date });
  const label = resolveAlertLabel(alert, copy);

  return (
    <Accordion
      defaultExpanded={alert.severity === "critical"}
      disableGutters
      elevation={0}
      data-severity={alert.severity}
      data-alert-id={alert.id}
      sx={{
        border: "1px solid",
        borderColor: colors.border,
        backgroundColor: colors.background,
        borderRadius: { xs: "13px", md: "16px" },
        "&:before": { display: "none" },
        "&.Mui-expanded": { margin: 0 },
        overflow: "hidden",
      }}
    >
      <AccordionSummary
        expandIcon={
          <Box
            aria-hidden="true"
            sx={{
              width: 26,
              height: 26,
              borderRadius: "999px",
              display: "grid",
              placeItems: "center",
              backgroundColor: alpha("#ffffff", 0.6),
              color: severityColor.main,
              fontWeight: 900,
              lineHeight: 1,
            }}
          >
            ▾
          </Box>
        }
        sx={{
          minHeight: 0,
          "&.Mui-expanded": { minHeight: 0 },
          "& .MuiAccordionSummary-content": {
            alignItems: "center",
            gap: 1.375,
            my: { xs: 1.25, md: 1.625 },
            "&.Mui-expanded": { my: { xs: 1.25, md: 1.625 } },
          },
        }}
      >
        <Box
          aria-hidden="true"
          sx={{
            width: { xs: 30, md: 36 },
            height: { xs: 30, md: 36 },
            borderRadius: { xs: "10px", md: "13px" },
            display: "grid",
            placeItems: "center",
            flex: "0 0 auto",
            fontWeight: 950,
            color: severityColor.main,
            backgroundColor: alpha(severityColor.main, 0.18),
          }}
        >
          {SEVERITY_GLYPHS[alert.severity]}
        </Box>
        <Typography
          component="strong"
          variant="body2"
          sx={{ display: "block", fontSize: 13, minWidth: 0 }}
        >
          <Typography
            component="span"
            sx={{
              display: "inline-block",
              mr: 0.75,
              fontSize: 10,
              textTransform: "uppercase",
              letterSpacing: "0.06em",
              fontWeight: 900,
              color: severityColor.main,
            }}
          >
            {copy.severityLabels[alert.severity]}
          </Typography>
          {label}
        </Typography>
      </AccordionSummary>
      <AccordionDetails sx={{ pt: 0, pb: { xs: 1.25, md: 1.625 } }}>
        <Typography
          variant="body2"
          color="text.secondary"
          data-part="alert-detail"
          data-alert-id={alert.id}
          sx={{ fontSize: { xs: 11, md: 12 } }}
        >
          {detail}
        </Typography>
      </AccordionDetails>
    </Accordion>
  );
}

/**
 * Rail panel: collapsible alerts that explain the score. Critical alerts
 * open by default; attention and opportunity stay closed. Severity is
 * always textual and colored. With no model alerts the panel renders an
 * honest empty state — never fabricated findings.
 */
export function DiagnosisAlertsSection({
  alerts,
  currency,
  locale,
  copy: copyInput,
  ref,
}: DiagnosisAlertsSectionProps) {
  const copy = mergeAlertsCopy(copyInput);
  const titleId = useId();

  return (
    <Paper
      ref={ref}
      component="section"
      variant="outlined"
      aria-labelledby={titleId}
      tabIndex={-1}
      sx={{
        position: "relative",
        minWidth: 0,
        borderRadius: { xs: "16px", md: "20px" },
        px: { xs: 1.625, md: 2.375 },
        py: { xs: 1.625, md: 2.375 },
      }}
    >
      <Box sx={{ mb: 1.5 }}>
        <Typography
          component="h2"
          id={titleId}
          sx={{ m: 0, fontSize: { xs: 14, md: 16 }, fontWeight: 800 }}
        >
          {copy.title}
        </Typography>
        <Typography
          variant="body2"
          color="text.secondary"
          sx={{ mt: 0.5, fontSize: { xs: 11, md: 12 } }}
        >
          {copy.hint}
        </Typography>
      </Box>

      {alerts.length === 0 ? (
        <Box data-part="alerts-empty">
          <Typography variant="body2" sx={{ fontWeight: 700 }}>
            {copy.emptyTitle}
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            {copy.emptyBody}
          </Typography>
        </Box>
      ) : (
        <Box sx={{ display: "grid", gap: 1.25 }}>
          {alerts.map((alert) => (
            <AlertItem
              key={alert.id}
              alert={alert}
              currency={currency}
              locale={locale}
              copy={copy}
            />
          ))}
        </Box>
      )}
    </Paper>
  );
}
