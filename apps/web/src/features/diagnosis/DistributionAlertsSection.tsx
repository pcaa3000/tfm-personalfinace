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
import type { DiagnosisPriceIncreaseClassification } from "./api";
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

/**
 * Locale-formatted anomaly evidence handed to the detail copy (T15,
 * S21/S22). Amounts, dates and the percent delta arrive already
 * formatted for the active locale/currency; the category label stays
 * raw backend/user data. Every field is null when the alert carries no
 * such evidence — the copy must never fabricate it.
 */
/**
 * One locale-formatted category half of the restaurants+delivery
 * burden evidence (T16). The label stays raw catalog/user data; the
 * total is formatted for the active locale/currency. Present only for
 * halves with real spend — never a zero-filled invented key.
 */
export interface DiagnosisAlertRatioCategoryArgs {
  readonly key: string;
  readonly label: string;
  readonly total: string;
  readonly occurrences: number;
}

/**
 * One locale-formatted cluster of a consolidated duplicate-charge
 * alert (T19, S26): amount and boundary dates formatted for the
 * active locale/currency, occurrences as a count. Never blended —
 * each entry is exactly one backend cluster.
 */
export interface DiagnosisAlertDuplicateClusterArgs {
  readonly amount: string;
  readonly occurrences: number;
  readonly firstDate: string;
  readonly lastDate: string;
}

export interface DiagnosisAlertDetailEvidenceArgs {
  readonly classification: DiagnosisPriceIncreaseClassification | null;
  readonly categoryLabel: string | null;
  readonly occurrences: number | null;
  /** Per-cluster duplicate breakdown — only for duplicate alerts. */
  readonly duplicateClusters: readonly DiagnosisAlertDuplicateClusterArgs[] | null;
  /** Locale-formatted baseline/median amount. */
  readonly baseline: string | null;
  /** Locale-formatted percent delta. */
  readonly deltaPercent: string | null;
  /** Locale-formatted first charge date of a duplicate cluster. */
  readonly firstDate: string | null;
  /** Locale-formatted most recent charge date of a duplicate cluster. */
  readonly lastDate: string | null;
  /** Locale-formatted same-window income of a burden-ratio alert. */
  readonly income: string | null;
  /** Locale-formatted ratio percent of a burden-ratio alert. */
  readonly ratioPercent: string | null;
  /** Locale-formatted start of the burden evaluation period. */
  readonly periodFrom: string | null;
  /** Locale-formatted end of the burden evaluation period. */
  readonly periodTo: string | null;
  /** Locale-formatted combined restaurant+delivery burden total. */
  readonly combinedTotal: string | null;
  /** Locale-formatted strict restaurant/delivery trigger threshold. */
  readonly thresholdPercent: string | null;
  /** Per-category burden breakdown — only halves with real spend. */
  readonly ratioCategories: readonly DiagnosisAlertRatioCategoryArgs[] | null;
  /** User-declared debt name of the vehicle burden — raw user data. */
  readonly debtName: string | null;
  /** Locale-formatted declared monthly vehicle installment. */
  readonly installment: string | null;
  /** Locale-formatted vehicle attention threshold (over 15%). */
  readonly attentionThresholdPercent: string | null;
  /** Locale-formatted vehicle high threshold (strictly over 20%). */
  readonly highThresholdPercent: string | null;
  /** Locale-formatted opening balance of the previous complete month. */
  readonly openingBalance: string | null;
  /** Locale-formatted closing balance of the previous complete month. */
  readonly closingBalance: string | null;
  /** Locale-formatted signed month difference (closing − opening). */
  readonly signedDifference: string | null;
  /** Locale-formatted projected zero-crossing date. */
  readonly zeroDate: string | null;
  /** Days ahead of the projected zero crossing — 0 when already there. */
  readonly daysAhead: number | null;
}

export interface DiagnosisAlertDetailArgs {
  readonly alert: DiagnosisAlert;
  /** Locale-formatted amount, or null when the alert carries none. */
  readonly amount: string | null;
  /** Locale-formatted date, or null when the alert carries none. */
  readonly date: string | null;
  readonly evidence: DiagnosisAlertDetailEvidenceArgs;
}

