import { useQuery } from "@tanstack/react-query";
import {
  Box,
  Chip,
  MenuItem,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
  useMediaQuery,
  useTheme,
} from "@mui/material";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { errorMessage } from "../ledger/errors";
import { formatBusinessDate } from "../ledger/format";
import {
  amountCellSx,
  CardHeadline,
  EmptyState,
  ReportSection,
  RowStat,
  StackedRows,
  stackedCardSx,
  tablePaperSx,
} from "../reports/ReportSection";
import {
  formatReportAmount,
  formatReportPercent,
} from "../reports/format";
import { fetchForecast } from "./api";

/** Desktop breakpoint shared with the reports artboard (S12-6). */
const DESKTOP_QUERY = "(min-width:960px)";

/** Horizons the API contract admits (S2): 30-day default or 60. */
const HORIZON_OPTIONS = [30, 60] as const;
type ForecastHorizon = (typeof HORIZON_OPTIONS)[number];

interface Props {
  /** Resolved report currency — shared selector of the reports page. */
  currency: string;
  enabled: boolean;
  expanded: boolean;
  onToggle: () => void;
}

/**
 * Chart row: the view's decimal strings become Numbers here — the one
 * display-layer conversion a charting library needs (INV-DIN-03 keeps
 * floats off the wire, never off the canvas).
 */
interface ChartDay {
  readonly date: string;
  readonly p50: number;
  /** [P20, P90] range — recharts renders the band between them. */
  readonly band: readonly [number, number];
}

/**
 * T3 (S9) — probabilistic forecast timeline on the reports page: the
 * P20/P50/P90 balance bands over the 30/60-day horizon (band area +
 * median line, zero-crossing reference), P(balance<0) as the headline
 * metric, and per docs/02 the same band data as an accessible table
 * plus a one-line textual summary. Currency comes from the page's
 * shared selector; horizon is the section's own control.
 */
