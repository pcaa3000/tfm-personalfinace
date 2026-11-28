import {
  Alert,
  Box,
  Chip,
  Paper,
  Skeleton,
  Typography,
  useMediaQuery,
  useTheme,
} from "@mui/material";
import type { Theme } from "@mui/material/styles";
import { useId, useState } from "react";

import { formatBusinessDate } from "../ledger/format";
import { formatReportAmount } from "../reports/format";
import type {
  DiagnosisBalanceFacts,
  DiagnosisCashFlowDrivers,
  DiagnosisLifecycle,
  DiagnosisScenario,
  DiagnosisScenarioReason,
} from "./model";

/**
 * financial-diagnosis T5 (S4–S7, S15–S16) — presentational panel for
 * weekly income/expense drivers, the real current balance and the 30-day
 * statistical projection. Scenario series are exactly the model's
 * optimal=p90 / medium=p50 / bad=p20 bands and are labelled as illustrative
 * statistics, never certainties. Weekly bars are rendered only from paired,
 * real driver observations; unavailable scenario income/expense fields stay
 * explicitly unavailable instead of becoming zeros. Desktop probes are
 * keyboard-focusable disclosure controls with tooltips, while narrow
 * viewports use a compact SVG variant with no horizontal scrolling. Every
 * user-facing string (including dynamic aria descriptions) arrives through
 * the typed `copy` contract so the integration can localize centrally.
 */

export type ProjectionScenarioKey = DiagnosisScenario["key"];
export type ProjectionSourceBand = DiagnosisScenario["sourceBand"];

/**
 * One real weekly driver observation (financial-diagnosis T12, S18/S19):
 * the ISO bucket bounds intersected with the report period, the honest
 * partial flag and a decimal-string amount (INV-DIN-03). It deliberately
 * carries no label — week labels are formatted in frontend with `Intl`
 * from `from`/`to` at render time, never serialized by any backend.
 */
export interface ProjectionDriverObservation {
  readonly from: string; // YYYY-MM-DD inclusive, intersected with period
  readonly to: string; // YYYY-MM-DD inclusive, intersected with period
  readonly isPartial: boolean;
  readonly amount: string;
}

/**
 * Driver input consumed by the panel — exactly the T2 model union. The
 * available variant pairs income and expense observations one-to-one by
 * ISO week bounds; the insufficient variant is the honest S15 fallback
 * rendered instead of synthesized bars.
 */
export type ProjectionCashFlowDriversInput =
  | DiagnosisCashFlowDrivers
  | {
      readonly availability: "available";
      readonly reason: null;
      readonly income: readonly ProjectionDriverObservation[];
      readonly expense: readonly ProjectionDriverObservation[];
    };

/**
 * Scenario input consumed by the panel. It keeps the T2 model shape but
 * widens the two cash-flow fields so a future model can pass real values;
 * the current null/insufficient shape remains assignable unchanged.
 */
export type ProjectionScenarioInput = Omit<
  DiagnosisScenario,
  | "projectedIncome"
  | "projectedExpense"
  | "cashFlowProjectionAvailability"
> & {
  readonly projectedIncome: string | null;
  readonly projectedExpense: string | null;
  readonly cashFlowProjectionAvailability: "available" | "insufficient";
};

export type ProjectionScenariosInput =
  | {
      readonly availability: "available";
      readonly reason: null;
      readonly items: readonly ProjectionScenarioInput[];
    }
  | {
      readonly availability: "insufficient";
      readonly reason: DiagnosisScenarioReason;
      readonly items: readonly [];
    };

export interface ProjectionChartDescriptionArgs {
  readonly currentBalance: string;
  readonly finalBalances: Readonly<Record<ProjectionScenarioKey, string>>;
  readonly driversAvailable: boolean;
}

export interface ProjectionProbeTextArgs {
  readonly scenarioLabel: string;
  readonly sourceBand: ProjectionSourceBand;
  readonly date: string;
  readonly balance: string;
}

export interface ProjectionDriverTextArgs {
  readonly weekLabel: string;
  readonly kindLabel: string;
  readonly amount: string;
  /**
   * True when the bucket is clipped by the period bounds (the
   * in-progress current week included). The label already carries the
   * exact truncated range; the flag lets the integration localize an
   * explicit partial-week marking.
   */
  readonly isPartial: boolean;
}

export interface ProjectionSectionCopy {
  readonly title: string;
  readonly hint: string;
  readonly tag: string;
  readonly statisticalNote: string;
  readonly loadingLabel: string;
  readonly errorTitle: string;
  readonly emptyTitle: string;
  readonly emptyBody: string;
  readonly insufficientScenariosTitle: string;
  readonly insufficientScenariosBody: string;
  readonly insufficientDrivers: string;
  readonly chartAriaLabel: string;
  readonly currentBalanceLabel: string;
  readonly projectionLabel: string;
  readonly driverChartLabel: string;
  readonly linesLegendLabel: string;
  readonly barsLegendLabel: string;
  readonly realBalanceLabel: string;
  readonly incomeLabel: string;
  readonly expenseLabel: string;
  readonly netFlowNote: string;
  readonly scenarioCardsAriaLabel: string;
  readonly projectedIncomeLabel: string;
  readonly projectedExpenseLabel: string;
  readonly unavailableLabel: string;
  readonly netFlowLabel: string;
  readonly finalBalanceLabel: string;
  readonly statisticalBandNoun: string;
  readonly scenarioNames: Readonly<Record<ProjectionScenarioKey, string>>;
  readonly horizonLabel: (days: number) => string;
  readonly chartDescription: (
    args: ProjectionChartDescriptionArgs,
  ) => string;
  readonly mobileChartDescription: (
    args: ProjectionChartDescriptionArgs,
  ) => string;
  readonly currentProbeLabel: (balance: string) => string;
  readonly scenarioProbeLabel: (args: ProjectionProbeTextArgs) => string;
  readonly driverBarLabel: (args: ProjectionDriverTextArgs) => string;
}

