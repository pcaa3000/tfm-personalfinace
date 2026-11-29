import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Paper,
  Skeleton,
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

import { AccountsDialog } from "../ledger/AccountsDialog";
import {
  addCurrency,
  archiveAccount,
  archiveCategory,
  archiveCurrency,
  createAccount,
  createCategory,
  getWorkspace,
  listAccounts,
  listCategories,
  listCurrencies,
  listCurrencyCatalog,
  reviseAccount,
  reviseCategory,
  reviseCurrency,
  unarchiveAccount,
  updateWorkspace,
} from "../ledger/api";
import { CategoriesDialog } from "../ledger/CategoriesDialog";
import { CurrenciesDialog } from "../ledger/CurrenciesDialog";
import { errorMessage } from "../ledger/errors";
import {
  currencyExponentResolver,
  minorToDecimalString,
} from "../ledger/format";
import { MOBILE_FAB_BOTTOM_CLEARANCE } from "../ledger/mobile-chrome";
import { MobileNav } from "../ledger/MobileNav";
import { NewMovementDialog } from "../ledger/NewMovementDialog";
import { createTransactionOrQueue } from "../ledger/offline/create-or-queue";
import { PreferencesDialog } from "../ledger/PreferencesDialog";
import {
  persistRailCollapsed,
  railCollapsedPreference,
  Sidebar,
  storedRailCollapsed,
} from "../ledger/Sidebar";
import { amountToMinor } from "../ledger/summarize";
import { TicketsDialog } from "../ledger/TicketsDialog";
import { TopBar, type ManagementSection } from "../ledger/TopBar";
import type { TransactionFormValues } from "../ledger/TransactionForm";
import type {
  CategoryView,
  CreateAccountInput,
  CreateCategoryInput,
  ReviseAccountInput,
} from "../ledger/types";
import { formatReportAmount } from "../reports/format";
import { navigateToMovements, navigateToReports } from "../reports/route";
import {
  createBudgetEntry,
  deleteBudgetEntry,
  fetchBudgetEntries,
  fetchBudgetSummary,
  updateBudgetEntry,
  type BudgetEntryType,
  type BudgetEntryView,
  type BudgetFrequency,
} from "./api";
import { ProjectionReviewDialog } from "./ProjectionReviewDialog";

/** Desktop breakpoint shared with the ledger/reports artboards (S12-6). */
const DESKTOP_QUERY = "(min-width:960px)";
const AUTO_MINI_QUERY = "(min-width:960px) and (max-width:1179.98px)";

/** Positive decimal text, same rule the movement form enforces. */
const AMOUNT_PATTERN = /^\d+(\.\d+)?$/;

function isPositiveDecimal(value: string): boolean {
  return AMOUNT_PATTERN.test(value.trim()) && Number(value) > 0;
}

const ENTRY_TYPES: readonly BudgetEntryType[] = [
  "income",
  "expense",
  "saving",
  "debt",
];

const amountCellSx = {
  textAlign: "right",
  fontVariantNumeric: "tabular-nums",
} as const;

// --- Dialogs ---------------------------------------------------------

interface EntryDialogProps {
  /** null = create, a BudgetEntryView = edit. */
  entry: BudgetEntryView | null;
  categories: CategoryView[];
  currencies: string[];
  defaultCurrency: string;
  submitting: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (payload: {
    type: BudgetEntryType;
    categoryId: string | null;
    concept: string;
    frequency: BudgetFrequency;
    currency: string;
    amount: string;
    notes: string | null;
  }) => void;
}

/**
 * S1 — entry create/edit dialog: type, optional category (the ledger
 * catalog — a soft reference exactly like transactions), concept,
 * frequency, currency, decimal amount and optional notes. The same
 * form covers create and edit.
 */
