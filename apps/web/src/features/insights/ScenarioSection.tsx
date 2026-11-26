import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Alert,
  Box,
  Button,
  Chip,
  MenuItem,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
  useMediaQuery,
} from "@mui/material";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { errorMessage } from "../ledger/errors";
import {
  amountCellSx,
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
import {
  evaluateScenario,
  fetchElasticity,
  type ScenarioCategoryCutInput,
  type ScenarioEvaluationView,
  type ScenarioMonthView,
} from "./api";

/** Desktop breakpoint shared with the reports artboard (S12-6). */
const DESKTOP_QUERY = "(min-width:960px)";

const HORIZON_OPTIONS = [3, 6, 12] as const;

interface Props {
  /** Resolved report currency — shared selector of the reports page. */
  currency: string;
  enabled: boolean;
  expanded: boolean;
  onToggle: () => void;
}

/** One cut row in the form (inputs stay strings until submit). */
interface CutDraft {
  category: string;
  percent: string;
  months: string;
}

/** Next complete calendar month as YYYY-MM — the earliest plan start. */
function nextMonthKey(today: Date): string {
  const first = new Date(
    Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 1),
  );
  return first.toISOString().slice(0, 7);
}

/**
 * T8 (S8) — counterfactual scenario simulator on the reports page:
 * the user proposes an installment purchase and/or per-category cuts
 * (picked from the T7 elasticity surface) and the engine answers
 * month-by-month viability vs the emergency floor with rule-based
 * attribution — "which input drives the breach / which cut keeps it
 * viable". Read-only: the evaluation never mutates the ledger.
 */