/** Copy input accepted by the component: every field is overridable. */
export type ProjectionSectionCopyInput = Partial<
  Omit<ProjectionSectionCopy, "scenarioNames">
> & {
  readonly scenarioNames?: Partial<
    Readonly<Record<ProjectionScenarioKey, string>>
  >;
};

function defaultChartDescription({
  currentBalance,
  finalBalances,
  driversAvailable,
}: ProjectionChartDescriptionArgs): string {
  const scenarios = `óptimo ${finalBalances.optimal}, medio ${finalBalances.medium} y malo ${finalBalances.bad}`;
  const projection = `La línea parte del saldo real actual ${currentBalance}. Desde hoy se proyectan tres escenarios a 30 días: ${scenarios}.`;
  return driversAvailable
    ? `Las barras comparan ingresos y gastos por semana. ${projection}`
    : `No hay serie semanal suficiente de ingresos y gastos. ${projection}`;
}

/** Spanish defaults aligned with the artboard voice (S4/S5 exact phrases). */
export const defaultProjectionSectionCopy: ProjectionSectionCopy = {
  title: "Ingresos, gastos y saldo proyectado",
  hint: "Barras: ingresos vs. gastos semanales · líneas y tarjetas: saldo, ingresos y gastos proyectados",
  tag: "Proyección ilustrativa",
  statisticalNote:
    "Óptimo=p90, Medio=p50 y Malo=p20: bandas estadísticas, no certezas.",
  loadingLabel: "Cargando proyección…",
  errorTitle: "No se pudo cargar la proyección.",
  emptyTitle: "No hay movimientos suficientes para proyectar el saldo.",
  emptyBody:
    "Cuando existan datos confirmados suficientes, esta vista mostrará el saldo y sus escenarios.",
  insufficientScenariosTitle: "Proyección de saldo no disponible",
  insufficientScenariosBody:
    "No existen las tres bandas estadísticas completas o falta el saldo actual; no se muestran escenarios parciales ni cifras inventadas.",
  insufficientDrivers:
    "Serie semanal de ingresos y gastos no disponible; no se muestran barras para evitar inventar datos.",
  chartAriaLabel:
    "Ingresos y gastos semanales con proyección de saldo a 30 días",
  currentBalanceLabel: "Saldo actual",
  projectionLabel: "Proyección 30 días",
  driverChartLabel: "Ingresos vs. gastos semanales",
  linesLegendLabel: "Leyenda de líneas",
  barsLegendLabel: "Leyenda de barras",
  realBalanceLabel: "Saldo real",
  incomeLabel: "Ingresos",
  expenseLabel: "Gastos",
  netFlowNote:
    "El flujo neto permanece en las cards; las proyecciones son ilustrativas.",
  scenarioCardsAriaLabel: "Proyección de ingresos y gastos a 30 días",
  projectedIncomeLabel: "Ingresos proyectados",
  projectedExpenseLabel: "Gastos proyectados",
  unavailableLabel: "No disponible",
  netFlowLabel: "Flujo",
  finalBalanceLabel: "saldo final",
  statisticalBandNoun: "banda estadística",
  scenarioNames: { optimal: "Óptimo", medium: "Medio", bad: "Malo" },
  horizonLabel: (days) => `${days} días`,
  chartDescription: defaultChartDescription,
  mobileChartDescription: (args) =>
    `Versión compacta sin scroll horizontal. ${defaultChartDescription(args)}`,
  currentProbeLabel: (balance) => `Saldo actual: ${balance}`,
  scenarioProbeLabel: ({ scenarioLabel, sourceBand, date, balance }) =>
    `${date}, escenario ${scenarioLabel.toLowerCase()} (${sourceBand}): saldo ${balance}`,
  driverBarLabel: ({ weekLabel, kindLabel, amount, isPartial }) =>
    isPartial
      ? `${weekLabel} (semana parcial): ${kindLabel.toLowerCase()} ${amount}`
      : `${weekLabel}: ${kindLabel.toLowerCase()} ${amount}`,
};

function mergeCopy(
  input: ProjectionSectionCopyInput | undefined,
): ProjectionSectionCopy {
  return {
    ...defaultProjectionSectionCopy,
    ...input,
    scenarioNames: {
      ...defaultProjectionSectionCopy.scenarioNames,
      ...input?.scenarioNames,
    },
  };
}

export interface ProjectionSectionProps {
  /** Lifecycle already resolved by the diagnosis view model/page. */
  readonly lifecycle: DiagnosisLifecycle;
  /** Currency-scoped current balance facts from the view model. */
  readonly balance: DiagnosisBalanceFacts;
  /** T2 insufficient state, or a future truthful paired weekly series. */
  readonly cashFlowDrivers: ProjectionCashFlowDriversInput;
  /** Scenario bands exactly as derived by the model (p90/p50/p20). */
  readonly scenarios: ProjectionScenariosInput;
  readonly currency: string;
  readonly locale: string;
  /** Optional integration-supplied detail shown in the error branch. */
  readonly error?: string | null;
  readonly copy?: ProjectionSectionCopyInput;
}

interface ProjectionWeek {
  readonly from: string;
  readonly to: string;
  readonly isPartial: boolean;
  readonly income: string;
  readonly expense: string;
  readonly incomeValue: number;
  readonly expenseValue: number;
}

