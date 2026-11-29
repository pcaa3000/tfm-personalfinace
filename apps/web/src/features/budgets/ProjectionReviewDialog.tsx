import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { errorMessage } from "../ledger/errors";
import type { CategoryView } from "../ledger/types";
import {
  createBudgetEntry,
  fetchBudgetProjection,
  type BudgetEntryView,
  type BudgetProjectionEntryView,
} from "./api";

/** Positive decimal text — the same rule the entry dialog enforces. */
const AMOUNT_PATTERN = /^\d+(\.\d+)?$/;

function isPositiveDecimal(value: string): boolean {
  return AMOUNT_PATTERN.test(value.trim()) && Number(value) > 0;
}

/** Trim + lowercase + collapsed whitespace: the normalized concept the
 * overlap detection compares (projected-budget T4, S8). */
function normalizeConcept(concept: string): string {
  return concept.trim().toLowerCase().replace(/\s+/g, " ");
}

interface LineState {
  readonly accepted: boolean;
  readonly amount: string;
}

interface ProjectionReviewDialogProps {
  readonly currency: string;
  readonly categories: CategoryView[];
  /** Existing manual entries, used for the overlap warning. */
  readonly existingEntries: readonly BudgetEntryView[];
  readonly onClose: () => void;
}

/**
 * Projection review dialog (projected-budget T4, S8): the statistical
 * proposal is never auto-applied (INV-PRB-10) — the user reviews the
 * proposed entries grouped by type, edits amounts, accepts or discards
 * each line, and "Aplicar" creates only the accepted entries through
 * the existing POST /entries endpoint. Every transparency signal the
 * API sends is surfaced: confidence badge, sample size, source,
 * uncategorized-ratio and short-history warnings, the insufficient-data
 * state (never invented numbers) and the honest saving/debt limitation
 * (INV-PRB-09). Overlaps with existing manual entries warn without
 * blocking (INV-PRB-04 — informative, never blaming).
 */
