import {
  Box,
  Chip,
  Paper,
  Typography,
  useMediaQuery,
  useTheme,
} from "@mui/material";
import { useId } from "react";

import {
  formatReportAmount,
  formatReportPercent,
} from "../reports/format";
import {
  DIAGNOSIS_SCORE_WEIGHTS,
  type DiagnosisIndicator,
  type DiagnosisIndicatorKey,
  type DiagnosisIndicatorState,
} from "./model";

/**
 * financial-diagnosis T4 (S3) — presentational grid of exactly six
 * indicator cards driven by the diagnosis view model: title, localized
 * status pill, truthfully formatted value or the honest insufficient
 * state, an accessible progressbar over the indicator's 0–100 score
 * (indeterminate when the input is unknown — never a fabricated zero)
 * and an explanatory note. Every user-facing string arrives through
 * `copy` so the integration localizes the component centrally; the
 * exported Spanish defaults are convenient placeholders, overridable
 * field by field.
 */

export interface IndicatorGridCopy {
  readonly sectionAriaLabel: string;
  readonly titles: Readonly<Record<DiagnosisIndicatorKey, string>>;
  readonly statusLabels: Readonly<Record<DiagnosisIndicatorState, string>>;
  readonly notes: Readonly<Record<DiagnosisIndicatorKey, string>>;
  /** Short text in the value area when data is insufficient. */
  readonly insufficientValue: string;
  /** Explanatory note replacing the indicator note when insufficient. */
  readonly insufficientNote: string;
}

/** Copy input accepted by the component: every field is overridable. */
export type IndicatorGridCopyInput = Partial<
  Omit<IndicatorGridCopy, "titles" | "statusLabels" | "notes">
> & {
  readonly titles?: Partial<Readonly<Record<DiagnosisIndicatorKey, string>>>;
  readonly statusLabels?: Partial<
    Readonly<Record<DiagnosisIndicatorState, string>>
  >;
  readonly notes?: Partial<Readonly<Record<DiagnosisIndicatorKey, string>>>;
};

/**
 * Spanish defaults aligned with the artboard voice. Notes are static
 * explanations — the integration can pass evidence-aware notes (with
 * amounts) through the same keys when it localizes.
 */
export const defaultIndicatorGridCopy: IndicatorGridCopy = {
  sectionAriaLabel: "Seis indicadores de salud financiera",
  titles: {
    netFlow: "Flujo neto",
    liquidity: "Liquidez",
    variableExpenses: "Gastos variables",
    debt: "Endeudamiento",
    savingsRate: "Tasa de ahorro",
    budgetDiscipline: "Presupuesto cumplido",
  },
  statusLabels: {
    ok: "Sano",
    warn: "Atención",
    bad: "Alto",
    unknown: "Sin datos",
  },
  notes: {
    netFlow: "Superávit o déficit del mes en curso.",
    liquidity: "Meta mínima: 3 meses de gasto esencial cubierto.",
    variableExpenses: "Parte discrecional del gasto mensual confirmado.",
    debt: "Cuotas mensuales frente al límite prudente de 30% del ingreso.",
    savingsRate: "Tasa observada frente al 20% objetivo.",
    budgetDiscipline: "Cumplimiento del presupuesto mensual.",
  },
  insufficientValue: "—",
  insufficientNote: "Aún no hay datos suficientes para evaluar este indicador.",
};

function mergeCopy(
  input: IndicatorGridCopyInput | undefined,
): IndicatorGridCopy {
  return {
    ...defaultIndicatorGridCopy,
    ...input,
    titles: { ...defaultIndicatorGridCopy.titles, ...input?.titles },
    statusLabels: {
      ...defaultIndicatorGridCopy.statusLabels,
      ...input?.statusLabels,
    },
    notes: { ...defaultIndicatorGridCopy.notes, ...input?.notes },
  };
}

export interface IndicatorGridProps {
  /** The six view-model indicators keyed by their stable key. */
  readonly indicators: Readonly<
    Record<DiagnosisIndicatorKey, DiagnosisIndicator>
  >;
  /** Currency scope used to format currency-unit values. */
  readonly currency: string;
  readonly locale: string;
  readonly copy?: IndicatorGridCopyInput;
}

const STATE_CHIP_COLOR = {
  ok: "success",
  warn: "warning",
  bad: "error",
  unknown: "default",
} as const;