/** Parses a YYYY-MM-DD ISO day as a local date — never UTC-shifted. */
function parseIsoDayLocal(iso: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

/**
 * Formats the week label with `Intl` from the ISO bucket bounds (S19).
 * The range is exact: a partial week clipped by the period honestly
 * shows its truncated bounds. Falls back to the raw ISO bounds when
 * the locale or range formatting is unavailable.
 */
export function formatWeekRangeLabel(
  from: string,
  to: string,
  locale: string,
): string {
  const fromDate = parseIsoDayLocal(from);
  const toDate = parseIsoDayLocal(to);
  if (!fromDate || !toDate) return `${from} – ${to}`;
  try {
    const format = new Intl.DateTimeFormat(locale, {
      day: "numeric",
      month: "short",
    });
    if (typeof format.formatRange === "function") {
      return format.formatRange(fromDate, toDate);
    }
    return `${format.format(fromDate)} – ${format.format(toDate)}`;
  } catch {
    return `${from} – ${to}`;
  }
}

interface ChartPoint {
  readonly date: string;
  readonly balance: string;
  readonly x: number;
  readonly y: number;
}

interface ChartScenario {
  readonly key: ProjectionScenarioKey;
  readonly sourceBand: ProjectionSourceBand;
  readonly color: string;
  readonly points: readonly ChartPoint[];
  readonly finalBalance: string;
  readonly path: string;
}

interface ChartModel {
  readonly current: {
    readonly balance: string;
    readonly x: number;
    readonly y: number;
  };
  readonly scenarios: readonly ChartScenario[];
}

interface ChartGeometry {
  readonly width: number;
  readonly height: number;
  readonly plotTop: number;
  readonly plotBottom: number;
  readonly plotLeft: number;
  readonly plotRight: number;
  readonly currentX: number;
  readonly projectionStartX: number;
  readonly projectionLabelY: number;
  readonly barTop: number;
  readonly barBottom: number;
  readonly barLeft: number;
  readonly barRight: number;
  readonly barTitleY: number;
  readonly barLabelY: number;
  readonly axisFontSize: number;
  readonly valueFontSize: number;
  readonly barWidth: number;
}

// T13 (L41): the driver band (title, bars, week labels) is shifted down
// uniformly and the canvas grows by the same delta so the axis-row label
// "Saldo actual" (plotBottom + 20) and the driver chart title are clearly
// separated — desktop baseline gap 25px (was 7px, glyph boxes overlapping),
// mobile 30px (was 18px, cramped). Every internal spacing of the band is
// unchanged; no data or plotting behavior changes.
const DESKTOP_GEOMETRY: ChartGeometry = {
  width: 680,
  height: 358,
  plotTop: 34,
  plotBottom: 180,
  plotLeft: 52,
  plotRight: 650,
  currentX: 82,
  projectionStartX: 168,
  projectionLabelY: 22,
  barTop: 236,
  barBottom: 296,
  barLeft: 66,
  barRight: 646,
  barTitleY: 225,
  barLabelY: 322,
  axisFontSize: 11,
  valueFontSize: 10,
  barWidth: 12,
};

const MOBILE_GEOMETRY: ChartGeometry = {
  width: 340,
  height: 322,
  plotTop: 32,
  plotBottom: 132,
  plotLeft: 32,
  plotRight: 326,
  currentX: 44,
  projectionStartX: 148,
  projectionLabelY: 16,
  barTop: 212,
  barBottom: 272,
  barLeft: 34,
  barRight: 326,
  barTitleY: 182,
  barLabelY: 290,
  axisFontSize: 10,
  valueFontSize: 9,
  barWidth: 7,
};

const SCENARIO_ORDER = ["optimal", "medium", "bad"] as const;
const EXPECTED_SOURCE_BAND: Readonly<
  Record<ProjectionScenarioKey, ProjectionSourceBand>
> = { optimal: "p90", medium: "p50", bad: "p20" };

function finiteDecimal(decimal: string): number | null {
  const value = Number(decimal);
  return Number.isFinite(value) ? value : null;
}

function money(decimal: string, currency: string, locale: string): string {
  return formatReportAmount(decimal, currency, locale);
}

function compactMoney(
  decimal: string,
  currency: string,
  locale: string,
): string {
  const value = finiteDecimal(decimal);
  if (value === null) return decimal;
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(value);
  } catch {
    return decimal;
  }
}

/** Exact decimal subtraction for display; no binary floating-point money math. */
function subtractDecimalStrings(left: string, right: string): string | null {
  const parse = (value: string) => {
    const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value);
    if (!match) return null;
    return {
      negative: match[1] === "-",
      integer: match[2]!,
      fraction: match[3] ?? "",
    };
  };
  const a = parse(left);
  const b = parse(right);
  if (!a || !b) return null;
  const scale = Math.max(a.fraction.length, b.fraction.length);
  const factor = 10n ** BigInt(scale);
  const toInteger = (part: NonNullable<typeof a>) => {
    const integer = BigInt(part.integer) * factor;
    const fraction = BigInt(
      (part.fraction + "0".repeat(scale)).slice(0, scale) || "0",
    );
    return (part.negative ? -1n : 1n) * (integer + fraction);
  };
  const difference = toInteger(a) - toInteger(b);
  const negative = difference < 0n;
  const absolute = negative ? -difference : difference;
  const integer = absolute / factor;
  const fraction = (absolute % factor).toString().padStart(scale, "0");
  return `${negative ? "-" : ""}${integer.toString()}${scale > 0 ? `.${fraction}` : ""}`;
}