export function ProjectionReviewDialog({
  currency,
  categories,
  existingEntries,
  onClose,
}: ProjectionReviewDialogProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const projectionQuery = useQuery({
    queryKey: ["budgets", "projection", currency],
    queryFn: () => fetchBudgetProjection({ currency }),
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
  });

  const projection = projectionQuery.data;

  // Local editable line state, initialized once when the projection
  // arrives — keying by index is safe because the proposal is immutable
  // for the dialog's lifetime.
  const [lines, setLines] = useState<readonly LineState[] | null>(null);
  useEffect(() => {
    if (projection && lines === null) {
      setLines(
        projection.entries.map((entry) => ({
          accepted: true,
          amount: entry.amount,
        })),
      );
    }
  }, [projection, lines]);

  const updateLine = (index: number, patch: Partial<LineState>) => {
    setLines(
      (current) =>
        current?.map((line, i) =>
          i === index ? { ...line, ...patch } : line,
        ) ?? current,
    );
  };

  /** Normalized concepts of existing manual entries per type — the
   * overlap detection (same normalized concept within the same type). */
  const existingConcepts = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const entry of existingEntries) {
      const bucket = map.get(entry.type) ?? new Set<string>();
      bucket.add(normalizeConcept(entry.concept));
      map.set(entry.type, bucket);
    }
    return map;
  }, [existingEntries]);

  const overlaps = (entry: BudgetProjectionEntryView) =>
    existingConcepts.get(entry.type)?.has(normalizeConcept(entry.concept)) ??
    false;

  const categoryLabel = (categoryId: string | null) =>
    categoryId === null
      ? "—"
      : (categories.find((category) => category.id === categoryId)?.label ??
        "—");

  const acceptedIndexes = (projection?.entries ?? [])
    .map((_, index) => index)
    .filter((index) => lines?.[index]?.accepted === true);

  const anyInvalidAmount = acceptedIndexes.some(
    (index) => !isPositiveDecimal(lines?.[index]?.amount ?? ""),
  );

  const applyMutation = useMutation({
    mutationFn: async () => {
      if (!projection || !lines) return;
      // Sequential creation preserves the proposal order server-side.
      for (const index of acceptedIndexes) {
        const entry = projection.entries[index]!;
        const line = lines[index]!;
        await createBudgetEntry({
          type: entry.type,
          categoryId: entry.categoryId,
          concept: entry.concept,
          frequency: entry.frequency,
          currency: entry.currency,
          amount: line.amount.trim(),
          notes: null,
        });
      }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["budgets"] });
      onClose();
    },
  });

  const renderGroup = (type: "income" | "expense") => {
    if (!projection || !lines) return null;
    const groupEntries = projection.entries
      .map((entry, index) => ({ entry, index }))
      .filter(({ entry }) => entry.type === type);
    if (groupEntries.length === 0) return null;
    return (
      <Box
        key={type}
        role="group"
        aria-label={t(`budgets.projection.group${type === "income" ? "Income" : "Expense"}`)}
        sx={{ mt: 1.5 }}
      >
        <Typography sx={{ fontWeight: 650, fontSize: 14 }}>
          {t(
            `budgets.projection.group${type === "income" ? "Income" : "Expense"}`,
          )}
        </Typography>
        <TableContainer sx={{ mt: 0.5 }}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell padding="checkbox" />
                <TableCell>{t("budgets.table.concept")}</TableCell>
                <TableCell>{t("budgets.table.category")}</TableCell>
                <TableCell>{t("budgets.table.frequency")}</TableCell>
                <TableCell>{t("budgets.table.amount")}</TableCell>
                <TableCell>{t("budgets.projection.sourceLabel")}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {groupEntries.map(({ entry, index }) => {
                const line = lines[index]!;
                return (
                  <TableRow
                    key={index}
                    sx={
                      line.accepted
                        ? undefined
                        : { opacity: 0.55 }
                    }
                  >
                    <TableCell padding="checkbox">
                      <Checkbox
                        checked={line.accepted}
                        onChange={(event) =>
                          updateLine(index, {
                            accepted: event.target.checked,
                          })
                        }
                        slotProps={{
                          input: {
                            "aria-label": t("budgets.projection.acceptLine", {
                              concept: entry.concept,
                            }),
                          },
                        }}
                      />
                    </TableCell>
                    <TableCell>
                      <Typography variant="body2">{entry.concept}</Typography>
                      {overlaps(entry) ? (
                        <Typography
                          variant="caption"
                          sx={{ display: "block", color: "warning.dark" }}
                        >
                          {t("budgets.projection.overlap")}
                        </Typography>
                      ) : null}
                    </TableCell>
                    <TableCell>{categoryLabel(entry.categoryId)}</TableCell>
                    <TableCell>
                      {t(`budgets.frequency.${entry.frequency}`)}
                    </TableCell>
                    <TableCell>
                      <TextField
                        size="small"
                        value={line.amount}
                        error={line.accepted && !isPositiveDecimal(line.amount)}
                        onChange={(event) =>
                          updateLine(index, { amount: event.target.value })
                        }
                        slotProps={{
                          htmlInput: {
                            inputMode: "decimal",
                            "aria-label": t("budgets.projection.amountLabel", {
                              concept: entry.concept,
                            }),
                            style: {
                              textAlign: "right",
                              fontVariantNumeric: "tabular-nums",
                            },
                          },
                        }}
                        sx={{ width: 120 }}
                      />
                    </TableCell>
                    <TableCell>
                      <Chip
                        size="small"
                        label={t(
                          `budgets.projection.confidence.${entry.confidence}`,
                        )}
                        color={
                          entry.confidence === "high"
                            ? "success"
                            : entry.confidence === "medium"
                              ? "warning"
                              : "default"
                        }
                        variant="outlined"
                      />
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        component="span"
                        sx={{ display: "block", mt: 0.25 }}
                      >
                        <span>
                          {t(`budgets.projection.source.${entry.source}`)}
                        </span>
                        {" · "}
                        <span>
                          {t("budgets.projection.samples", {
                            count: entry.sampleSize,
                          })}
                        </span>
                      </Typography>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
      </Box>
    );
  };

  const warnings = projection?.warnings ?? [];

  return (
    <Dialog
      open
      onClose={applyMutation.isPending ? undefined : onClose}
      maxWidth="md"
      fullWidth
    >
      <DialogTitle>{t("budgets.projection.title")}</DialogTitle>
      <DialogContent sx={{ display: "grid", gap: 1.5, pt: 1 }}>
        {projectionQuery.isLoading ? (
          <Box
            aria-label={t("budgets.projection.loading")}
            sx={{ display: "grid", gap: 1 }}
          >
            <Skeleton variant="rounded" height={48} />
            <Skeleton variant="rounded" height={48} />
          </Box>
        ) : projectionQuery.isError ? (
          <Alert
            severity="error"
            action={
              <Button
                color="inherit"
                size="small"
                onClick={() => void projectionQuery.refetch()}
              >
                {t("budgets.projection.retry")}
              </Button>
            }
          >
            {t("budgets.projection.loadError")}{" "}
            {errorMessage(projectionQuery.error, t)}
          </Alert>
        ) : projection ? (
          <>
            <Typography variant="body2" color="text.secondary">
              {t("budgets.projection.intro", {
                months: projection.windowMonths,
                currency: projection.currency,
              })}
            </Typography>
            {projection.insufficientData ? (
              <Alert severity="info">
                {t("budgets.projection.insufficientData", {
                  currency: projection.currency,
                })}
              </Alert>
            ) : null}
            {warnings.includes("high_uncategorized_ratio") ? (
              <Alert severity="warning">
                {t("budgets.projection.uncategorizedWarning", {
                  ratio: projection.uncategorizedRatioPercent,
                })}
              </Alert>
            ) : null}
            {warnings.includes("short_history") ? (
              <Alert severity="info">
                {t("budgets.projection.shortHistory")}
              </Alert>
            ) : null}
            {warnings.includes("savings_debt_not_projected") ? (
              <Alert severity="info">
                {t("budgets.projection.savingsDebtNote")}
              </Alert>
            ) : null}
            {!projection.insufficientData &&
            projection.entries.length === 0 ? (
              <Typography variant="body2" color="text.secondary">
                {t("budgets.projection.emptyEntries")}
              </Typography>
            ) : null}
            {renderGroup("income")}
            {renderGroup("expense")}
            {anyInvalidAmount ? (
              <Alert severity="warning">
                {t("budgets.projection.invalidAmount")}
              </Alert>
            ) : null}
            {applyMutation.error ? (
              <Alert severity="error">
                {errorMessage(applyMutation.error, t)}
              </Alert>
            ) : null}
          </>
        ) : null}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={applyMutation.isPending}>
          {t("budgets.projection.cancel")}
        </Button>
        {projection &&
        !projection.insufficientData &&
        projection.entries.length > 0 ? (
          <Button
            variant="contained"
            onClick={() => applyMutation.mutate()}
            disabled={
              applyMutation.isPending ||
              lines === null ||
              acceptedIndexes.length === 0 ||
              anyInvalidAmount
            }
          >
            {applyMutation.isPending
              ? t("budgets.projection.applying")
              : t("budgets.projection.apply")}
          </Button>
        ) : null}
      </DialogActions>
    </Dialog>
  );
}