function formatValue(
  indicator: DiagnosisIndicator,
  currency: string,
  locale: string,
): string | null {
  if (indicator.value === null) return null;
  switch (indicator.unit) {
    case "currency":
      return formatReportAmount(indicator.value, currency, locale);
    case "percent":
      return formatReportPercent(indicator.value, locale);
    case "months": {
      const parsed = Number(indicator.value);
      if (!Number.isFinite(parsed)) return indicator.value;
      return new Intl.NumberFormat(locale, {
        style: "unit",
        unit: "month",
        unitDisplay: "long",
        maximumFractionDigits: 2,
      }).format(parsed);
    }
    case "none":
      return null;
  }
}

function IndicatorCard({
  indicator,
  copy,
  currency,
  locale,
}: {
  readonly indicator: DiagnosisIndicator;
  readonly copy: IndicatorGridCopy;
  readonly currency: string;
  readonly locale: string;
}) {
  const theme = useTheme();
  const titleId = useId();
  const available =
    indicator.availability === "available" && indicator.score !== null;
  const title = copy.titles[indicator.key];
  const formatted = formatValue(indicator, currency, locale);
  const valueText =
    available && formatted !== null ? formatted : copy.insufficientValue;
  const meterColor = available
    ? indicator.state === "ok"
      ? theme.palette.success.main
      : indicator.state === "warn"
        ? theme.palette.warning.main
        : theme.palette.error.main
    : theme.palette.action.disabled;

  return (
    <Paper
      component="article"
      variant="outlined"
      aria-labelledby={titleId}
      sx={{
        borderRadius: { xs: "16px", md: "20px" },
        px: { xs: 1.5, md: 1.875 },
        py: { xs: 1.375, md: 1.75 },
      }}
    >
      <Box
        sx={{
          display: "flex",
          alignItems: "flex-start",
          justifyContent: "space-between",
          flexDirection: { xs: "column", sm: "row" },
          gap: 0.75,
          mb: 1,
        }}
      >
        <Typography
          component="h3"
          id={titleId}
          sx={{ m: 0, fontSize: { xs: 12, md: 14 }, fontWeight: 700 }}
        >
          {title}
        </Typography>
        <Chip
          size="small"
          variant="outlined"
          color={STATE_CHIP_COLOR[indicator.state]}
          label={copy.statusLabels[indicator.state]}
        />
      </Box>

      <Typography
        sx={{
          fontSize: { xs: 18, md: 22 },
          fontWeight: 900,
          fontVariantNumeric: "tabular-nums",
          mb: 0.75,
        }}
      >
        {valueText}
      </Typography>

      <Box
        role="progressbar"
        aria-label={`${title}: ${valueText}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={available ? indicator.score! : undefined}
        sx={{
          height: { xs: 6, md: 7 },
          borderRadius: "999px",
          bgcolor: "action.hover",
          overflow: "hidden",
        }}
      >
        <Box
          aria-hidden
          sx={{
            display: "block",
            height: "100%",
            borderRadius: "inherit",
            width: available ? `${indicator.score}%` : "0%",
            bgcolor: meterColor,
          }}
        />
      </Box>

      <Typography
        variant="body2"
        color="text.secondary"
        sx={{ mt: 0.875, fontSize: { xs: 11, md: 12 }, lineHeight: 1.35 }}
      >
        {available ? copy.notes[indicator.key] : copy.insufficientNote}
      </Typography>
    </Paper>
  );
}

const INDICATOR_ORDER = Object.keys(
  DIAGNOSIS_SCORE_WEIGHTS,
) as DiagnosisIndicatorKey[];

/**
 * Presentational grid: renders exactly the six model indicators in the
 * weight-table order (netFlow, liquidity, variableExpenses, debt,
 * savingsRate, budgetDiscipline). It derives nothing beyond display
 * formatting.
 */
export function IndicatorGrid({
  indicators,
  currency,
  locale,
  copy: copyInput,
}: IndicatorGridProps) {
  const copy = mergeCopy(copyInput);
  // S11 exact artboard breakpoints: two columns at <=620px, three
  // columns from the tablet breakpoint of 621px upward (the generic
  // MUI md breakpoint at 900px would wrongly keep two columns across
  // most of the tablet range).
  const tabletUp = useMediaQuery("(min-width:621px)");
  return (
    <Box
      component="section"
      data-part="indicator-grid"
      data-layout={tabletUp ? "three-column" : "two-column"}
      aria-label={copy.sectionAriaLabel}
      sx={{
        display: "grid",
        gridTemplateColumns: tabletUp
          ? "repeat(3, minmax(0, 1fr))"
          : "repeat(2, minmax(0, 1fr))",
        gap: { xs: 1.25, md: 1.5 },
      }}
    >
      {INDICATOR_ORDER.map((key) => (
        <IndicatorCard
          key={key}
          indicator={indicators[key]}
          copy={copy}
          currency={currency}
          locale={locale}
        />
      ))}
    </Box>
  );
}