function signedMoney(
  decimal: string,
  currency: string,
  locale: string,
): string {
  const formatted = money(decimal, currency, locale);
  return decimal.startsWith("-") || decimal.startsWith("0")
    ? formatted
    : `+${formatted}`;
}

function pairedWeeks(
  drivers: ProjectionCashFlowDriversInput,
): readonly ProjectionWeek[] | null {
  if (drivers.availability !== "available") return null;
  if (
    drivers.income.length === 0 ||
    drivers.income.length !== drivers.expense.length
  ) {
    return null;
  }
  const weeks: ProjectionWeek[] = [];
  for (let index = 0; index < drivers.income.length; index += 1) {
    const income = drivers.income[index]!;
    const expense = drivers.expense[index]!;
    // The series must pair one-to-one on the exact ISO bucket bounds;
    // any mismatch is rejected honestly instead of pairing wrong weeks.
    if (
      income.from !== expense.from ||
      income.to !== expense.to ||
      income.isPartial !== expense.isPartial
    ) {
      return null;
    }
    const incomeValue = finiteDecimal(income.amount);
    const expenseValue = finiteDecimal(expense.amount);
    if (incomeValue === null || expenseValue === null) return null;
    weeks.push({
      from: income.from,
      to: income.to,
      isPartial: income.isPartial,
      income: income.amount,
      expense: expense.amount,
      incomeValue,
      expenseValue,
    });
  }
  return weeks;
}

function orderedCompleteScenarios(
  input: ProjectionScenariosInput,
): readonly ProjectionScenarioInput[] | null {
  if (input.availability !== "available" || input.items.length !== 3) {
    return null;
  }
  const byKey = new Map(input.items.map((scenario) => [scenario.key, scenario]));
  if (byKey.size !== 3) return null;
  const ordered: ProjectionScenarioInput[] = [];
  for (const key of SCENARIO_ORDER) {
    const scenario = byKey.get(key);
    if (
      !scenario ||
      scenario.points.length === 0 ||
      scenario.sourceBand !== EXPECTED_SOURCE_BAND[key]
    ) {
      return null;
    }
    ordered.push(scenario);
  }
  const pointCount = ordered[0]!.points.length;
  if (!ordered.every((scenario) => scenario.points.length === pointCount)) {
    return null;
  }
  for (const scenario of ordered) {
    if (
      finiteDecimal(scenario.finalBalance) === null ||
      scenario.points.some((point) => finiteDecimal(point.balance) === null)
    ) {
      return null;
    }
  }
  return ordered;
}

function buildChartModel(
  scenarios: readonly ProjectionScenarioInput[],
  currentBalance: string,
  geometry: ChartGeometry,
  colors: Readonly<Record<ProjectionScenarioKey, string>>,
): ChartModel | null {
  const currentValue = finiteDecimal(currentBalance);
  if (currentValue === null) return null;
  const count = scenarios[0]?.points.length ?? 0;
  if (count === 0) return null;

  const values = [currentValue];
  for (const scenario of scenarios) {
    for (const point of scenario.points) {
      const value = finiteDecimal(point.balance);
      if (value === null) return null;
      values.push(value);
    }
  }
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (min === max) {
    min -= 1;
    max += 1;
  } else {
    const padding = (max - min) * 0.08;
    min -= padding;
    max += padding;
  }

  const yFor = (value: number) =>
    geometry.plotBottom -
    ((value - min) / (max - min)) *
      (geometry.plotBottom - geometry.plotTop);
  const projectionEndX = geometry.plotRight - 16;
  const xFor = (index: number) =>
    count === 1
      ? projectionEndX
      : geometry.projectionStartX +
        (index / (count - 1)) *
          (projectionEndX - geometry.projectionStartX);

  const current = {
    balance: currentBalance,
    x: geometry.currentX,
    y: yFor(currentValue),
  };
  const chartScenarios = scenarios.map((scenario) => {
    const points = scenario.points.map((point, index) => ({
      date: point.date,
      balance: point.balance,
      x: xFor(index),
      y: yFor(finiteDecimal(point.balance)!),
    }));
    const path = [
      `M${current.x.toFixed(2)} ${current.y.toFixed(2)}`,
      ...points.map(
        (point) => `L${point.x.toFixed(2)} ${point.y.toFixed(2)}`,
      ),
    ].join(" ");
    return {
      key: scenario.key,
      sourceBand: scenario.sourceBand,
      color: colors[scenario.key],
      points,
      finalBalance: scenario.finalBalance,
      path,
    };
  });
  return { current, scenarios: chartScenarios };
}

function probeIndexes(pointCount: number): readonly number[] {
  if (pointCount >= 30) return [9, 19, pointCount - 1];
  if (pointCount >= 3) {
    return [...new Set([0, Math.floor((pointCount - 1) / 2), pointCount - 1])];
  }
  return [pointCount - 1];
}

interface RenderProbe {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly color: string;
  readonly label: string;
}

function Legend({
  label,
  items,
  note,
}: {
  readonly label: string;
  readonly items: ReadonlyArray<{ readonly color: string; readonly label: string }>;
  readonly note?: string;
}) {
  return (
    <Box
      aria-label={label}
      sx={{
        display: "flex",
        flexWrap: "wrap",
        gap: { xs: 0.75, md: "9px 16px" },
        mt: 0.75,
        color: "text.secondary",
        fontSize: { xs: 11, md: 12 },
      }}
    >
      {items.map((item) => (
        <Box
          component="span"
          key={item.label}
          sx={{ display: "inline-flex", alignItems: "center", gap: 0.75 }}
        >
          <Box
            component="span"
            aria-hidden
            sx={{
              width: 10,
              height: 10,
              borderRadius: "3px",
              bgcolor: item.color,
              flex: "0 0 auto",
            }}
          />
          {item.label}
        </Box>
      ))}
      {note ? <Box component="span">{note}</Box> : null}
    </Box>
  );
}