function EntryDialog({
  entry,
  categories,
  currencies,
  defaultCurrency,
  submitting,
  error,
  onClose,
  onSave,
}: EntryDialogProps) {
  const { t } = useTranslation();
  const [type, setType] = useState<BudgetEntryType>(entry?.type ?? "income");
  const [categoryId, setCategoryId] = useState(entry?.categoryId ?? "");
  const [concept, setConcept] = useState(entry?.concept ?? "");
  const [frequency, setFrequency] = useState<BudgetFrequency>(
    entry?.frequency ?? "monthly",
  );
  const [currency, setCurrency] = useState(entry?.currency ?? defaultCurrency);
  const [amount, setAmount] = useState(entry?.amount ?? "");
  const [notes, setNotes] = useState(entry?.notes ?? "");
  const [validationError, setValidationError] = useState(false);

  const submit = () => {
    if (concept.trim() === "" || currency === "" || !isPositiveDecimal(amount)) {
      setValidationError(true);
      return;
    }
    onSave({
      type,
      categoryId: categoryId === "" ? null : categoryId,
      concept: concept.trim(),
      frequency,
      currency,
      amount: amount.trim(),
      notes: notes.trim() === "" ? null : notes.trim(),
    });
  };

  return (
    <Dialog open onClose={submitting ? undefined : onClose} maxWidth="xs" fullWidth>
      <DialogTitle>
        {entry ? t("budgets.dialog.titleEdit") : t("budgets.dialog.titleNew")}
      </DialogTitle>
      <DialogContent>
        {/* T8/S7: MUI can zero DialogContent padding-top right after
            DialogTitle, so the floating-label headroom must live inside the
            scrollable content. 12px covers the measured ~9px overhang. */}
        <Box
          data-part="budget-entry-dialog-fields"
          sx={{ display: "grid", gap: 2, pt: 1.5 }}
        >
          <TextField
            select
            label={t("budgets.dialog.type")}
            value={type}
            onChange={(event) => setType(event.target.value as BudgetEntryType)}
          >
            {ENTRY_TYPES.map((entryType) => (
              <MenuItem key={entryType} value={entryType}>
                {t(`budgets.type.${entryType}`)}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            label={t("budgets.dialog.category")}
            value={categoryId}
            onChange={(event) => setCategoryId(event.target.value)}
          >
            <MenuItem value="">{t("budgets.dialog.noCategory")}</MenuItem>
            {categories.map((category) => (
              <MenuItem key={category.id} value={category.id}>
                {category.label}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            label={t("budgets.dialog.concept")}
            value={concept}
            onChange={(event) => {
              setConcept(event.target.value);
              setValidationError(false);
            }}
          />
          <TextField
            select
            label={t("budgets.dialog.frequency")}
            value={frequency}
            onChange={(event) =>
              setFrequency(event.target.value as BudgetFrequency)
            }
          >
            <MenuItem value="monthly">{t("budgets.frequency.monthly")}</MenuItem>
            <MenuItem value="annual">{t("budgets.frequency.annual")}</MenuItem>
          </TextField>
          <TextField
            select
            label={t("budgets.dialog.currency")}
            value={currency}
            onChange={(event) => setCurrency(event.target.value)}
          >
            {currencies.map((code) => (
              <MenuItem key={code} value={code}>
                {code}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            label={t("budgets.dialog.amount")}
            value={amount}
            onChange={(event) => {
              setAmount(event.target.value);
              setValidationError(false);
            }}
            slotProps={{ htmlInput: { inputMode: "decimal" } }}
          />
          <TextField
            label={t("budgets.dialog.notes")}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
          />
          {validationError ? (
            <Alert severity="warning">{t("budgets.dialog.invalid")}</Alert>
          ) : null}
          {error ? <Alert severity="error">{error}</Alert> : null}
        </Box>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={submitting}>
          {t("budgets.dialog.cancel")}
        </Button>
        <Button
          variant="contained"
          onClick={submit}
          disabled={submitting || currencies.length === 0}
        >
          {submitting ? t("budgets.dialog.saving") : t("budgets.dialog.save")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

interface DeleteDialogProps {
  entry: BudgetEntryView;
  submitting: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: () => void;
}

/** Hard-delete confirmation — the entry goes away for good (no history). */
function DeleteEntryDialog({
  entry,
  submitting,
  error,
  onClose,
  onConfirm,
}: DeleteDialogProps) {
  const { t } = useTranslation();
  return (
    <Dialog open onClose={submitting ? undefined : onClose} maxWidth="xs" fullWidth>
      <DialogTitle>{t("budgets.delete.title")}</DialogTitle>
      <DialogContent sx={{ display: "grid", gap: 2, pt: 1 }}>
        <Typography variant="body2">
          {t("budgets.delete.body", { concept: entry.concept })}
        </Typography>
        {error ? <Alert severity="error">{error}</Alert> : null}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={submitting}>
          {t("budgets.delete.cancel")}
        </Button>
        <Button
          variant="contained"
          color="error"
          onClick={onConfirm}
          disabled={submitting}
        >
          {submitting
            ? t("budgets.delete.confirming")
            : t("budgets.delete.confirm")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// --- Page ------------------------------------------------------------

/**
 * Annual planning budget page (annual-budget T6, S2+S3) at
 * '#/presupuesto': an executive summary of typed entries normalized to
 * monthly and annual per currency (never mixing currencies,
 * INV-PRB-02), the four type-grouped sections (saving/debt hidden when
 * empty — INV-PRB-03), and the entry CRUD. Informational only
 * (INV-PRB-04): the deficit hint never blocks anything. Shares the app
 * chrome with the ledger/reports/savings pages (S15/T16 pattern).
 */
export function BudgetsPage() {
  const { t, i18n } = useTranslation();
  const desktop = useMediaQuery(DESKTOP_QUERY);
  const autoMiniRail = useMediaQuery(AUTO_MINI_QUERY);
  const [railCollapsed, setRailCollapsed] = useState(storedRailCollapsed);
  const effectiveRailCollapsed =
    railCollapsedPreference() === null ? autoMiniRail : railCollapsed;
  const toggleRail = () => {
    const next = !effectiveRailCollapsed;
    persistRailCollapsed(next);
    setRailCollapsed(next);
  };

  const [movementOpen, setMovementOpen] = useState(false);
  const [management, setManagement] = useState<ManagementSection | null>(
    null,
  );
  const [entryDialog, setEntryDialog] = useState<{
    entry: BudgetEntryView | null;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BudgetEntryView | null>(
    null,
  );
  // projected-budget T4 (S8): the review dialog opens on demand and
  // owns the projection fetch; the proposal is never auto-applied.
  const [projectionOpen, setProjectionOpen] = useState(false);

  const queryClient = useQueryClient();
  const entriesQuery = useQuery({
    queryKey: ["budgets", "entries"],
    queryFn: fetchBudgetEntries,
  });
  const summaryQuery = useQuery({
    queryKey: ["budgets", "summary"],
    queryFn: fetchBudgetSummary,
  });
  const workspaceQuery = useQuery({
    queryKey: ["workspace"],
    queryFn: getWorkspace,
  });
  const currenciesQuery = useQuery({
    queryKey: ["currencies"],
    queryFn: listCurrencies,
  });
  const categoriesQuery = useQuery({
    queryKey: ["categories"],
    queryFn: listCategories,
  });
  const accountsQuery = useQuery({
    queryKey: ["accounts"],
    queryFn: () => listAccounts({ includeArchived: true }),
  });
  const catalogQuery = useQuery({
    queryKey: ["currencies", "catalog"],
    queryFn: listCurrencyCatalog,
    enabled: management === "currencies",
  });

  const workspace = workspaceQuery.data;
  const currencies = currenciesQuery.data ?? [];
  const exponentOf = currencyExponentResolver(currencies);
  const currencyCodes = currencies
    .filter((c) => c.archivedAt === null)
    .map((c) => c.code);
  const categories = categoriesQuery.data ?? [];
  const allAccounts = accountsQuery.data ?? [];
  const accounts = allAccounts.filter((a) => a.archivedAt === null);

  const defaultCurrency = workspace?.defaultCurrency ?? "PEN";

  const money = (decimal: string, currency: string) =>
    formatReportAmount(decimal, currency, i18n.language);

  const minorOf = (decimal: string, currency: string) =>
    amountToMinor(decimal, currency, exponentOf);
  const decimalOf = (minor: bigint, currency: string) =>
    minorToDecimalString(minor, exponentOf(currency));

  const invalidateBudgets = () =>
    queryClient.invalidateQueries({ queryKey: ["budgets"] });

  const entryMutation = useMutation({
    mutationFn: async (input: {
      entryId: string | null;
      payload: {
        type: BudgetEntryType;
        categoryId: string | null;
        concept: string;
        frequency: BudgetFrequency;
        currency: string;
        amount: string;
        notes: string | null;
      };
    }) => {
      if (input.entryId === null) {
        return createBudgetEntry(input.payload);
      }
      return updateBudgetEntry(input.entryId, input.payload);
    },
    onSuccess: async () => {
      await invalidateBudgets();
      setEntryDialog(null);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: deleteBudgetEntry,
    onSuccess: async () => {
      await invalidateBudgets();
      setDeleteTarget(null);
    },
  });

  // --- Shared-chrome mutations (same wiring as LedgerPage/ReportsPage) ---

  const invalidateAfterMovement = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["transactions"] }),
      queryClient.invalidateQueries({ queryKey: ["balance"] }),
      queryClient.invalidateQueries({ queryKey: ["categories"] }),
    ]);

  const createMutation = useMutation({
    mutationFn: createTransactionOrQueue,
    onSuccess: async () => {
      await invalidateAfterMovement();
      setMovementOpen(false);
    },
  });

  const onSubmit = (values: TransactionFormValues) => {
    createMutation.mutate({ ...values, idempotencyKey: crypto.randomUUID() });
  };

  const createCategoryInline = async (input: CreateCategoryInput) => {
    const category = await createCategory(input);
    await queryClient.invalidateQueries({ queryKey: ["categories"] });
    return category;
  };

  const accountMutation = useMutation({
    mutationFn: async (
      action:
        | { kind: "create"; input: CreateAccountInput }
        | { kind: "revise"; id: string; input: ReviseAccountInput }
        | { kind: "archive"; id: string }
        | { kind: "unarchive"; id: string },
    ) => {
      if (action.kind === "create") return createAccount(action.input);
      if (action.kind === "revise")
        return reviseAccount(action.id, action.input);
      if (action.kind === "unarchive") return unarchiveAccount(action.id);
      return archiveAccount(action.id);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["accounts"] });
      await queryClient.invalidateQueries({ queryKey: ["balance"] });
    },
  });

  const categoryMutation = useMutation({
    mutationFn: async (
      action:
        | { kind: "create"; input: { label: string; nature: string } }
        | {
            kind: "revise";
            id: string;
            input: { label?: string; nature?: string };
          }
        | { kind: "archive"; id: string },
    ) => {
      if (action.kind === "create") return createCategory(action.input);
      if (action.kind === "revise")
        return reviseCategory(action.id, action.input);
      return archiveCategory(action.id);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["categories"] });
    },
  });

  const currencyMutation = useMutation({
    mutationFn: async (
      action:
        | { kind: "add"; code: string }
        | { kind: "revise"; id: string; code: string }
        | { kind: "archive"; id: string },
    ) => {
      if (action.kind === "add") return addCurrency({ code: action.code });
      if (action.kind === "revise")
        return reviseCurrency(action.id, { code: action.code });
      return archiveCurrency(action.id);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["currencies"] });
    },
  });

  const settingsMutation = useMutation({
    mutationFn: updateWorkspace,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["workspace"] });
    },
  });

  // --- Budget derivations ----------------------------------------------

  const entries = entriesQuery.data ?? [];
  const entriesOfType = (type: BudgetEntryType) =>
    entries.filter((entry) => entry.type === type);
  /** INV-PRB-03 presence: a type renders only when entries exist. */
  const typeHasEntries = (type: BudgetEntryType, currency?: string) =>
    entries.some(
      (entry) =>
        entry.type === type &&
        (currency === undefined || entry.currency === currency),
    );

  const categoryLabel = (categoryId: string | null) =>
    categoryId === null
      ? "—"
      : (categories.find((category) => category.id === categoryId)?.label ??
        "—");

  /**
   * Per-currency monthly/annual subtotals of a type section, computed
   * from the entries' own normalized decimal strings (server rounding
   * policy — never re-implemented here).
   */
  const subtotalsOf = (typeEntries: BudgetEntryView[]) => {
    const byCurrency = new Map<string, { monthly: bigint; annual: bigint }>();
    for (const typeEntry of typeEntries) {
      const bucket = byCurrency.get(typeEntry.currency) ?? {
        monthly: 0n,
        annual: 0n,
      };
      bucket.monthly += minorOf(typeEntry.monthlyAmount, typeEntry.currency);
      bucket.annual += minorOf(typeEntry.annualAmount, typeEntry.currency);
      byCurrency.set(typeEntry.currency, bucket);
    }
    return [...byCurrency.entries()].sort(([a], [b]) => (a < b ? -1 : 1));
  };

  const renderTypeSection = (type: BudgetEntryType) => {
    const typeEntries = entriesOfType(type);
    // INV-PRB-03: saving/debt sections never render empty — income and
    // expense always render, with an explicit empty state.
    const optional = type === "saving" || type === "debt";
    if (optional && typeEntries.length === 0) return null;
    const subtotals = subtotalsOf(typeEntries);
    return (
      <Paper
        key={type}
        component="section"
        aria-label={t(`budgets.sections.${type}`)}
        variant="outlined"
        sx={{ borderRadius: "12px", px: 1.5, py: 1.25, mt: 2 }}
      >
        <Typography sx={{ fontWeight: 650, fontSize: 14 }}>
          {t(`budgets.sections.${type}`)}
        </Typography>
        {typeEntries.length === 0 ? (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
            {t("budgets.sections.empty")}
          </Typography>
        ) : (
          <>
            <TableContainer sx={{ mt: 1 }}>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>{t("budgets.table.concept")}</TableCell>
                    <TableCell>{t("budgets.table.category")}</TableCell>
                    <TableCell>{t("budgets.table.frequency")}</TableCell>
                    <TableCell>{t("budgets.table.currency")}</TableCell>
                    <TableCell align="right">
                      {t("budgets.table.amount")}
                    </TableCell>
                    <TableCell>{t("budgets.table.notes")}</TableCell>
                    <TableCell align="right">
                      {t("budgets.table.actions")}
                    </TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {typeEntries.map((typeEntry) => (
                    <TableRow key={typeEntry.id}>
                      <TableCell>{typeEntry.concept}</TableCell>
                      <TableCell>
                        {categoryLabel(typeEntry.categoryId)}
                      </TableCell>
                      <TableCell>
                        {t(`budgets.frequency.${typeEntry.frequency}`)}
                      </TableCell>
                      <TableCell>{typeEntry.currency}</TableCell>
                      <TableCell sx={amountCellSx}>
                        {money(typeEntry.amount, typeEntry.currency)}
                      </TableCell>
                      <TableCell>{typeEntry.notes ?? "—"}</TableCell>
                      <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                        <Button
                          size="small"
                          aria-label={t("budgets.actions.editNamed", {
                            concept: typeEntry.concept,
                          })}
                          onClick={() => {
                            entryMutation.reset();
                            setEntryDialog({ entry: typeEntry });
                          }}
                        >
                          {t("budgets.actions.edit")}
                        </Button>
                        <Button
                          size="small"
                          color="error"
                          aria-label={t("budgets.actions.deleteNamed", {
                            concept: typeEntry.concept,
                          })}
                          onClick={() => {
                            deleteMutation.reset();
                            setDeleteTarget(typeEntry);
                          }}
                        >
                          {t("budgets.actions.delete")}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
            {subtotals.map(([currency, bucket]) => (
              <Box
                key={currency}
                sx={{
                  display: "flex",
                  justifyContent: "flex-end",
                  alignItems: "baseline",
                  gap: 1,
                  mt: 0.75,
                  flexWrap: "wrap",
                }}
              >
                <Typography variant="caption" color="text.secondary">
                  {`${t("budgets.sections.subtotal", { currency })} · ${t("budgets.summary.monthly")}`}
                </Typography>
                <Typography
                  variant="caption"
                  sx={{ fontVariantNumeric: "tabular-nums", fontWeight: 650 }}
                >
                  {money(decimalOf(bucket.monthly, currency), currency)}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {t("budgets.summary.annual")}
                </Typography>
                <Typography
                  variant="caption"
                  sx={{ fontVariantNumeric: "tabular-nums", fontWeight: 650 }}
                >
                  {money(decimalOf(bucket.annual, currency), currency)}
                </Typography>
              </Box>
            ))}
          </>
        )}
      </Paper>
    );
  };

  const summary = summaryQuery.data;

  const renderSummary = () => {
    if (!summary || summary.currencies.length === 0) return null;
    return (
      <Paper
        component="section"
        aria-label={t("budgets.summary.title")}
        variant="outlined"
        sx={{ borderRadius: "12px", px: 1.5, py: 1.25, mb: 2 }}
      >
        <Typography sx={{ fontWeight: 650, fontSize: 14 }}>
          {t("budgets.summary.title")}
        </Typography>
        {summary.currencies.map((group) => {
          const totals = group.totals;
          const outflowMonthly =
            minorOf(totals.expense.monthly, group.currency) +
            minorOf(totals.saving.monthly, group.currency) +
            minorOf(totals.debt.monthly, group.currency);
          const incomeMonthly = minorOf(totals.income.monthly, group.currency);
          const netMonthly = incomeMonthly - outflowMonthly;
          const outflowAnnual =
            minorOf(totals.expense.annual, group.currency) +
            minorOf(totals.saving.annual, group.currency) +
            minorOf(totals.debt.annual, group.currency);
          const netAnnual =
            minorOf(totals.income.annual, group.currency) - outflowAnnual;
          // INV-PRB-04: informational only — the hint never blocks and
          // never blames; it just surfaces the planned imbalance.
          const deficit = outflowMonthly > incomeMonthly;
          const rows: {
            key: "income" | "expense" | "saving" | "debt" | "net";
            label: string;
            monthly: string;
            annual: string;
            strong?: boolean;
          }[] = [
            {
              key: "income",
              label: t("budgets.sections.income"),
              monthly: totals.income.monthly,
              annual: totals.income.annual,
            },
            {
              key: "expense",
              label: t("budgets.sections.expense"),
              monthly: totals.expense.monthly,
              annual: totals.expense.annual,
            },
          ];
          // S2: saving/debt rows appear only when that type has entries
          // in this currency; income/expense rows always show.
          if (typeHasEntries("saving", group.currency)) {
            rows.push({
              key: "saving",
              label: t("budgets.sections.saving"),
              monthly: totals.saving.monthly,
              annual: totals.saving.annual,
            });
          }
          if (typeHasEntries("debt", group.currency)) {
            rows.push({
              key: "debt",
              label: t("budgets.sections.debt"),
              monthly: totals.debt.monthly,
              annual: totals.debt.annual,
            });
          }
          rows.push({
            key: "net",
            label: t("budgets.summary.net"),
            monthly: decimalOf(netMonthly, group.currency),
            annual: decimalOf(netAnnual, group.currency),
            strong: true,
          });
          return (
            <Box
              key={group.currency}
              role="group"
              aria-label={group.currency}
              sx={{ mt: 1.25 }}
            >
              <Typography
                variant="caption"
                color="text.secondary"
                sx={{ fontWeight: 700 }}
              >
                {group.currency}
              </Typography>
              <TableContainer sx={{ mt: 0.5 }}>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>{group.currency}</TableCell>
                      <TableCell align="right">
                        {t("budgets.summary.monthly")}
                      </TableCell>
                      <TableCell align="right">
                        {t("budgets.summary.annual")}
                      </TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {rows.map((row) => (
                      <TableRow key={row.key}>
                        <TableCell
                          sx={row.strong ? { fontWeight: 700 } : undefined}
                        >
                          {row.label}
                        </TableCell>
                        <TableCell
                          sx={{
                            ...amountCellSx,
                            ...(row.strong ? { fontWeight: 700 } : {}),
                          }}
                        >
                          {money(row.monthly, group.currency)}
                        </TableCell>
                        <TableCell
                          sx={{
                            ...amountCellSx,
                            ...(row.strong ? { fontWeight: 700 } : {}),
                          }}
                        >
                          {money(row.annual, group.currency)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
              {deficit ? (
                <Alert severity="info" sx={{ mt: 1 }}>
                  {t("budgets.summary.deficitWarning", {
                    currency: group.currency,
                  })}
                </Alert>
              ) : null}
            </Box>
          );
        })}
      </Paper>
    );
  };

  const loading = entriesQuery.isLoading || summaryQuery.isLoading;
  const loadError = entriesQuery.isError || summaryQuery.isError;

  return (
    <Box sx={{ display: "flex", minHeight: "100vh", alignItems: "stretch" }}>
      {desktop ? (
        <Sidebar
          collapsed={effectiveRailCollapsed}
          onToggleCollapsed={toggleRail}
          onOpenManagement={setManagement}
          onNavigateList={navigateToMovements}
          onNavigateReports={navigateToReports}
          active="budgets"
        />
      ) : null}

      <Box
        sx={{
          flex: 1,
          minWidth: 0,
          display: "flex",
          flexDirection: "column",
        }}
      >
        <TopBar
          crumbKey="nav.budget"
          pendingCount={0}
          desktop={desktop}
          onNewMovement={() => setMovementOpen(true)}
          onOpenManagement={setManagement}
        />

        <Box
          sx={{
            px: { xs: 1.75, md: 2.75 },
            pt: { xs: 1.5, md: 2 },
            pb: { xs: 1.25, md: 1.75 },
            borderBottom: "1px solid",
            borderColor: "divider",
          }}
        >
          <Box sx={{ display: "flex", alignItems: "baseline", gap: 1.25 }}>
            <Typography
              component="h2"
              sx={{ fontSize: { xs: 13, md: 14 }, fontWeight: 750 }}
            >
              {t("budgets.title")}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {t("budgets.subtitle")}
            </Typography>
          </Box>
          <Box
            sx={{
              mt: 1.25,
              display: "flex",
              gap: 1,
              flexWrap: "wrap",
              alignItems: "center",
            }}
          >
            <Button
              size="small"
              variant="contained"
              disabled={loadError}
              onClick={() => {
                entryMutation.reset();
                setEntryDialog({ entry: null });
              }}
              sx={desktop ? undefined : { minHeight: 44 }}
            >
              {t("budgets.newEntry")}
            </Button>
            <Button
              size="small"
              variant="outlined"
              disabled={loadError}
              onClick={() => setProjectionOpen(true)}
              sx={desktop ? undefined : { minHeight: 44 }}
            >
              {t("budgets.projection.action")}
            </Button>
          </Box>
        </Box>

        <Box
          sx={{
            px: { xs: 1.75, md: 2.75 },
            pt: { xs: 1.75, md: 2.25 },
            pb: {
              xs: MOBILE_FAB_BOTTOM_CLEARANCE,
              md: 7.5,
            },
          }}
        >
          {loading ? (
            <Box
              data-part="budgets-skeleton"
              aria-label={t("budgets.loading")}
              sx={{ display: "grid", gap: 1 }}
            >
              <Skeleton variant="rounded" height={72} />
              <Skeleton variant="rounded" height={52} />
              <Skeleton variant="rounded" height={52} />
            </Box>
          ) : loadError ? (
            <Alert
              severity="error"
              action={
                <Button
                  color="inherit"
                  size="small"
                  onClick={() => {
                    void entriesQuery.refetch();
                    void summaryQuery.refetch();
                  }}
                >
                  {t("budgets.retry")}
                </Button>
              }
            >
              {t("budgets.loadError")}{" "}
              {errorMessage(entriesQuery.error ?? summaryQuery.error, t)}
            </Alert>
          ) : (
            <>
              {renderSummary()}
              {entries.length === 0 &&
              (summary?.currencies.length ?? 0) === 0 ? (
                <Typography variant="body2" color="text.secondary">
                  {t("budgets.empty")}
                </Typography>
              ) : null}
              {ENTRY_TYPES.map((type) => renderTypeSection(type))}
            </>
          )}
        </Box>
      </Box>

      {desktop ? null : (
        <MobileNav
          onNavigateList={navigateToMovements}
          onNavigateReports={navigateToReports}
          onNewMovement={() => setMovementOpen(true)}
          active="budgets"
        />
      )}

      {entryDialog ? (
        <EntryDialog
          entry={entryDialog.entry}
          categories={categories}
          currencies={
            currencyCodes.length ? currencyCodes : [defaultCurrency]
          }
          defaultCurrency={defaultCurrency}
          submitting={entryMutation.isPending}
          error={
            entryMutation.error ? errorMessage(entryMutation.error, t) : null
          }
          onClose={() => setEntryDialog(null)}
          onSave={(payload) =>
            entryMutation.mutate({
              entryId: entryDialog.entry?.id ?? null,
              payload,
            })
          }
        />
      ) : null}

      {projectionOpen ? (
        <ProjectionReviewDialog
          currency={defaultCurrency}
          categories={categories}
          existingEntries={entries}
          onClose={() => setProjectionOpen(false)}
        />
      ) : null}

      {deleteTarget ? (
        <DeleteEntryDialog
          entry={deleteTarget}
          submitting={deleteMutation.isPending}
          error={
            deleteMutation.error ? errorMessage(deleteMutation.error, t) : null
          }
          onClose={() => setDeleteTarget(null)}
          onConfirm={() => deleteMutation.mutate(deleteTarget.id)}
        />
      ) : null}

      {/* Shared chrome (S15/T16 pattern): the same movement and
          management dialogs the ledger and reports pages own. */}
      <NewMovementDialog
        open={movementOpen}
        categories={categories}
        accounts={accounts}
        defaultCurrency={defaultCurrency}
        currencies={currencyCodes}
        timezone={workspace?.timezone}
        exponentOf={exponentOf}
        submitting={createMutation.isPending}
        error={
          createMutation.error ? errorMessage(createMutation.error, t) : null
        }
        onClose={() => setMovementOpen(false)}
        onSubmit={onSubmit}
        onCreateCategory={createCategoryInline}
        onReceiptConfirmed={() => {
          void invalidateAfterMovement().then(() => setMovementOpen(false));
        }}
        onVoiceConfirmed={() => {
          void invalidateAfterMovement().then(() => setMovementOpen(false));
        }}
      />
      <AccountsDialog
        open={management === "accounts"}
        accounts={allAccounts}
        currencies={
          currencyCodes.length ? currencyCodes : [defaultCurrency]
        }
        submitting={accountMutation.isPending}
        error={
          accountMutation.error ? errorMessage(accountMutation.error, t) : null
        }
        onClose={() => setManagement(null)}
        onCreate={(input) =>
          accountMutation.mutate({ kind: "create", input })
        }
        onRevise={(id, input) =>
          accountMutation.mutate({ kind: "revise", id, input })
        }
        onArchive={(id) => accountMutation.mutate({ kind: "archive", id })}
        onUnarchive={(id) =>
          accountMutation.mutate({ kind: "unarchive", id })
        }
      />
      <CategoriesDialog
        open={management === "categories"}
        categories={categories}
        submitting={categoryMutation.isPending}
        error={
          categoryMutation.error
            ? errorMessage(categoryMutation.error, t)
            : null
        }
        onClose={() => setManagement(null)}
        onCreate={(input) =>
          categoryMutation.mutate({ kind: "create", input })
        }
        onRevise={(id, input) =>
          categoryMutation.mutate({ kind: "revise", id, input })
        }
        onArchive={(id) => categoryMutation.mutate({ kind: "archive", id })}
      />
      <CurrenciesDialog
        open={management === "currencies"}
        currencies={currencies}
        catalog={catalogQuery.data ?? []}
        submitting={currencyMutation.isPending}
        error={
          currencyMutation.error
            ? errorMessage(currencyMutation.error, t)
            : null
        }
        loadError={(() => {
          const queryError =
            currenciesQuery.error ??
            (management === "currencies" ? catalogQuery.error : null);
          return queryError ? errorMessage(queryError, t) : null;
        })()}
        onClose={() => setManagement(null)}
        onAdd={(code) => currencyMutation.mutate({ kind: "add", code })}
        onRevise={(id, input) =>
          currencyMutation.mutate({ kind: "revise", id, code: input.code })
        }
        onArchive={(id) => currencyMutation.mutate({ kind: "archive", id })}
      />
      <TicketsDialog
        open={management === "tickets"}
        onClose={() => setManagement(null)}
      />
      <PreferencesDialog
        open={management === "preferences"}
        workspace={workspace}
        currencies={currencyCodes}
        submitting={settingsMutation.isPending}
        error={
          settingsMutation.error
            ? errorMessage(settingsMutation.error, t)
            : null
        }
        onClose={() => setManagement(null)}
        onPatch={(patch) => settingsMutation.mutate(patch)}
      />
    </Box>
  );
}