export function ForecastSection({
  currency,
  enabled,
  expanded,
  onToggle,
}: Props) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const desktop = useMediaQuery(DESKTOP_QUERY);
  const [horizonDays, setHorizonDays] = useState<ForecastHorizon>(30);

  const report = useQuery({
    queryKey: ["insights", "forecast", currency, horizonDays],
    queryFn: () => fetchForecast({ currency, horizonDays }),
    enabled,
  });

  const response = report.data;
  const forecast = response?.forecast;
  const money = (decimal: string) =>
    formatReportAmount(decimal, currency, i18n.language);
  const probability = forecast
    ? formatReportPercent(
        Number(forecast.probabilityBelowZero) * 100,
        i18n.language,
      )
    : null;
  const lastDay = forecast?.days[forecast.days.length - 1];

  const summary =
    forecast && probability
      ? `${probability} ${t("insights.forecast.summaryProbability")} · ${formatBusinessDate(forecast.window.from, i18n.language)} – ${formatBusinessDate(forecast.window.to, i18n.language)}`
      : null;

  const chartDays: ChartDay[] = (forecast?.days ?? []).map((day) => ({
    date: day.date,
    p50: Number(day.p50),
    band: [Number(day.p20), Number(day.p90)],
  }));

  const compactAxis = (value: number) =>
    new Intl.NumberFormat(i18n.language, {
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(value);

  return (
    <ReportSection
      title={t("insights.forecast.title")}
      period={undefined}
      expanded={expanded}
      onToggle={onToggle}
      summary={summary}
      loading={enabled && report.isLoading}
      error={report.isError ? errorMessage(report.error, t) : null}
      onRetry={() => void report.refetch()}
    >
      {forecast ? (
        forecast.days.length === 0 ? (
          <EmptyState text={t("insights.forecast.empty")} />
        ) : (
          <>
            <Box
              sx={{
                display: "flex",
                gap: 1.25,
                flexWrap: "wrap",
                alignItems: "center",
                mb: 1.5,
              }}
            >
              <TextField
                select
                size={desktop ? "small" : "medium"}
                label={t("insights.forecast.horizon")}
                value={horizonDays}
                onChange={(event) =>
                  setHorizonDays(Number(event.target.value) as ForecastHorizon)
                }
                sx={{ minWidth: 120 }}
              >
                {HORIZON_OPTIONS.map((days) => (
                  <MenuItem key={days} value={days}>
                    {t("insights.forecast.horizonOption", { days })}
                  </MenuItem>
                ))}
              </TextField>
              {response?.cached ? (
                <Chip
                  size="small"
                  variant="outlined"
                  label={t("insights.forecast.cached")}
                />
              ) : null}
            </Box>

            <Box
              sx={{
                display: "flex",
                gap: 1.5,
                flexWrap: "wrap",
                alignItems: "stretch",
                mb: 1.5,
              }}
            >
              <Paper
                variant="outlined"
                sx={{ borderRadius: "12px", px: 1.5, py: 1.25 }}
              >
                <Typography
                  variant="caption"
                  color="text.secondary"
                  sx={{ display: "block" }}
                >
                  {t("insights.forecast.probability")}
                </Typography>
                <Typography
                  sx={{
                    fontWeight: 700,
                    fontSize: 18,
                    fontVariantNumeric: "tabular-nums",
                    color:
                      forecast.negativeTrajectories > 0
                        ? "error.main"
                        : "success.main",
                  }}
                >
                  {probability}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {t("insights.forecast.negativeTrajectories", {
                    negative: forecast.negativeTrajectories,
                    total: forecast.trajectories,
                  })}
                </Typography>
              </Paper>
            </Box>

            {/* docs/02 (S9): the chart's textual equivalent — the
                horizon-end median plus the negative-balance odds. */}
            <Typography
              variant="body2"
              data-part="forecast-text-summary"
              sx={{ mb: 1.5 }}
            >
              {t("insights.forecast.textSummary", {
                day: forecast.horizonDays,
                amount: lastDay ? money(lastDay.p50) : "—",
                probability: probability ?? "—",
              })}
            </Typography>

            <Box
              data-part="forecast-chart"
              role="img"
              aria-label={t("insights.forecast.chartAria")}
              sx={{ overflowX: "auto", mb: 1.5 }}
            >
              <AreaChart
                width={desktop ? 760 : 520}
                height={260}
                data={chartDays}
                margin={{ top: 8, right: 16, bottom: 0, left: 8 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke={theme.palette.divider}
                />
                <XAxis
                  dataKey="date"
                  tickFormatter={(date: string) =>
                    formatBusinessDate(date, i18n.language)
                  }
                  fontSize={11}
                  tickLine={false}
                  minTickGap={24}
                />
                <YAxis
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  width={56}
                  tickFormatter={compactAxis}
                />
                <Tooltip
                  labelFormatter={(date) =>
                    formatBusinessDate(String(date), i18n.language)
                  }
                  formatter={(value) => {
                    if (Array.isArray(value)) {
                      return [
                        `${money(String(value[0]))} – ${money(String(value[1]))}`,
                        t("insights.forecast.band"),
                      ];
                    }
                    return [money(String(value)), t("insights.forecast.p50")];
                  }}
                />
                {/* Zero-crossing emphasis (S9): the liquidity floor. */}
                <ReferenceLine
                  y={0}
                  stroke={theme.palette.error.main}
                  strokeDasharray="4 4"
                />
                <Area
                  type="monotone"
                  dataKey="band"
                  name={t("insights.forecast.band")}
                  stroke={theme.palette.primary.main}
                  strokeOpacity={0.4}
                  fill={theme.palette.primary.main}
                  fillOpacity={0.16}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="p50"
                  name={t("insights.forecast.p50")}
                  stroke={theme.palette.primary.dark}
                  strokeWidth={2.5}
                  dot={false}
                  isAnimationActive={false}
                />
              </AreaChart>
            </Box>

            {/* docs/02 (S9): the chart's tabular equivalent — every
                horizon day with its three band figures. */}
            {!desktop ? (
              <StackedRows>
                {forecast.days.map((day) => (
                  <Paper
                    key={day.date}
                    variant="outlined"
                    sx={stackedCardSx}
                  >
                    <Box
                      sx={{
                        display: "flex",
                        justifyContent: "space-between",
                        gap: 1,
                        alignItems: "start",
                      }}
                    >
                      <Typography sx={{ fontWeight: 650, fontSize: 14 }}>
                        {formatBusinessDate(day.date, i18n.language)}
                      </Typography>
                      <CardHeadline label="P50" value={money(day.p50)} />
                    </Box>
                    <RowStat label="P20" value={money(day.p20)} />
                    <RowStat label="P90" value={money(day.p90)} />
                  </Paper>
                ))}
              </StackedRows>
            ) : (
              <TableContainer
                component={Paper}
                variant="outlined"
                sx={{ ...tablePaperSx, maxHeight: 360, overflowY: "auto" }}
              >
                <Table size="small" stickyHeader>
                  <TableHead>
                    <TableRow>
                      <TableCell>
                        {t("insights.forecast.table.date")}
                      </TableCell>
                      <TableCell align="right">P20</TableCell>
                      <TableCell align="right">P50</TableCell>
                      <TableCell align="right">P90</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {forecast.days.map((day) => (
                      <TableRow key={day.date}>
                        <TableCell>
                          {formatBusinessDate(day.date, i18n.language)}
                        </TableCell>
                        <TableCell sx={amountCellSx}>
                          {money(day.p20)}
                        </TableCell>
                        <TableCell sx={{ ...amountCellSx, fontWeight: 650 }}>
                          {money(day.p50)}
                        </TableCell>
                        <TableCell sx={amountCellSx}>
                          {money(day.p90)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </>
        )
      ) : null}
    </ReportSection>
  );
}