function DriverBars({
  weeks,
  geometry,
  copy,
  currency,
  locale,
  theme,
}: {
  readonly weeks: readonly ProjectionWeek[] | null;
  readonly geometry: ChartGeometry;
  readonly copy: ProjectionSectionCopy;
  readonly currency: string;
  readonly locale: string;
  readonly theme: Theme;
}) {
  if (!weeks || weeks.length === 0) return null;
  const maximum = Math.max(
    ...weeks.flatMap((week) => [week.incomeValue, week.expenseValue]),
    1,
  );
  const usableWidth = geometry.barRight - geometry.barLeft;
  const groupWidth = usableWidth / weeks.length;
  const heightFor = (value: number) =>
    (value / maximum) * (geometry.barBottom - geometry.barTop);
  const gap = geometry.barWidth <= 7 ? 3 : 4;

  return (
    <>
      <text
        x={geometry.barLeft - 14}
        y={geometry.barTitleY}
        fill="currentColor"
        fontSize={geometry.axisFontSize}
        fontWeight={800}
      >
        {copy.driverChartLabel}
      </text>
      {[0, 0.5, 1].map((ratio) => {
        const y =
          geometry.barBottom -
          ratio * (geometry.barBottom - geometry.barTop);
        return (
          <line
            key={ratio}
            x1={geometry.barLeft - 14}
            x2={geometry.barRight}
            y1={y}
            y2={y}
            stroke={theme.palette.divider}
            opacity={ratio === 0 ? 1 : 0.55}
          />
        );
      })}
      {weeks.map((week, index) => {
        const center = geometry.barLeft + groupWidth * (index + 0.5);
        const incomeHeight = heightFor(week.incomeValue);
        const expenseHeight = heightFor(week.expenseValue);
        const incomeX = center - geometry.barWidth - gap / 2;
        const expenseX = center + gap / 2;
        // S19: the label is formatted in frontend with Intl from the
        // ISO bounds — a partial week honestly shows its truncated
        // range, and its bars are visually dimmed plus machine-marked
        // so the clipped week is never read as a full one.
        const weekLabel = formatWeekRangeLabel(week.from, week.to, locale);
        return (
          <g key={`${week.from}-${week.to}-${index}`}>
            <rect
              data-part="driver-bar"
              data-driver-kind="income"
              data-partial={week.isPartial ? "true" : "false"}
              aria-label={copy.driverBarLabel({
                weekLabel,
                kindLabel: copy.incomeLabel,
                amount: money(week.income, currency, locale),
                isPartial: week.isPartial,
              })}
              x={incomeX}
              y={geometry.barBottom - incomeHeight}
              width={geometry.barWidth}
              height={incomeHeight}
              rx={geometry.barWidth <= 7 ? 3 : 5}
              fill={theme.palette.success.main}
              opacity={week.isPartial ? 0.55 : 1}
            />
            <rect
              data-part="driver-bar"
              data-driver-kind="expense"
              data-partial={week.isPartial ? "true" : "false"}
              aria-label={copy.driverBarLabel({
                weekLabel,
                kindLabel: copy.expenseLabel,
                amount: money(week.expense, currency, locale),
                isPartial: week.isPartial,
              })}
              x={expenseX}
              y={geometry.barBottom - expenseHeight}
              width={geometry.barWidth}
              height={expenseHeight}
              rx={geometry.barWidth <= 7 ? 3 : 5}
              fill={theme.palette.error.main}
              opacity={week.isPartial ? 0.5 : 0.88}
            />
            <text
              x={center}
              y={geometry.barLabelY}
              textAnchor="middle"
              fill="currentColor"
              fontSize={geometry.axisFontSize}
              opacity={week.isPartial ? 0.75 : 1}
            >
              {weekLabel}
            </text>
          </g>
        );
      })}
    </>
  );
}