/**
 * Builds the detail args for one alert: amounts, dates and the percent
 * delta formatted in the active locale/currency exactly once, shared by
 * the alerts panel and the critical highlight (T14/T15). Display-only
 * formatting — no monetary arithmetic happens here.
 */
export function buildDiagnosisAlertDetailArgs(
  alert: DiagnosisAlert,
  currency: string,
  locale: string,
): DiagnosisAlertDetailArgs {
  const amount =
    alert.amount !== null
      ? formatReportAmount(alert.amount, currency, locale)
      : null;
  const date =
    alert.date !== null ? formatBusinessDate(alert.date, locale) : null;
  const evidence = alert.evidence;
  return {
    alert,
    amount,
    date,
    evidence: {
      classification:
        evidence?.type === "subscription_price_increase"
          ? evidence.classification
          : null,
      categoryLabel:
        evidence && "categoryLabel" in evidence
          ? evidence.categoryLabel
          : null,
      occurrences:
        evidence?.type === "duplicate_charge" ? evidence.occurrences : null,
      duplicateClusters:
        evidence?.type === "duplicate_charge"
          ? evidence.clusters.map((cluster) => ({
              amount: formatReportAmount(cluster.amount, currency, locale),
              occurrences: cluster.occurrences,
              firstDate: formatBusinessDate(cluster.firstDate, locale),
              lastDate: formatBusinessDate(cluster.lastDate, locale),
            }))
          : null,
      baseline:
        evidence?.type === "subscription_price_increase" ||
        evidence?.type === "spending_spike"
          ? formatReportAmount(evidence.baselineMedian, currency, locale)
          : null,
      deltaPercent:
        evidence?.type === "subscription_price_increase"
          ? formatReportPercent(evidence.deltaPercent, locale)
          : null,
      firstDate:
        evidence?.type === "duplicate_charge"
          ? formatBusinessDate(evidence.firstDate, locale)
          : null,
      lastDate:
        evidence?.type === "duplicate_charge"
          ? formatBusinessDate(evidence.lastDate, locale)
          : null,
      income:
        evidence?.type === "restaurant_delivery_income_ratio" ||
        evidence?.type === "vehicle_installment_income_ratio"
          ? formatReportAmount(evidence.income, currency, locale)
          : null,
      ratioPercent:
        evidence?.type === "restaurant_delivery_income_ratio" ||
        evidence?.type === "vehicle_installment_income_ratio"
          ? formatReportPercent(evidence.ratioPercent, locale)
          : null,
      periodFrom:
        evidence?.type === "restaurant_delivery_income_ratio" ||
        evidence?.type === "vehicle_installment_income_ratio" ||
        evidence?.type === "month_closed_worse"
          ? formatBusinessDate(evidence.period.from, locale)
          : null,
      periodTo:
        evidence?.type === "restaurant_delivery_income_ratio" ||
        evidence?.type === "vehicle_installment_income_ratio" ||
        evidence?.type === "month_closed_worse"
          ? formatBusinessDate(evidence.period.to, locale)
          : null,
      combinedTotal:
        evidence?.type === "restaurant_delivery_income_ratio"
          ? formatReportAmount(evidence.combinedTotal, currency, locale)
          : null,
      thresholdPercent:
        evidence?.type === "restaurant_delivery_income_ratio"
          ? formatReportPercent(evidence.thresholdPercent, locale)
          : null,
      ratioCategories:
        evidence?.type === "restaurant_delivery_income_ratio"
          ? evidence.categories.map((category) => ({
              key: category.key,
              // Category labels are catalog/user data — raw in every
              // locale; an uncategorized half falls back to its stable
              // taxonomy key, never to an invented name.
              label: category.categoryLabel ?? category.key,
              total: formatReportAmount(category.total, currency, locale),
              occurrences: category.occurrences,
            }))
          : null,
      debtName:
        evidence?.type === "vehicle_installment_income_ratio"
          ? evidence.debtName
          : null,
      installment:
        evidence?.type === "vehicle_installment_income_ratio"
          ? formatReportAmount(evidence.installment, currency, locale)
          : null,
      attentionThresholdPercent:
        evidence?.type === "vehicle_installment_income_ratio"
          ? formatReportPercent(evidence.attentionThresholdPercent, locale)
          : null,
      highThresholdPercent:
        evidence?.type === "vehicle_installment_income_ratio"
          ? formatReportPercent(evidence.highThresholdPercent, locale)
          : null,
      openingBalance:
        evidence?.type === "month_closed_worse"
          ? formatReportAmount(evidence.openingBalance, currency, locale)
          : null,
      closingBalance:
        evidence?.type === "month_closed_worse"
          ? formatReportAmount(evidence.closingBalance, currency, locale)
          : null,
      signedDifference:
        evidence?.type === "month_closed_worse"
          ? formatReportAmount(evidence.difference, currency, locale)
          : null,
      zeroDate:
        evidence?.type === "projected_zero_balance"
          ? formatBusinessDate(evidence.date, locale)
          : null,
      daysAhead:
        evidence?.type === "projected_zero_balance"
          ? evidence.daysAhead
          : null,
    },
  };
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

/**
 * Honest fallback sentences (T15): used only when the anomaly evidence
 * is absent or incomplete. They are deliberately cluster- and
 * classification-agnostic — "dos cargos" would misstate a consolidated
 * cluster and "suscripción" must never name unclassified recurring
 * spend (S22).
 */
const ALERT_TYPE_BASE_SENTENCES: Readonly<Record<string, string>> = {
  net_flow_deficit:
    "El flujo neto del mes es negativo: los gastos confirmados superan los ingresos.",
  liquidity_below_safe_floor:
    "El colchón de liquidez cubre menos de la meta de meses de gasto esencial.",
  spending_spike: "Se detectó un gasto inusualmente alto frente a tu ritmo habitual.",
  duplicate_charge: "Se detectaron cargos repetidos muy similares que podrían ser duplicados.",
  subscription_price_increase: "El monto de este cargo recurrente aumentó frente a cobros anteriores.",
  restaurant_delivery_income_ratio: "El gasto en restaurantes o delivery representa un porcentaje alto del ingreso del período.",
  vehicle_installment_income_ratio: "La cuota del vehículo representa un porcentaje alto del ingreso.",
  month_closed_worse: "El mes completo anterior cerró con un saldo menor al que tenía al empezar.",
  projected_zero_balance: "La proyección central (p50) llega a cero dentro del horizonte proyectado.",
};

/**
 * String renderer consumed by {@link composeDiagnosisAlertDetail}. The
 * composition branching lives exactly once in the composer; each
 * integration supplies only the localized templates — the exported
 * Spanish defaults below and the centralized es/en copy in `copy.ts`.
 */
export interface DiagnosisAlertDetailRenderer {
  readonly duplicateCluster: (params: {
    readonly occurrences: number;
    readonly amount: string;
    readonly label: string;
    readonly firstDate: string;
    readonly lastDate: string;
  }) => string;
  /**
   * Concept-level summary of a consolidated duplicate alert (T19,
   * S26): the total repeated charges across the concept and the count
   * of distinct amount/window patterns — one visible alert per
   * concept, never repeated cards.
   */
  readonly duplicateConsolidated: (params: {
    readonly occurrences: number;
    readonly clusterCount: number;
    readonly label: string;
  }) => string;
  /** One per-cluster breakdown line — exact amount, count and window. */
  readonly duplicateClusterLine: (params: {
    readonly amount: string;
    readonly occurrences: number;
    readonly firstDate: string;
    readonly lastDate: string;
  }) => string;
  readonly priceIncrease: (
    classification: DiagnosisPriceIncreaseClassification,
    params: {
      readonly amount: string;
      readonly baseline: string;
      readonly deltaPercent: string;
      readonly label: string;
      readonly category: string;
    },
  ) => string;
  readonly spendingSpike: (params: {
    readonly amount: string;
    readonly baseline: string;
    readonly label: string;
  }) => string;
  /**
   * Restaurants+delivery burden sentence (T16). `label` is the backend
   * combination label — it names exactly the halves with real spend,
   * so the template can never claim delivery exists when only
   * restaurant evidence arrived.
   */
  readonly restaurantDeliveryRatio: (params: {
    readonly label: string;
    readonly combinedTotal: string;
    readonly income: string;
    readonly ratioPercent: string;
    readonly thresholdPercent: string;
    readonly periodFrom: string;
    readonly periodTo: string;
  }) => string;
  /** One per-category burden breakdown line — real spend only. */
  readonly restaurantDeliveryCategoryLine: (params: {
    readonly label: string;
    readonly total: string;
    readonly occurrences: number;
  }) => string;
  /**
   * Vehicle-installment burden sentence keyed by the strict threshold
   * interpretation (T16): `over_attention` means strictly above the
   * 15% attention band up to 20% inclusive; `over_high` means strictly
   * above 20%.
   */
  readonly vehicleInstallmentRatio: (
    band: "over_attention" | "over_high",
    params: {
      readonly debtName: string;
      readonly installment: string;
      readonly income: string;
      readonly ratioPercent: string;
      readonly attentionThresholdPercent: string;
      readonly highThresholdPercent: string;
      readonly periodFrom: string;
      readonly periodTo: string;
    },
  ) => string;
  /**
   * Month-closed-worse sentence (T17, S24): the previous complete
   * month period, the opening/closing balances and the signed
   * difference — explicitly distinct from the in-progress net-flow
   * deficit so the two alerts never read as duplicates.
   */
  readonly monthClosedWorse: (params: {
    readonly openingBalance: string;
    readonly closingBalance: string;
    readonly difference: string;
    readonly periodFrom: string;
    readonly periodTo: string;
  }) => string;
  /**
   * Projected zero-balance sentence keyed by the exact days ahead
   * (T17, S24, decision L61): the central p50 basis, the projected
   * date and the honest statistical framing — never a claim that the
   * real balance hit zero, including when daysAhead is 0.
   */
  readonly projectedZeroBalance: (params: {
    readonly date: string;
    readonly daysAhead: number;
  }) => string;
  readonly categoryFragment: (category: string) => string;
  readonly fallbackBase: (type: string) => string;
  readonly amountFragment: (amount: string) => string;
  readonly dateFragment: (date: string) => string;
}

/**
 * Evidence-aware detail composition (T15, S21/S22). When the alert
 * carries complete evidence the sentence names the financially
 * meaningful reason — cluster occurrences and boundary dates, baseline
 * vs latest amount with the percent delta, the category — through the
 * renderer templates. The price-increase branch keys its template by
 * the backend classification, so recurring charges and recurring
 * category spend are never presented as subscriptions. The category
 * fragment is appended only when it adds information the base sentence
 * does not already carry. With absent or incomplete evidence the
 * honest fallback composes the generic base sentence with whatever
 * amount/date the alert carries — nothing is ever fabricated.
 */
export function composeDiagnosisAlertDetail(
  args: DiagnosisAlertDetailArgs,
  renderer: DiagnosisAlertDetailRenderer,
): string {
  const { alert, amount, date, evidence } = args;
  const categoryFragment =
    evidence.categoryLabel !== null && evidence.categoryLabel !== alert.label
      ? renderer.categoryFragment(evidence.categoryLabel)
      : null;
  const compose = (base: string, includeCategory: boolean): string =>
    includeCategory && categoryFragment !== null
      ? `${base} ${categoryFragment}`
      : base;

  if (
    alert.type === "duplicate_charge" &&
    evidence.occurrences !== null &&
    evidence.firstDate !== null &&
    evidence.lastDate !== null
  ) {
    // T19 (S26): a multi-cluster concept renders the concept-level
    // summary plus one breakdown line per cluster — the evidence is
    // exposed differentiated by amount/window/dates, never blended
    // into an ambiguous average and never repeated as sibling cards.
    const clusters = evidence.duplicateClusters;
    if (clusters !== null && clusters.length > 1) {
      const base = renderer.duplicateConsolidated({
        occurrences: evidence.occurrences,
        clusterCount: clusters.length,
        label: alert.label,
      });
      const lines = clusters.map((cluster) =>
        renderer.duplicateClusterLine(cluster),
      );
      return compose([base, ...lines].join(" "), true);
    }
    if (amount !== null) {
      return compose(
        renderer.duplicateCluster({
          occurrences: evidence.occurrences,
          amount,
          label: alert.label,
          firstDate: evidence.firstDate,
          lastDate: evidence.lastDate,
        }),
        true,
      );
    }
  }
  if (
    alert.type === "subscription_price_increase" &&
    evidence.classification !== null &&
    amount !== null &&
    evidence.baseline !== null &&
    evidence.deltaPercent !== null
  ) {
    return compose(
      renderer.priceIncrease(evidence.classification, {
        amount,
        baseline: evidence.baseline,
        deltaPercent: evidence.deltaPercent,
        label: alert.label,
        category: evidence.categoryLabel ?? alert.label,
      }),
      // The recurring-category-spend template already names the
      // category — appending the fragment would duplicate it.
      evidence.classification !== "recurring_category_spend",
    );
  }
  if (
    alert.type === "spending_spike" &&
    amount !== null &&
    evidence.baseline !== null
  ) {
    return compose(
      renderer.spendingSpike({
        amount,
        baseline: evidence.baseline,
        label: alert.label,
      }),
      true,
    );
  }
  if (
    alert.type === "restaurant_delivery_income_ratio" &&
    evidence.combinedTotal !== null &&
    evidence.income !== null &&
    evidence.ratioPercent !== null &&
    evidence.thresholdPercent !== null &&
    evidence.periodFrom !== null &&
    evidence.periodTo !== null
  ) {
    // The base sentence names the combination through the backend
    // label (only halves with real spend); the breakdown lines name
    // each half honestly — an absent half is never mentioned.
    const base = renderer.restaurantDeliveryRatio({
      label: alert.label,
      combinedTotal: evidence.combinedTotal,
      income: evidence.income,
      ratioPercent: evidence.ratioPercent,
      thresholdPercent: evidence.thresholdPercent,
      periodFrom: evidence.periodFrom,
      periodTo: evidence.periodTo,
    });
    const lines = (evidence.ratioCategories ?? []).map((category) =>
      renderer.restaurantDeliveryCategoryLine(category),
    );
    return [base, ...lines].join(" ");
  }
  if (
    alert.type === "vehicle_installment_income_ratio" &&
    evidence.debtName !== null &&
    evidence.installment !== null &&
    evidence.income !== null &&
    evidence.ratioPercent !== null &&
    evidence.attentionThresholdPercent !== null &&
    evidence.highThresholdPercent !== null &&
    evidence.periodFrom !== null &&
    evidence.periodTo !== null
  ) {
    // The backend severity encodes the strict band exactly: high
    // (critical here) means strictly over 20%; medium means over 15%
    // up to 20% inclusive.
    const band =
      alert.severity === "critical" ? "over_high" : "over_attention";
    return renderer.vehicleInstallmentRatio(band, {
      debtName: evidence.debtName,
      installment: evidence.installment,
      income: evidence.income,
      ratioPercent: evidence.ratioPercent,
      attentionThresholdPercent: evidence.attentionThresholdPercent,
      highThresholdPercent: evidence.highThresholdPercent,
      periodFrom: evidence.periodFrom,
      periodTo: evidence.periodTo,
    });
  }
  if (
    alert.type === "month_closed_worse" &&
    evidence.openingBalance !== null &&
    evidence.closingBalance !== null &&
    evidence.signedDifference !== null &&
    evidence.periodFrom !== null &&
    evidence.periodTo !== null
  ) {
    return renderer.monthClosedWorse({
      openingBalance: evidence.openingBalance,
      closingBalance: evidence.closingBalance,
      difference: evidence.signedDifference,
      periodFrom: evidence.periodFrom,
      periodTo: evidence.periodTo,
    });
  }
  if (
    alert.type === "projected_zero_balance" &&
    evidence.zeroDate !== null &&
    evidence.daysAhead !== null
  ) {
    return renderer.projectedZeroBalance({
      date: evidence.zeroDate,
      daysAhead: evidence.daysAhead,
    });
  }
  const parts = [renderer.fallbackBase(alert.type)];
  if (amount !== null) parts.push(renderer.amountFragment(amount));
  if (date !== null) parts.push(renderer.dateFragment(date));
  return parts.join(" ");
}

/** Spanish default renderer, mirroring the es locale templates. */
const DEFAULT_SPANISH_DETAIL_RENDERER: DiagnosisAlertDetailRenderer = {
  duplicateCluster: ({ occurrences, amount, label, firstDate, lastDate }) =>
    `${occurrences} cargos idénticos de ${amount} en ${label}: el primero el ${firstDate} y el más reciente el ${lastDate}.`,
  duplicateConsolidated: ({ occurrences, clusterCount, label }) =>
    `${occurrences} cargos repetidos en ${label} agrupados en ${clusterCount} patrones por monto y fecha.`,
  duplicateClusterLine: ({ amount, occurrences, firstDate, lastDate }) =>
    `${amount}: ${occurrences} ${occurrences === 1 ? "cargo" : "cargos"} entre el ${firstDate} y el ${lastDate}.`,
  priceIncrease: (classification, { amount, baseline, deltaPercent, label, category }) => {
    if (classification === "subscription") {
      return `Posible suscripción: el cobro de ${label} subió de ${baseline} a ${amount} (${deltaPercent} más).`;
    }
    if (classification === "recurring_charge") {
      return `El cargo recurrente ${label} subió de ${baseline} a ${amount} (${deltaPercent} más).`;
    }
    return `El gasto recurrente de la categoría ${category} subió de ${baseline} a ${amount} (${deltaPercent} más).`;
  },
  spendingSpike: ({ amount, baseline, label }) =>
    `Se detectó un gasto de ${amount} en ${label}, muy por encima de tu ritmo habitual de ${baseline}.`,
  restaurantDeliveryRatio: ({
    label,
    combinedTotal,
    income,
    ratioPercent,
    thresholdPercent,
    periodFrom,
    periodTo,
  }) =>
    `El gasto en ${label} llegó a ${combinedTotal} entre el ${periodFrom} y el ${periodTo}: el ${ratioPercent} del ingreso de ${income}, por encima del límite prudente del ${thresholdPercent}.`,
  restaurantDeliveryCategoryLine: ({ label, total, occurrences }) =>
    `${label}: ${total} en ${occurrences} ${occurrences === 1 ? "cargo" : "cargos"}.`,
  vehicleInstallmentRatio: (
    band,
    {
      debtName,
      installment,
      income,
      ratioPercent,
      attentionThresholdPercent,
      highThresholdPercent,
      periodFrom,
      periodTo,
    },
  ) => {
    const base =
      `La cuota mensual de ${debtName} (${installment}) representa el ${ratioPercent} ` +
      `del ingreso promedio mensual del período evaluado (${periodFrom} a ${periodTo}, ingreso total ${income})`;
    return band === "over_high"
      ? `${base}: supera el ${highThresholdPercent} del ingreso, un nivel de riesgo alto para una cuota vehicular.`
      : `${base}: supera el ${attentionThresholdPercent} del ingreso, el límite de atención para una cuota vehicular.`;
  },
  monthClosedWorse: ({
    openingBalance,
    closingBalance,
    difference,
    periodFrom,
    periodTo,
  }) =>
    `En el mes completo anterior, del ${periodFrom} al ${periodTo}, el saldo pasó de ${openingBalance} a ${closingBalance}: una diferencia de ${difference}. A diferencia del flujo neto del mes en curso, esta alerta evalúa un mes ya cerrado.`,
  projectedZeroBalance: ({ date, daysAhead }) =>
    daysAhead === 0
      ? `La proyección central (p50) ya parte de un saldo en cero o por debajo al ${date}. Es la base de la proyección estadística, no la certeza de que tu saldo real haya llegado a cero.`
      : `Según la proyección central (p50), el saldo llegaría a cero o menos el ${date}, en ${daysAhead} ${daysAhead === 1 ? "día" : "días"}. Es una proyección estadística: no significa que tu saldo real haya llegado a cero.`,
  categoryFragment: (category) => `Categoría: ${category}.`,
  fallbackBase: (type) =>
    ALERT_TYPE_BASE_SENTENCES[type] ??
    "Revisa este movimiento para entender su impacto en tu salud financiera.",
  amountFragment: (amount) => `Monto: ${amount}.`,
  dateFragment: (date) => `Fecha: ${date}.`,
};

/**
 * Default detail sentence shared by the alerts panel and the critical
 * highlight (T14): the evidence-aware composition (T15) rendered with
 * the Spanish default templates.
 */
export function defaultDiagnosisAlertDetailText(
  args: DiagnosisAlertDetailArgs,
): string {
  return composeDiagnosisAlertDetail(args, DEFAULT_SPANISH_DETAIL_RENDERER);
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
    month_closed_worse: "El mes cerró peor de lo que empezó",
    projected_zero_balance: "Saldo proyectado hacia cero",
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
  const detail = copy.detailText(
    buildDiagnosisAlertDetailArgs(alert, currency, locale),
  );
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
