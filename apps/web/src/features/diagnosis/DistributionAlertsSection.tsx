import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Box,
  Paper,
  Typography,
  useMediaQuery,
  useTheme,
} from "@mui/material";
import { alpha } from "@mui/material/styles";
import { useId } from "react";

import { formatBusinessDate } from "../ledger/format";
import { formatReportAmount, formatReportPercent } from "../reports/format";
import type {
  DiagnosisAlert,
  DiagnosisAlertSeverity,
  DiagnosisDistribution,
} from "./model";

/**
 * financial-diagnosis T6 (S8–S9, S15) — presentational rail panels for
 * the expense distribution by category and the alerts that explain the
 * score. The distribution renders as an accessible SVG donut with an
 * amount/percent legend on desktop and as compact horizontal bars with
 * the same category/%/amount data on narrow viewports; empty or
 * insufficient distributions produce an honest explanation instead of
 * fabricated slices. Alerts are collapsible disclosure items (MUI
 * Accordion semantics: a button with aria-expanded controlling a region)
 * whose severity is always textual and colored, critical alerts open by
 * default and attention/opportunity closed. Alerts and categories render
 * exactly what the view model carries — nothing is invented here. Every
 * user-facing string arrives through the typed `copy` contracts so the
 * integration localizes centrally; the exported Spanish defaults follow
 * the artboard voice and are overridable field by field. Responsive
 * behavior is component-level (useMediaQuery/sx) — no global CSS.
 */

// --- Shared helpers -----------------------------------------------------------