function ProjectionChart({
  model,
  weeks,
  scenarios,
  geometry,
  compact,
  copy,
  currency,
  locale,
}: {
  readonly model: ChartModel;
  readonly weeks: readonly ProjectionWeek[] | null;
  readonly scenarios: readonly ProjectionScenarioInput[];
  readonly geometry: ChartGeometry;
  readonly compact: boolean;
  readonly copy: ProjectionSectionCopy;
  readonly currency: string;
  readonly locale: string;
}) {
  const theme = useTheme();
  const titleId = useId();
  const descId = useId();
  const tooltipId = useId();
  const [activeProbeId, setActiveProbeId] = useState<string | null>(null);

  const finalBalances = {
    optimal: money(
      scenarios.find((scenario) => scenario.key === "optimal")!.finalBalance,
      currency,
      locale,
    ),
    medium: money(
      scenarios.find((scenario) => scenario.key === "medium")!.finalBalance,
      currency,
      locale,
    ),
    bad: money(
      scenarios.find((scenario) => scenario.key === "bad")!.finalBalance,
      currency,
      locale,
    ),
  };
  const descriptionArgs: ProjectionChartDescriptionArgs = {
    currentBalance: money(model.current.balance, currency, locale),
    finalBalances,
    driversAvailable: weeks !== null && weeks.length > 0,
  };
  const description = compact
    ? copy.mobileChartDescription(descriptionArgs)
    : copy.chartDescription(descriptionArgs);

  const probes: RenderProbe[] = compact
    ? []
    : [
        {
          id: "current",
          x: model.current.x,
          y: model.current.y,
          color: theme.palette.primary.main,
          label: copy.currentProbeLabel(
            money(model.current.balance, currency, locale),
          ),
        },
        ...model.scenarios.flatMap((scenario) =>
          probeIndexes(scenario.points.length).map((pointIndex) => {
            const point = scenario.points[pointIndex]!;
            return {
              id: `${scenario.key}-${pointIndex}`,
              x: point.x,
              y: point.y,
              color: scenario.color,
              label: copy.scenarioProbeLabel({
                scenarioLabel: copy.scenarioNames[scenario.key],
                sourceBand: scenario.sourceBand,
                date: formatBusinessDate(point.date, locale),
                balance: money(point.balance, currency, locale),
              }),
            };
          }),
        ),
      ];
  const activeProbe = probes.find((probe) => probe.id === activeProbeId) ?? null;
  const hideProbe = (id: string) =>
    setActiveProbeId((current) => (current === id ? null : current));
  const tooltipTransform =
    activeProbe === null
      ? "translate(-50%, -125%)"
      : activeProbe.x < 120
        ? "translate(0, -125%)"
        : activeProbe.x > geometry.width - 120
          ? "translate(-100%, -125%)"
          : "translate(-50%, -125%)";

  return (
    <Box
      data-part="projection-chart"
      sx={{ position: "relative", width: "100%", maxWidth: "100%", mb: 1 }}
    >
      <Box
        component="svg"
        data-chart-variant={compact ? "mobile" : "desktop"}
        viewBox={`0 0 ${geometry.width} ${geometry.height}`}
        role="img"
        aria-label={copy.chartAriaLabel}
        aria-describedby={descId}
        sx={{
          display: "block",
          width: "100%",
          height: "auto",
          color: "text.secondary",
          overflow: "visible",
        }}
      >
        <title id={titleId}>{copy.chartAriaLabel}</title>
        <desc id={descId}>{description}</desc>
        <rect
          x={geometry.projectionStartX - 18}
          y={geometry.plotTop - 14}
          width={
            geometry.plotRight - geometry.projectionStartX + 18
          }
          height={geometry.plotBottom - geometry.plotTop + 22}
          rx={compact ? 10 : 14}
          fill={theme.palette.primary.main}
          opacity={0.07}
        />
        <text
          x={geometry.projectionStartX - 4}
          y={geometry.projectionLabelY}
          fill="currentColor"
          fontSize={geometry.axisFontSize}
        >
          {copy.projectionLabel}
        </text>
        <text
          x={geometry.plotLeft}
          y={geometry.projectionLabelY}
          fill="currentColor"
          fontSize={geometry.axisFontSize}
          fontWeight={800}
        >
          {copy.currentBalanceLabel}
        </text>

        {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
          const y =
            geometry.plotBottom -
            ratio * (geometry.plotBottom - geometry.plotTop);
          return (
            <line
              key={ratio}
              x1={geometry.plotLeft}
              x2={geometry.plotRight}
              y1={y}
              y2={y}
              stroke={theme.palette.divider}
              opacity={ratio === 0 ? 1 : 0.55}
            />
          );
        })}

        {model.scenarios.map((scenario) => (
          <g key={scenario.key}>
            <path
              data-part="scenario-series"
              data-scenario-series={scenario.key}
              d={scenario.path}
              fill="none"
              stroke={scenario.color}
              strokeWidth={compact ? 2.5 : 3}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={compact ? "5 5" : "7 6"}
            />
            {scenario.points.map((point, index) => {
              if (!probeIndexes(scenario.points.length).includes(index)) {
                return null;
              }
              return (
                <circle
                  key={`${scenario.key}-${point.date}-${index}`}
                  cx={point.x}
                  cy={point.y}
                  r={
                    index === scenario.points.length - 1
                      ? compact
                        ? 3.5
                        : 4
                      : compact
                        ? 2.4
                        : 3
                  }
                  fill={scenario.color}
                />
              );
            })}
            <text
              x={geometry.plotRight}
              y={scenario.points[scenario.points.length - 1]!.y - 5}
              textAnchor="end"
              fill="currentColor"
              fontSize={geometry.valueFontSize}
              fontWeight={800}
            >
              {compact
                ? compactMoney(scenario.finalBalance, currency, locale)
                : `${copy.scenarioNames[scenario.key]} ${compactMoney(scenario.finalBalance, currency, locale)}`}
            </text>
          </g>
        ))}

        <circle
          cx={model.current.x}
          cy={model.current.y}
          r={compact ? 4 : 5}
          fill={theme.palette.primary.main}
        />
        <text
          x={model.current.x}
          y={geometry.plotBottom + 20}
          textAnchor="middle"
          fill="currentColor"
          fontSize={geometry.axisFontSize}
        >
          {copy.currentBalanceLabel}
        </text>
        {model.scenarios[0]?.points.map((point, index) => {
          if (
            index !== 0 &&
            index !== Math.floor((model.scenarios[0]!.points.length - 1) / 2) &&
            index !== model.scenarios[0]!.points.length - 1
          ) {
            return null;
          }
          return (
            <text
              key={point.date}
              x={point.x}
              y={geometry.plotBottom + 20}
              textAnchor="middle"
              fill="currentColor"
              fontSize={geometry.axisFontSize}
            >
              {formatBusinessDate(point.date, locale)}
            </text>
          );
        })}

        <DriverBars
          weeks={weeks}
          geometry={geometry}
          copy={copy}
          currency={currency}
          locale={locale}
          theme={theme}
        />
      </Box>

      {probes.map((probe) => (
        <Box
          component="button"
          type="button"
          key={probe.id}
          data-part="projection-probe"
          aria-label={probe.label}
          aria-describedby={activeProbeId === probe.id ? tooltipId : undefined}
          tabIndex={0}
          onFocus={() => setActiveProbeId(probe.id)}
          onBlur={() => hideProbe(probe.id)}
          onPointerEnter={() => setActiveProbeId(probe.id)}
          onPointerLeave={() => hideProbe(probe.id)}
          onClick={() =>
            setActiveProbeId((current) =>
              current === probe.id ? null : probe.id,
            )
          }
          sx={{
            position: "absolute",
            left: `${(probe.x / geometry.width) * 100}%`,
            top: `${(probe.y / geometry.height) * 100}%`,
            width: compact ? 0 : 24,
            height: compact ? 0 : 24,
            p: 0,
            transform: "translate(-50%, -50%)",
            border: "2px solid transparent",
            borderRadius: "50%",
            bgcolor: "transparent",
            cursor: "pointer",
            "&:hover, &:focus-visible": {
              borderColor: probe.color,
              bgcolor: "background.paper",
              outline: "none",
            },
          }}
        />
      ))}
      <Box
        data-part="projection-tooltip"
        id={tooltipId}
        role="status"
        hidden={activeProbe === null}
        sx={{
          position: "absolute",
          zIndex: 3,
          left: `${((activeProbe?.x ?? 0) / geometry.width) * 100}%`,
          top: `${((activeProbe?.y ?? 0) / geometry.height) * 100}%`,
          transform: tooltipTransform,
          maxWidth: 200,
          pointerEvents: "none",
          bgcolor: "grey.900",
          color: "common.white",
          borderRadius: "10px",
          px: 1.25,
          py: 0.75,
          fontSize: 12,
          fontWeight: 700,
          boxShadow: 6,
        }}
      >
        {activeProbe?.label ?? ""}
      </Box>
    </Box>
  );
}

