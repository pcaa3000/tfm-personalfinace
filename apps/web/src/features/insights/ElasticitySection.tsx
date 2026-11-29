import { useQuery } from "@tanstack/react-query";
import {
  Box,
  Chip,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
  useMediaQuery,
} from "@mui/material";
import { useTranslation } from "react-i18next";

import { errorMessage } from "../ledger/errors";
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
import { fetchElasticity, type CategoryElasticityView } from "./api";

/** Desktop breakpoint shared with the reports artboard (S12-6). */
const DESKTOP_QUERY = "(min-width:960px)";

interface Props {
  /** Resolved report currency — shared selector of the reports page. */
  currency: string;
  enabled: boolean;
  expanded: boolean;
  onToggle: () => void;
}

const ELASTICITY_CHIP_COLOR = {
  flexible: "success",
  semi_flexible: "warning",
  rigid: "default",
} as const;

/**
 * T7 (S7) — category elasticity on the reports page: the rigid vs
 * flexible classification of every expense category over the last
 * complete calendar months, with the flexibility measure (CV %), the
 * suggested cut ceiling and the observed-months evidence. Currency
 * comes from the page's shared selector; the section reuses the
 * shared collapsible chrome like the forecast timeline.
 */
export function ElasticitySection({
  currency,
  enabled,
  expanded,
  onToggle,
}: Props) {
  const { t, i18n } = useTranslation();
  const desktop = useMediaQuery(DESKTOP_QUERY);

  const report = useQuery({
    queryKey: ["insights", "elasticity", currency],
    queryFn: () => fetchElasticity({ currency }),
    enabled,
  });

  const view = report.data;
  const categories = view?.categories ?? [];
  const money = (decimal: string) =>
    formatReportAmount(decimal, currency, i18n.language);
  const percent = (value: string) =>
    formatReportPercent(value, i18n.language);

  // Headline: total suggested monthly reduction across categories —
  // display-layer sum of decimal strings (INV-DIN-03 stays on the wire).
  const totalCut = categories.reduce(
    (sum, category) => sum + Number(category.suggestedCutCeiling),
    0,
  );
  const summary = view
    ? t("insights.elasticity.summary", {
        count: categories.length,
        amount: money(totalCut.toFixed(2)),
      })
    : null;

  const classificationChip = (category: CategoryElasticityView) => (
    <Chip
      size="small"
      variant="outlined"
      color={ELASTICITY_CHIP_COLOR[category.elasticity]}
      label={t(`insights.elasticity.classification.${category.elasticity}`)}
    />
  );

  const evidenceCaption = (category: CategoryElasticityView) =>
    category.confidence === "full" ? null : (
      <Typography
        variant="caption"
        color="text.secondary"
        sx={{ display: "block" }}
      >
        {t(`insights.elasticity.confidence.${category.confidence}`)}
      </Typography>
    );

  const monthsCell = (category: CategoryElasticityView) => (
    <>
      {`${category.monthsObserved}/${category.monthsInWindow}`}
      {evidenceCaption(category)}
    </>
  );

  return (
    <ReportSection
      title={t("insights.elasticity.title")}
      period={undefined}
      expanded={expanded}
      onToggle={onToggle}
      summary={summary}
      loading={enabled && report.isLoading}
      error={report.isError ? errorMessage(report.error, t) : null}
      onRetry={() => void report.refetch()}
    >
      {view ? (
        categories.length === 0 ? (
          <EmptyState text={t("insights.elasticity.empty")} />
        ) : !desktop ? (
          <StackedRows>
            {categories.map((category) => (
              <Paper
                key={category.key}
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
                  <Box>
                    <Typography sx={{ fontWeight: 650, fontSize: 14 }}>
                      {category.label}
                    </Typography>
                    <Box sx={{ mt: 0.5 }}>{classificationChip(category)}</Box>
                  </Box>
                  <CardHeadline
                    label={t("insights.elasticity.table.cut")}
                    value={money(category.suggestedCutCeiling)}
                  />
                </Box>
                <RowStat
                  label={t("insights.elasticity.table.flexibility")}
                  value={percent(category.flexibility)}
                />
                <RowStat
                  label={t("insights.elasticity.table.typical")}
                  value={money(category.typicalMonth)}
                />
                <RowStat
                  label={t("insights.elasticity.table.min")}
                  value={money(category.minMonth)}
                />
                <RowStat
                  label={t("insights.elasticity.table.months")}
                  value={`${category.monthsObserved}/${category.monthsInWindow}`}
                />
                {evidenceCaption(category)}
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
                    {t("insights.elasticity.table.category")}
                  </TableCell>
                  <TableCell>
                    {t("insights.elasticity.table.elasticity")}
                  </TableCell>
                  <TableCell align="right">
                    {t("insights.elasticity.table.flexibility")}
                  </TableCell>
                  <TableCell align="right">
                    {t("insights.elasticity.table.typical")}
                  </TableCell>
                  <TableCell align="right">
                    {t("insights.elasticity.table.min")}
                  </TableCell>
                  <TableCell align="right">
                    {t("insights.elasticity.table.cut")}
                  </TableCell>
                  <TableCell align="right">
                    {t("insights.elasticity.table.months")}
                  </TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {categories.map((category) => (
                  <TableRow key={category.key}>
                    <TableCell>{category.label}</TableCell>
                    <TableCell>{classificationChip(category)}</TableCell>
                    <TableCell sx={amountCellSx}>
                      {percent(category.flexibility)}
                    </TableCell>
                    <TableCell sx={amountCellSx}>
                      {money(category.typicalMonth)}
                    </TableCell>
                    <TableCell sx={amountCellSx}>
                      {money(category.minMonth)}
                    </TableCell>
                    <TableCell sx={{ ...amountCellSx, fontWeight: 650 }}>
                      {money(category.suggestedCutCeiling)}
                    </TableCell>
                    <TableCell sx={amountCellSx}>
                      {monthsCell(category)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )
      ) : null}
    </ReportSection>
  );
}