export function ScenarioSection({
  currency,
  enabled,
  expanded,
  onToggle,
}: Props) {
  const { t, i18n } = useTranslation();
  const desktop = useMediaQuery(DESKTOP_QUERY);

  // The cut picker reuses the elasticity query — the queryKey is the
  // ElasticitySection's, so both sections share the cache.
  const elasticity = useQuery({
    queryKey: ["insights", "elasticity", currency],
    queryFn: () => fetchElasticity({ currency }),
    enabled,
  });
  const categories = elasticity.data?.categories ?? [];

  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  const [installments, setInstallments] = useState("6");
  const [startMonth, setStartMonth] = useState(() =>
    nextMonthKey(new Date()),
  );
  const [horizonMonths, setHorizonMonths] = useState("6");
  const [draft, setDraft] = useState<CutDraft>({
    category: "",
    percent: "",
    months: "",
  });
  const [cuts, setCuts] = useState<CutDraft[]>([]);

  const evaluation = useMutation<
    ScenarioEvaluationView,
    unknown,
    Parameters<typeof evaluateScenario>[0]
  >({ mutationFn: evaluateScenario });

  const view = evaluation.data;
  const money = (decimal: string) =>
    formatReportAmount(decimal, currency, i18n.language);
  const percent = (value: number | string) =>
    formatReportPercent(value, i18n.language);
  /** Signed money for attribution: "+150,00 PEN" / "−100,00 PEN". */
  const signed = (decimal: string) =>
    decimal.startsWith("-")
      ? `−${money(decimal.slice(1))}`
      : `+${money(decimal)}`;

  const addCut = () => {
    if (draft.category === "" || draft.percent === "" || draft.months === "") {
      return;
    }
    setCuts((previous) => [...previous, draft]);
    setDraft({ category: "", percent: "", months: "" });
  };
  const removeCut = (index: number) =>
    setCuts((previous) => previous.filter((_, i) => i !== index));

  const submit = () => {
    const plan =
      amount.trim() === ""
        ? []
        : [
            {
              label:
                label.trim() === ""
                  ? t("insights.scenario.plan.defaultLabel")
                  : label.trim(),
              amount: amount.trim(),
              installments: Number(installments) || 1,
              startMonth,
            },
          ];
    const cutInputs: ScenarioCategoryCutInput[] = cuts.map((cut) => ({
      category: cut.category,
      percent: Number(cut.percent),
      durationMonths: Number(cut.months),
    }));
    evaluation.mutate({
      currency,
      horizonMonths: Number(horizonMonths),
      ...(plan.length > 0 ? { installments: plan } : {}),
      ...(cutInputs.length > 0 ? { cuts: cutInputs } : {}),
    });
  };

  const monthStatus = (month: ScenarioMonthView) =>
    month.belowZero
      ? t("insights.scenario.status.belowZero")
      : month.floorBreached
        ? t("insights.scenario.status.belowFloor")
        : t("insights.scenario.status.viable");

  const statusColor = (month: ScenarioMonthView) =>
    month.belowZero ? "error" : month.floorBreached ? "warning" : "success";

  const attributionText = (month: ScenarioMonthView) =>
    month.attributions.length === 0
      ? "—"
      : month.attributions
          .map((entry) => `${entry.label} ${signed(entry.delta)}`)
          .join(" · ");

  const resultSummary = view
    ? view.viable
      ? t("insights.scenario.viable")
      : t("insights.scenario.breachSummary", {
          month: view.firstBreachedMonth,
        })
    : null;

  return (
    <ReportSection
      title={t("insights.scenario.title")}
      period={undefined}
      expanded={expanded}
      onToggle={onToggle}
      summary={resultSummary}
      loading={enabled && elasticity.isLoading}
      error={
        elasticity.isError ? errorMessage(elasticity.error, t) : null
      }
      onRetry={() => void elasticity.refetch()}
    >
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
        {t("insights.scenario.intro")}
      </Typography>

      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", sm: "repeat(4, 1fr)" },
          gap: 1,
          mb: 1.5,
        }}
      >
        <TextField
          size="small"
          label={t("insights.scenario.plan.label")}
          value={label}
          onChange={(event) => setLabel(event.target.value)}
        />
        <TextField
          size="small"
          label={t("insights.scenario.plan.amount")}
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          slotProps={{ htmlInput: { inputMode: "decimal" } }}
        />
        <TextField
          size="small"
          label={t("insights.scenario.plan.installments")}
          type="number"
          value={installments}
          onChange={(event) => setInstallments(event.target.value)}
          slotProps={{ htmlInput: { min: 1 } }}
        />
        <TextField
          size="small"
          label={t("insights.scenario.plan.startMonth")}
          type="month"
          value={startMonth}
          onChange={(event) => setStartMonth(event.target.value)}
          slotProps={{ inputLabel: { shrink: true } }}
        />
      </Box>

      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", sm: "2fr 1fr 1fr auto" },
          gap: 1,
          alignItems: "start",
          mb: 1,
        }}
      >
        <TextField
          size="small"
          select
          label={t("insights.scenario.cut.category")}
          value={draft.category}
          onChange={(event) =>
            setDraft((previous) => ({
              ...previous,
              category: event.target.value,
            }))
          }
        >
          {categories.map((category) => (
            <MenuItem key={category.key} value={category.key}>
              {category.label}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          size="small"
          label={t("insights.scenario.cut.percent")}
          type="number"
          value={draft.percent}
          onChange={(event) =>
            setDraft((previous) => ({
              ...previous,
              percent: event.target.value,
            }))
          }
          slotProps={{ htmlInput: { min: 0, max: 100 } }}
        />
        <TextField
          size="small"
          label={t("insights.scenario.cut.months")}
          type="number"
          value={draft.months}
          onChange={(event) =>
            setDraft((previous) => ({
              ...previous,
              months: event.target.value,
            }))
          }
          slotProps={{ htmlInput: { min: 1 } }}
        />
        <Button
          variant="outlined"
          size="small"
          onClick={addCut}
          disabled={
            draft.category === "" ||
            draft.percent === "" ||
            draft.months === ""
          }
        >
          {t("insights.scenario.cut.add")}
        </Button>
      </Box>

      {draft.category !== "" ? (
        <Typography variant="caption" color="text.secondary">
          {t("insights.scenario.cut.ceilingHint", {
            amount: money(
              categories.find((c) => c.key === draft.category)
                ?.suggestedCutCeiling ?? "0",
            ),
          })}
        </Typography>
      ) : null}

      {cuts.length > 0 ? (
        <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", my: 1 }}>
          {cuts.map((cut, index) => {
            const category = categories.find((c) => c.key === cut.category);
            return (
              <Chip
                key={`${cut.category}-${index}`}
                variant="outlined"
                label={t("insights.scenario.cut.entry", {
                  label: category?.label ?? cut.category,
                  percent: cut.percent,
                  months: cut.months,
                })}
                onDelete={() => removeCut(index)}
              />
            );
          })}
        </Stack>
      ) : null}

      <Stack
        direction="row"
        spacing={1}
        sx={{ mt: 1, alignItems: "center" }}
      >
        <TextField
          size="small"
          select
          label={t("insights.scenario.horizon")}
          value={horizonMonths}
          onChange={(event) => setHorizonMonths(event.target.value)}
          sx={{ minWidth: 140 }}
        >
          {HORIZON_OPTIONS.map((months) => (
            <MenuItem key={months} value={String(months)}>
              {t("insights.scenario.horizonOption", { months })}
            </MenuItem>
          ))}
        </TextField>
        <Button
          variant="contained"
          size="small"
          onClick={submit}
          disabled={evaluation.isPending}
        >
          {evaluation.isPending
            ? t("insights.scenario.evaluating")
            : t("insights.scenario.evaluate")}
        </Button>
      </Stack>

      {evaluation.isError ? (
        <Alert severity="error" sx={{ mt: 1.5 }}>
          {errorMessage(evaluation.error, t)}
        </Alert>
      ) : null}

      {view ? (
        <Box sx={{ mt: 2 }}>
          <Alert
            severity={view.viable ? "success" : "error"}
            sx={{ mb: 1.5 }}
          >
            {resultSummary}
            {" — "}
            {t("insights.scenario.baseline", {
              net: money(
                (
                  Number(view.baseline.monthlyIncome) -
                  Number(view.baseline.monthlyExpense) -
                  Number(view.baseline.monthlyDebtMinimum)
                ).toFixed(2),
              ),
              floor: money(view.baseline.floorTarget),
            })}
          </Alert>

          {view.cuts
            .filter((cut) => cut.clamped)
            .map((cut) => (
              <Alert severity="warning" key={cut.category} sx={{ mb: 1 }}>
                {t("insights.scenario.clamped", {
                  label: cut.label,
                  requested: percent(cut.requestedPercent),
                  applied: percent(cut.appliedPercent),
                  ceiling: money(cut.cutCeiling),
                })}
              </Alert>
            ))}

          {view.months.length === 0 ? (
            <EmptyState text={t("insights.scenario.empty")} />
          ) : !desktop ? (
            <StackedRows>
              {view.months.map((month) => (
                <Paper
                  key={month.month}
                  variant="outlined"
                  sx={stackedCardSx}
                >
                  <Box
                    sx={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 1,
                    }}
                  >
                    <Typography sx={{ fontWeight: 650, fontSize: 14 }}>
                      {month.month}
                    </Typography>
                    <Chip
                      size="small"
                      variant="outlined"
                      color={statusColor(month)}
                      label={monthStatus(month)}
                    />
                  </Box>
                  <RowStat
                    label={t("insights.scenario.table.balance")}
                    value={money(month.balance)}
                  />
                  <RowStat
                    label={t("insights.scenario.table.delta")}
                    value={signed(month.delta)}
                  />
                  <RowStat
                    label={t("insights.scenario.table.attribution")}
                    value={attributionText(month)}
                  />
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
                      {t("insights.scenario.table.month")}
                    </TableCell>
                    <TableCell align="right">
                      {t("insights.scenario.table.balance")}
                    </TableCell>
                    <TableCell align="right">
                      {t("insights.scenario.table.delta")}
                    </TableCell>
                    <TableCell>
                      {t("insights.scenario.table.status")}
                    </TableCell>
                    <TableCell>
                      {t("insights.scenario.table.attribution")}
                    </TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {view.months.map((month) => (
                    <TableRow key={month.month}>
                      <TableCell>{month.month}</TableCell>
                      <TableCell sx={amountCellSx}>
                        {money(month.balance)}
                      </TableCell>
                      <TableCell sx={amountCellSx}>
                        {signed(month.delta)}
                      </TableCell>
                      <TableCell>
                        <Chip
                          size="small"
                          variant="outlined"
                          color={statusColor(month)}
                          label={monthStatus(month)}
                        />
                      </TableCell>
                      <TableCell>{attributionText(month)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </Box>
      ) : (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
          {t("insights.scenario.hint")}
        </Typography>
      )}
    </ReportSection>
  );
}