function ScenarioCard({
  scenario,
  copy,
  currency,
  locale,
  borderColor,
}: {
  readonly scenario: ProjectionScenarioInput;
  readonly copy: ProjectionSectionCopy;
  readonly currency: string;
  readonly locale: string;
  readonly borderColor: string;
}) {
  const titleId = useId();
  const formatOptional = (decimal: string | null) =>
    decimal === null ? copy.unavailableLabel : money(decimal, currency, locale);
  const netFlow =
    scenario.cashFlowProjectionAvailability === "available" &&
    scenario.projectedIncome !== null &&
    scenario.projectedExpense !== null
      ? subtractDecimalStrings(
          scenario.projectedIncome,
          scenario.projectedExpense,
        )
      : null;

  return (
    <Paper
      component="article"
      variant="outlined"
      aria-labelledby={titleId}
      sx={{
        borderRadius: "14px",
        borderTop: "3px solid",
        borderTopColor: borderColor,
        bgcolor: "background.default",
        px: 1.375,
        py: 1.25,
        display: "grid",
        gap: 0.5,
      }}
    >
      <Box
        sx={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 1,
        }}
      >
        <Typography
          component="h3"
          id={titleId}
          sx={{ m: 0, fontSize: 12, fontWeight: 800 }}
        >
          {copy.scenarioNames[scenario.key]}
        </Typography>
        <Chip
          size="small"
          variant="outlined"
          label={copy.horizonLabel(scenario.points.length)}
        />
      </Box>
      <Typography variant="caption" color="text.secondary">
        {copy.statisticalBandNoun} {scenario.sourceBand}
      </Typography>
      <Typography variant="body2" color="text.secondary">
        {copy.projectedIncomeLabel}: {formatOptional(scenario.projectedIncome)}
      </Typography>
      <Typography variant="body2" color="text.secondary">
        {copy.projectedExpenseLabel}: {formatOptional(scenario.projectedExpense)}
      </Typography>
      <Typography
        variant="body2"
        sx={{ fontWeight: 800, fontVariantNumeric: "tabular-nums" }}
      >
        {copy.netFlowLabel}:{" "}
        {netFlow === null
          ? copy.unavailableLabel
          : signedMoney(netFlow, currency, locale)}{" "}
        · {copy.finalBalanceLabel}: {money(scenario.finalBalance, currency, locale)}
      </Typography>
    </Paper>
  );
}

function DriverOnlyChart({
  weeks,
  compact,
  copy,
  currency,
  locale,
}: {
  readonly weeks: readonly ProjectionWeek[];
  readonly compact: boolean;
  readonly copy: ProjectionSectionCopy;
  readonly currency: string;
  readonly locale: string;
}) {
  const theme = useTheme();
  const geometry = compact ? MOBILE_GEOMETRY : DESKTOP_GEOMETRY;
  // T13: the crop window shifts down by the same delta as the driver
  // band so the driver-only variant keeps its original framing.
  const viewBox = compact ? "0 172 340 150" : "0 208 680 150";
  return (
    <Box
      component="svg"
      data-part="driver-only-chart"
      data-chart-variant={compact ? "mobile" : "desktop"}
      viewBox={viewBox}
      role="img"
      aria-label={copy.driverChartLabel}
      sx={{ display: "block", width: "100%", height: "auto", color: "text.secondary" }}
    >
      <title>{copy.driverChartLabel}</title>
      <DriverBars
        weeks={weeks}
        geometry={geometry}
        copy={copy}
        currency={currency}
        locale={locale}
        theme={theme}
      />
    </Box>
  );
}