function numeric(value: string): number | null {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

// --- Expense distribution (S8) -------------------------------------------------

export interface DistributionSliceTextArgs {
  readonly label: string;
  readonly percent: string;
  readonly amount: string;
}

export interface DistributionDonutDescriptionArgs {
  readonly total: string;
  readonly slices: readonly DistributionSliceTextArgs[];
}

export interface ExpenseDistributionCopy {
  readonly title: string;
  readonly hint: string;
  readonly emptyTitle: string;
  readonly emptyBody: string;
  readonly insufficientTitle: string;
  readonly insufficientBody: string;
  /** Caption under the formatted total in the donut center. */
  readonly totalCaption: string;
  readonly donutChartLabel: string;
  readonly legendAriaLabel: string;
  readonly barsAriaLabel: string;
  /** Long textual description of the donut slices for assistive tech. */
  readonly donutDescription: (
    args: DistributionDonutDescriptionArgs,
  ) => string;
}

/** Copy input accepted by the component: every field is overridable. */
export type ExpenseDistributionCopyInput = Partial<ExpenseDistributionCopy>;

function defaultDonutDescription({
  total,
  slices,
}: DistributionDonutDescriptionArgs): string {
  const parts = slices
    .map((slice) => `${slice.label} ${slice.percent} (${slice.amount})`)
    .join(", ");
  return `Gasto total ${total}. Distribución por categoría: ${parts}.`;
}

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
  donutChartLabel: "Pastel de distribución del gasto por categoría",
  legendAriaLabel: "Leyenda de categorías con montos y porcentajes",
  barsAriaLabel: "Distribución del gasto en barras horizontales",
  donutDescription: defaultDonutDescription,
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

const DONUT_RADIUS = 64;
const DONUT_CENTER = 90;
const DONUT_STROKE_WIDTH = 27;
const DONUT_CIRCUMFERENCE = 2 * Math.PI * DONUT_RADIUS;

/**
 * Display-only slice geometry. Fractions derive from the exact decimal
 * strings of the model; converting to Number happens only here, for SVG
 * geometry — never for money arithmetic (same display rule as the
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

function DonutChart({
  slices,
  total,
  copy,
}: {
  readonly slices: readonly DistributionSlice[];
  readonly total: string;
  readonly copy: ExpenseDistributionCopy;
}) {
  const titleId = useId();
  const descId = useId();
  let offset = 0;
  const circles = slices.map((slice) => {
    const length = slice.fraction * DONUT_CIRCUMFERENCE;
    const dasharray = `${length} ${DONUT_CIRCUMFERENCE - length}`;
    const dashoffset = -offset;
    offset += length;
    return (
      <circle
        key={slice.key}
        data-part="donut-slice"
        data-category-key={slice.key}
        cx={DONUT_CENTER}
        cy={DONUT_CENTER}
        r={DONUT_RADIUS}
        fill="none"
        stroke={slice.color}
        strokeWidth={DONUT_STROKE_WIDTH}
        strokeDasharray={dasharray}
        strokeDashoffset={dashoffset}
        transform={`rotate(-90 ${DONUT_CENTER} ${DONUT_CENTER})`}
      />
    );
  });
  return (
    <svg
      data-part="distribution-donut"
      viewBox="0 0 180 180"
      role="img"
      aria-labelledby={`${titleId} ${descId}`}
      width={178}
      height={178}
    >
      <title id={titleId}>{copy.donutChartLabel}</title>
      <desc id={descId} data-part="donut-description">
        {copy.donutDescription({ total, slices: slices.map((slice) => ({
          label: slice.label,
          percent: `${Math.round(slice.percentOfExpenses)}%`,
          amount: slice.total,
        })) })}
      </desc>
      <circle
        cx={DONUT_CENTER}
        cy={DONUT_CENTER}
        r={DONUT_RADIUS}
        fill="none"
        strokeWidth={DONUT_STROKE_WIDTH}
        style={{ opacity: 0.12 }}
        stroke="currentColor"
      />
      {circles}
      <text
        x={DONUT_CENTER}
        y={DONUT_CENTER - 2}
        textAnchor="middle"
        fontSize={19}
        fontWeight={900}
        fill="currentColor"
      >
        {total}
      </text>
      <text
        x={DONUT_CENTER}
        y={DONUT_CENTER + 16}
        textAnchor="middle"
        fontSize={10}
        fill="currentColor"
        opacity={0.65}
      >
        {copy.totalCaption}
      </text>
    </svg>
  );
}

function DistributionLegend({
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
      aria-label={copy.legendAriaLabel}
      sx={{
        display: "grid",
        gap: { xs: 0.75, md: 1.25 },
        m: 0,
        p: 0,
        listStyle: "none",
        minWidth: 0,
      }}
    >
      {slices.map((slice) => (
        <Box
          component="li"
          key={slice.key}
          data-part="donut-legend-row"
          data-category-key={slice.key}
          sx={{
            display: "grid",
            gridTemplateColumns: "10px minmax(0, 1fr) auto",
            gap: 1,
            alignItems: "center",
            fontSize: { xs: 12, md: 13 },
          }}
        >
          <Box
            aria-hidden="true"
            sx={{
              width: 10,
              height: 10,
              borderRadius: "3px",
              backgroundColor: slice.color,
            }}
          />
          <Typography component="span" variant="body2" sx={{ minWidth: 0 }}>
            {slice.label}{" "}
            <Typography
              component="small"
              variant="body2"
              color="text.secondary"
              sx={{ fontSize: "0.85em" }}
            >
              {formatReportPercent(slice.percentOfExpenses, locale)}
            </Typography>
          </Typography>
          <Typography
            component="span"
            variant="body2"
            sx={{ fontWeight: 800, fontVariantNumeric: "tabular-nums" }}
          >
            {formatReportAmount(slice.total, currency, locale)}
          </Typography>
        </Box>
      ))}
    </Box>
  );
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
        gap: 1.25,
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
            sx={{ display: "grid", gap: 0.625 }}
          >
            <Box
              sx={{
                display: "flex",
                justifyContent: "space-between",
                gap: 1.25,
                fontSize: 12,
              }}
            >
              <Typography component="span" variant="body2">
                {slice.label}
              </Typography>
              <Typography
                component="strong"
                variant="body2"
                sx={{ fontVariantNumeric: "tabular-nums" }}
              >
                {percent} · {amount}
              </Typography>
            </Box>
            <Box
              aria-hidden="true"
              sx={{
                height: 8,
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
          </Box>
        );
      })}
    </Box>
  );
}

/**
 * Rail panel: expense distribution by category. Desktop renders the donut
 * plus legend; narrow viewports render compact horizontal bars carrying
 * the same category/%/amount data. Empty and insufficient inputs render
 * an honest explanation — never fabricated slices.
 */
export function ExpenseDistributionSection({
  distribution,
  currency,
  locale,
  copy: copyInput,
}: ExpenseDistributionSectionProps) {
  const copy = mergeDistributionCopy(copyInput);
  const theme = useTheme();
  const compact = useMediaQuery("(max-width:620px)");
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
      ) : compact ? (
        <DistributionBars
          slices={slices}
          currency={currency}
          locale={locale}
          copy={copy}
        />
      ) : (
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: { md: "178px minmax(0, 1fr)" },
            alignItems: "center",
            gap: { md: 2 },
          }}
        >
          <DonutChart
            slices={slices}
            total={formatReportAmount(
              distribution.totalExpenses,
              currency,
              locale,
            )}
            copy={copy}
          />
          <DistributionLegend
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

function defaultDetailText({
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
  detailText: defaultDetailText,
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
 * and always render raw — never translated.
 */
function resolveAlertLabel(
  alert: DiagnosisAlert,
  copy: DiagnosisAlertsCopy,
): string {
  if (alert.source !== "indicator") return alert.label;
  return copy.indicatorLabels[alert.type] ?? alert.label;
}

export interface DiagnosisAlertsSectionProps {
  /** Alerts exactly as derived by the diagnosis view model. */
  readonly alerts: readonly DiagnosisAlert[];
  readonly currency: string;
  readonly locale: string;
  readonly copy?: DiagnosisAlertsCopyInput;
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
}: DiagnosisAlertsSectionProps) {
  const copy = mergeAlertsCopy(copyInput);
  const titleId = useId();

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