function StatePanel({
  copy,
  lifecycle,
  error,
}: {
  readonly copy: ProjectionSectionCopy;
  readonly lifecycle: DiagnosisLifecycle;
  readonly error: string | null | undefined;
}) {
  if (lifecycle === "loading") {
    return (
      <Box>
        <Box role="status" sx={{ mb: 1.5 }}>
          {copy.loadingLabel}
        </Box>
        <Skeleton variant="rounded" height={220} />
        <Skeleton variant="rounded" height={86} sx={{ mt: 1.5 }} />
      </Box>
    );
  }
  if (lifecycle === "error") {
    return (
      <Alert severity="error">
        {copy.errorTitle}
        {error ? ` — ${error}` : ""}
      </Alert>
    );
  }
  if (lifecycle === "empty") {
    return (
      <Alert severity="info">
        {copy.emptyTitle} {copy.emptyBody}
      </Alert>
    );
  }
  return null;
}

/**
 * Presentational projection panel. It performs display formatting and exact
 * cash-flow subtraction only; it never reconstructs missing weekly series,
 * missing bands, or missing per-scenario income/expense values.
 */
export function ProjectionSection({
  lifecycle,
  balance,
  cashFlowDrivers,
  scenarios,
  currency,
  locale,
  error,
  copy: copyInput,
}: ProjectionSectionProps) {
  const copy = mergeCopy(copyInput);
  const theme = useTheme();
  const compact = useMediaQuery("(max-width:620px)");
  const titleId = useId();
  const scenarioColors: Readonly<Record<ProjectionScenarioKey, string>> = {
    optimal: theme.palette.success.main,
    medium: theme.palette.warning.main,
    bad: theme.palette.error.main,
  };

  const weeks = pairedWeeks(cashFlowDrivers);
  const orderedScenarios = orderedCompleteScenarios(scenarios);
  const canRenderScenarios =
    lifecycle === "ready" &&
    orderedScenarios !== null &&
    balance.availability === "available" &&
    balance.amount !== null;
  const geometry = compact ? MOBILE_GEOMETRY : DESKTOP_GEOMETRY;
  const chartModel = canRenderScenarios
    ? buildChartModel(
        orderedScenarios,
        balance.amount!,
        geometry,
        scenarioColors,
      )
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
        overflow: "hidden",
      }}
    >
      <Box
        sx={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          gap: 1.75,
          mb: 1.5,
        }}
      >
        <Box sx={{ minWidth: 0 }}>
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
        <Chip
          size="small"
          color="primary"
          variant="outlined"
          label={copy.tag}
          sx={{ flex: "0 0 auto", fontWeight: 800 }}
        />
      </Box>

      {lifecycle !== "ready" ? (
        <StatePanel copy={copy} lifecycle={lifecycle} error={error} />
      ) : chartModel && orderedScenarios ? (
        <>
          <Typography
            variant="body2"
            color="text.secondary"
            sx={{ mb: 1, fontSize: { xs: 11, md: 12 } }}
          >
            {copy.statisticalNote}
          </Typography>
          <ProjectionChart
            model={chartModel}
            weeks={weeks}
            scenarios={orderedScenarios}
            geometry={geometry}
            compact={compact}
            copy={copy}
            currency={currency}
            locale={locale}
          />
          {weeks === null ? (
            <Typography
              variant="body2"
              color="text.secondary"
              data-part="drivers-insufficient"
              sx={{ mt: 0.75, fontSize: { xs: 11, md: 12 } }}
            >
              {copy.insufficientDrivers}
            </Typography>
          ) : null}

          <Legend
            label={copy.linesLegendLabel}
            items={[
              {
                color: theme.palette.primary.main,
                label: copy.realBalanceLabel,
              },
              {
                color: scenarioColors.optimal,
                label: `${copy.scenarioNames.optimal} · p90`,
              },
              {
                color: scenarioColors.medium,
                label: `${copy.scenarioNames.medium} · p50`,
              },
              {
                color: scenarioColors.bad,
                label: `${copy.scenarioNames.bad} · p20`,
              },
            ]}
          />
          <Legend
            label={copy.barsLegendLabel}
            items={[
              { color: theme.palette.success.main, label: copy.incomeLabel },
              { color: theme.palette.error.main, label: copy.expenseLabel },
            ]}
            note={copy.netFlowNote}
          />

          <Box
            aria-label={copy.scenarioCardsAriaLabel}
            data-part="scenario-strip"
            data-layout={compact ? "single-column" : "three-column"}
            sx={{
              display: "grid",
              // S11 exact artboard breakpoint: scenarios stack only at
              // <=620px; tablet and desktop keep the three cards side
              // by side.
              gridTemplateColumns: compact
                ? "1fr"
                : "repeat(3, minmax(0, 1fr))",
              gap: { xs: 1, md: 1.25 },
              mt: 1.5,
            }}
          >
            {orderedScenarios.map((scenario) => (
              <ScenarioCard
                key={scenario.key}
                scenario={scenario}
                copy={copy}
                currency={currency}
                locale={locale}
                borderColor={scenarioColors[scenario.key]}
              />
            ))}
          </Box>
        </>
      ) : (
        <Box>
          <Alert severity="info" sx={{ mb: weeks === null ? 1.5 : 0 }}>
            {copy.insufficientScenariosTitle} — {copy.insufficientScenariosBody}
          </Alert>
          {weeks === null ? (
            <Typography
              variant="body2"
              color="text.secondary"
              data-part="drivers-insufficient"
            >
              {copy.insufficientDrivers}
            </Typography>
          ) : (
            <DriverOnlyChart
              weeks={weeks}
              compact={compact}
              copy={copy}
              currency={currency}
              locale={locale}
            />
          )}
        </Box>
      )}
    </Paper>
  );
}
