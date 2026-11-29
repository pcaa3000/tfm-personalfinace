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
  LinearProgress,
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
  todayInTimeZone,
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
  AccountView,
  CreateAccountInput,
  CreateCategoryInput,
  ReviseAccountInput,
} from "../ledger/types";
import {
  formatReportAmount,
  formatReportPercent,
} from "../reports/format";
import { navigateToMovements, navigateToReports } from "../reports/route";
import {
  createGoal,
  deleteGoal,
  distributeSavings,
  fetchGoals,
  fetchSavingsSummary,
  patchSavingsPlan,
  updateGoal,
  type GoalView,
  type SavingsAccountView,
} from "./api";

/** Desktop breakpoint shared with the ledger/reports artboards (S12-6). */
const DESKTOP_QUERY = "(min-width:960px)";
const AUTO_MINI_QUERY = "(min-width:960px) and (max-width:1179.98px)";

/** Positive decimal text, same rule the movement form enforces. */
const AMOUNT_PATTERN = /^\d+(\.\d+)?$/;

function isPositiveDecimal(value: string): boolean {
  return AMOUNT_PATTERN.test(value.trim()) && Number(value) > 0;
}

const tablePaperSx = { borderRadius: "12px", overflow: "hidden" } as const;
const amountCellSx = {
  textAlign: "right",
  fontVariantNumeric: "tabular-nums",
} as const;

// --- Dialogs ---------------------------------------------------------

interface DistributeDialogProps {
  sources: AccountView[];
  submitting: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: (sourceAccountId: string, amount: string) => void;
}

/**
 * S6 — "transferencia masiva": one source account + one amount, the
 * server splits it across the six accounts by configured percents.
 */
function DistributeDialog({
  sources,
  submitting,
  error,
  onClose,
  onConfirm,
}: DistributeDialogProps) {
  const { t } = useTranslation();
  const [sourceId, setSourceId] = useState("");
  const [amount, setAmount] = useState("");
  const [amountError, setAmountError] = useState(false);

  const submit = () => {
    if (!isPositiveDecimal(amount)) {
      setAmountError(true);
      return;
    }
    onConfirm(sourceId, amount.trim());
  };

  return (
    <Dialog open onClose={submitting ? undefined : onClose} maxWidth="xs" fullWidth>
      <DialogTitle>{t("savings.distribute.title")}</DialogTitle>
      <DialogContent sx={{ display: "grid", gap: 2, pt: 1 }}>
        <TextField
          select
          label={t("savings.distribute.source")}
          value={sourceId}
          onChange={(event) => setSourceId(event.target.value)}
        >
          {sources.map((account) => (
            <MenuItem key={account.id} value={account.id}>
              {`${account.name} · ${account.currency}`}
            </MenuItem>
          ))}
        </TextField>
        {sources.length === 0 ? (
          <Typography variant="caption" color="text.secondary">
            {t("savings.distribute.noSources")}
          </Typography>
        ) : null}
        <TextField
          label={t("savings.distribute.amount")}
          value={amount}
          onChange={(event) => {
            setAmount(event.target.value);
            setAmountError(false);
          }}
          error={amountError}
          helperText={
            amountError ? t("savings.distribute.amountInvalid") : undefined
          }
          slotProps={{ htmlInput: { inputMode: "decimal" } }}
        />
        {error ? <Alert severity="error">{error}</Alert> : null}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={submitting}>
          {t("savings.distribute.cancel")}
        </Button>
        <Button
          variant="contained"
          onClick={submit}
          disabled={submitting || sourceId === "" || sources.length === 0}
        >
          {submitting
            ? t("savings.distribute.confirming")
            : t("savings.distribute.confirm")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

interface TransferDialogProps {
  account: SavingsAccountView;
  /** Plan currency — summary items carry no per-account currency. */
  currency: string;
  sources: AccountView[];
  submitting: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: (sourceAccountId: string, amount: string) => void;
}

/**
 * S6 — individual transfer into one savings account, posted through
 * the existing `POST /transactions` transfer path (same code path the
 * ledger movement form uses).
 */
function TransferDialog({
  account,
  currency,
  sources,
  submitting,
  error,
  onClose,
  onConfirm,
}: TransferDialogProps) {
  const { t } = useTranslation();
  const [sourceId, setSourceId] = useState("");
  const [amount, setAmount] = useState("");
  const [amountError, setAmountError] = useState(false);

  const submit = () => {
    if (!isPositiveDecimal(amount)) {
      setAmountError(true);
      return;
    }
    onConfirm(sourceId, amount.trim());
  };

  return (
    <Dialog open onClose={submitting ? undefined : onClose} maxWidth="xs" fullWidth>
      <DialogTitle>
        {t("savings.transfer.title", { account: account.name })}
      </DialogTitle>
      <DialogContent sx={{ display: "grid", gap: 2, pt: 1 }}>
        <TextField
          select
          label={t("savings.transfer.source")}
          value={sourceId}
          onChange={(event) => setSourceId(event.target.value)}
        >
          {sources.map((source) => (
            <MenuItem key={source.id} value={source.id}>
              {source.name}
            </MenuItem>
          ))}
        </TextField>
        {sources.length === 0 ? (
          <Typography variant="caption" color="text.secondary">
            {t("savings.transfer.noSources", { currency })}
          </Typography>
        ) : null}
        <TextField
          label={t("savings.transfer.amount")}
          value={amount}
          onChange={(event) => {
            setAmount(event.target.value);
            setAmountError(false);
          }}
          error={amountError}
          helperText={
            amountError ? t("savings.transfer.amountInvalid") : undefined
          }
          slotProps={{ htmlInput: { inputMode: "decimal" } }}
        />
        {error ? <Alert severity="error">{error}</Alert> : null}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={submitting}>
          {t("savings.transfer.cancel")}
        </Button>
        <Button
          variant="contained"
          onClick={submit}
          disabled={submitting || sourceId === "" || sources.length === 0}
        >
          {submitting
            ? t("savings.transfer.confirming")
            : t("savings.transfer.confirm")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

interface ConfigDialogProps {
  accounts: SavingsAccountView[];
  targetPercent: number;
  submitting: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (targetPercent: number, percents: Map<string, number>) => void;
}

/**
 * S4 — plan configuration: the target savings % plus the six
 * per-account shares, validated client-side to sum exactly 100 before
 * the PATCH goes out (server errors still surface through `error`).
 */
function ConfigDialog({
  accounts,
  targetPercent,
  submitting,
  error,
  onClose,
  onSave,
}: ConfigDialogProps) {
  const { t } = useTranslation();
  const [target, setTarget] = useState(String(targetPercent));
  const [percents, setPercents] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      accounts.map((account) => [account.accountId, String(account.percent)]),
    ),
  );
  const [validationError, setValidationError] = useState<string | null>(null);

  const parsed = accounts.map((account) => ({
    accountId: account.accountId,
    raw: (percents[account.accountId] ?? "").trim(),
  }));
  const allValid = parsed.every(
    (entry) =>
      /^\d+(\.\d+)?$/.test(entry.raw) &&
      Number(entry.raw) >= 0 &&
      Number(entry.raw) <= 100,
  );
  const targetValid =
    /^\d+(\.\d+)?$/.test(target.trim()) &&
    Number(target) >= 0 &&
    Number(target) <= 100;
  const sum = parsed.reduce((total, entry) => total + (Number(entry.raw) || 0), 0);

  const submit = () => {
    if (!allValid || !targetValid) {
      setValidationError(t("savings.config.percentInvalid"));
      return;
    }
    if (sum !== 100) {
      setValidationError(t("savings.config.sumInvalid", { sum }));
      return;
    }
    onSave(
      Number(target),
      new Map(parsed.map((entry) => [entry.accountId, Number(entry.raw)])),
    );
  };

  return (
    <Dialog open onClose={submitting ? undefined : onClose} maxWidth="xs" fullWidth>
      <DialogTitle>{t("savings.config.title")}</DialogTitle>
      <DialogContent>
        {/* T8/S8: padding-top directly on DialogContent is overridden after
            DialogTitle in MUI's cascade; keep the floating-label headroom in
            this inner grid instead. 12px covers the measured ~9px overhang. */}
        <Box
          data-part="savings-config-dialog-fields"
          sx={{ display: "grid", gap: 2, pt: 1.5 }}
        >
          <TextField
            label={t("savings.config.targetPercent")}
            value={target}
            onChange={(event) => {
              setTarget(event.target.value);
              setValidationError(null);
            }}
            slotProps={{ htmlInput: { inputMode: "decimal" } }}
          />
          {accounts.map((account) => (
            <TextField
              key={account.accountId}
              label={account.name}
              value={percents[account.accountId] ?? ""}
              onChange={(event) => {
                setPercents((previous) => ({
                  ...previous,
                  [account.accountId]: event.target.value,
                }));
                setValidationError(null);
              }}
              slotProps={{ htmlInput: { inputMode: "decimal" } }}
            />
          ))}
          {validationError ? (
            <Alert severity="warning">{validationError}</Alert>
          ) : null}
          {error ? <Alert severity="error">{error}</Alert> : null}
        </Box>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={submitting}>
          {t("savings.config.cancel")}
        </Button>
        <Button variant="contained" onClick={submit} disabled={submitting}>
          {submitting ? t("savings.config.saving") : t("savings.config.save")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

interface GoalDialogProps {
  /** null = create, a GoalView = edit. */
  goal: GoalView | null;
  accounts: { id: string; name: string }[];
  submitting: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (payload: {
    name: string;
    accountId: string;
    target: string;
    deadline: string | null;
  }) => void;
}

/**
 * T9/S6 — goal create/edit dialog: name, the anchored savings account,
 * a decimal target and an optional deadline. The same form covers
 * create and edit (accountId included — re-anchoring stays inside
 * kind="savings" accounts because the select only offers those).
 */
function GoalDialog({
  goal,
  accounts,
  submitting,
  error,
  onClose,
  onSave,
}: GoalDialogProps) {
  const { t } = useTranslation();
  const [name, setName] = useState(goal?.name ?? "");
  const [accountId, setAccountId] = useState(goal?.accountId ?? "");
  const [target, setTarget] = useState(goal?.target ?? "");
  const [deadline, setDeadline] = useState(goal?.deadline ?? "");
  const [validationError, setValidationError] = useState(false);

  const submit = () => {
    if (name.trim() === "" || accountId === "" || !isPositiveDecimal(target)) {
      setValidationError(true);
      return;
    }
    onSave({
      name: name.trim(),
      accountId,
      target: target.trim(),
      deadline: deadline === "" ? null : deadline,
    });
  };

  return (
    <Dialog open onClose={submitting ? undefined : onClose} maxWidth="xs" fullWidth>
      <DialogTitle>
        {goal ? t("savings.goals.dialog.titleEdit") : t("savings.goals.dialog.titleNew")}
      </DialogTitle>
      <DialogContent sx={{ display: "grid", gap: 2, pt: 1 }}>
        <TextField
          label={t("savings.goals.dialog.name")}
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            setValidationError(false);
          }}
        />
        <TextField
          select
          label={t("savings.goals.dialog.account")}
          value={accountId}
          onChange={(event) => {
            setAccountId(event.target.value);
            setValidationError(false);
          }}
        >
          {accounts.map((account) => (
            <MenuItem key={account.id} value={account.id}>
              {account.name}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          label={t("savings.goals.dialog.target")}
          value={target}
          onChange={(event) => {
            setTarget(event.target.value);
            setValidationError(false);
          }}
          slotProps={{ htmlInput: { inputMode: "decimal" } }}
        />
        <TextField
          type="date"
          label={t("savings.goals.dialog.deadline")}
          value={deadline}
          onChange={(event) => setDeadline(event.target.value)}
          slotProps={{ inputLabel: { shrink: true } }}
        />
        {validationError ? (
          <Alert severity="warning">{t("savings.goals.dialog.invalid")}</Alert>
        ) : null}
        {error ? <Alert severity="error">{error}</Alert> : null}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={submitting}>
          {t("savings.goals.dialog.cancel")}
        </Button>
        <Button
          variant="contained"
          onClick={submit}
          disabled={submitting || accounts.length === 0}
        >
          {submitting
            ? t("savings.goals.dialog.saving")
            : t("savings.goals.dialog.save")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// --- Page ------------------------------------------------------------

/**
 * Savings plan page (savings-plan T5, S5+S6) at '#/ahorro': the six
 * real `kind="savings"` accounts with balance, configured %, suggested
 * and transferred month amounts, the recommendation card, and the
 * mass/individual transfer + plan-config actions. Shares the app
 * chrome with the ledger and reports pages (S15/T16 pattern).
 */
export function SavingsPage() {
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
  const [distributeOpen, setDistributeOpen] = useState(false);
  const [transferTarget, setTransferTarget] =
    useState<SavingsAccountView | null>(null);
  const [configOpen, setConfigOpen] = useState(false);
  const [goalDialog, setGoalDialog] = useState<{
    goal: GoalView | null;
  } | null>(null);

  const queryClient = useQueryClient();
  const summaryQuery = useQuery({
    queryKey: ["savings", "summary"],
    queryFn: fetchSavingsSummary,
  });
  const goalsQuery = useQuery({
    queryKey: ["savings", "goals"],
    queryFn: fetchGoals,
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
  // S6: the transfer source is the checking/income account — never a
  // savings account (those are the destinations).
  const sourceAccounts = accounts.filter((a) => a.kind !== "savings");

  // The summary is single-currency (the plan currency, resolved
  // server-side from the workspace default).
  const summaryCurrency =
    summaryQuery.data?.currency ?? workspace?.defaultCurrency ?? "PEN";

  const money = (minor: string, currency: string) =>
    formatReportAmount(
      minorToDecimalString(BigInt(minor), exponentOf(currency)),
      currency,
      i18n.language,
    );

  const invalidateSavings = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["savings"] }),
      queryClient.invalidateQueries({ queryKey: ["transactions"] }),
      queryClient.invalidateQueries({ queryKey: ["balance"] }),
    ]);

  const distributeMutation = useMutation({
    mutationFn: async (input: { sourceAccountId: string; amount: string }) => {
      const source = sourceAccounts.find(
        (a) => a.id === input.sourceAccountId,
      );
      const currency = source?.currency ?? summaryCurrency;
      return distributeSavings({
        sourceAccountId: input.sourceAccountId,
        amountMinor: Number(amountToMinor(input.amount, currency, exponentOf)),
        currency,
        businessDate: todayInTimeZone(workspace?.timezone ?? "UTC"),
        idempotencyKey: crypto.randomUUID(),
      });
    },
    onSuccess: async () => {
      await invalidateSavings();
      setDistributeOpen(false);
    },
  });

  const transferMutation = useMutation({
    mutationFn: async (input: {
      account: SavingsAccountView;
      sourceAccountId: string;
      amount: string;
    }) =>
      createTransactionOrQueue({
        type: "transfer",
        amount: input.amount,
        currency: summaryCurrency,
        businessDate: todayInTimeZone(workspace?.timezone ?? "UTC"),
        timezone: workspace?.timezone ?? "UTC",
        concept: t("savings.transferConcept", {
          account: input.account.name,
        }),
        accountId: input.sourceAccountId,
        destinationAccountId: input.account.accountId,
        categoryId: null,
        idempotencyKey: crypto.randomUUID(),
      }),
    onSuccess: async () => {
      await invalidateSavings();
      setTransferTarget(null);
    },
  });

  const planMutation = useMutation({
    mutationFn: async (input: {
      targetPercent: number;
      percents: Map<string, number>;
    }) =>
      patchSavingsPlan({
        targetPercent: input.targetPercent,
        percentages: (summaryQuery.data?.accounts ?? []).map((account) => ({
          accountId: account.accountId,
          percent: input.percents.get(account.accountId) ?? account.percent,
        })),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["savings"] });
      setConfigOpen(false);
    },
  });

  const goalMutation = useMutation({
    mutationFn: async (input: {
      goalId: string | null;
      payload: {
        name: string;
        accountId: string;
        target: string;
        deadline: string | null;
      };
    }) => {
      if (input.goalId === null) {
        return createGoal({
          name: input.payload.name,
          accountId: input.payload.accountId,
          target: input.payload.target,
          ...(input.payload.deadline !== null
            ? { deadline: input.payload.deadline }
            : {}),
        });
      }
      return updateGoal(input.goalId, {
        name: input.payload.name,
        accountId: input.payload.accountId,
        target: input.payload.target,
        deadline: input.payload.deadline,
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["savings"] });
      setGoalDialog(null);
    },
  });

  const goalDeleteMutation = useMutation({
    mutationFn: deleteGoal,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["savings"] });
    },
  });

  // --- Shared-chrome mutations (same wiring as LedgerPage/ReportsPage) ---

  const invalidateAfterMovement = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["savings"] }),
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

  const summary = summaryQuery.data;
  const recommendation = summary?.recommendation;
  const defaultCurrency = workspace?.defaultCurrency ?? "PEN";

  // T9/S6: goal anchors — every active kind="savings" account (the six
  // plan accounts plus any user-created ones, deduped).
  const goalAccounts: { id: string; name: string }[] = [
    ...accounts
      .filter((a) => a.kind === "savings")
      .map((a) => ({ id: a.id, name: a.name })),
    ...(summary?.accounts ?? [])
      .filter(
        (plan) => !accounts.some((existing) => existing.id === plan.accountId),
      )
      .map((plan) => ({ id: plan.accountId, name: plan.name })),
  ];
  const goals = goalsQuery.data ?? [];
  const goalMoney = (decimal: string, currency: string) =>
    formatReportAmount(decimal, currency, i18n.language);
  const deadlineFormatter = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: "medium",
  });

  // Transfer sources are the non-savings accounts in the plan currency
  // — the API rejects a cross-currency distribute anyway.
  const distributeSources = sourceAccounts.filter(
    (source) => source.currency === summaryCurrency,
  );
  const sourcesFor = (account: SavingsAccountView) =>
    distributeSources.filter((source) => source.id !== account.accountId);

  const accountActions = (account: SavingsAccountView) => (
    <Button
      size="small"
      variant="outlined"
      onClick={() => {
        transferMutation.reset();
        setTransferTarget(account);
      }}
    >
      {t("savings.transfer.action")}
    </Button>
  );

  return (
    <Box sx={{ display: "flex", minHeight: "100vh", alignItems: "stretch" }}>
      {desktop ? (
        <Sidebar
          collapsed={effectiveRailCollapsed}
          onToggleCollapsed={toggleRail}
          onOpenManagement={setManagement}
          onNavigateList={navigateToMovements}
          onNavigateReports={navigateToReports}
          active="savings"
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
          crumbKey="nav.savings"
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
              {t("savings.title")}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {t("savings.subtitle")}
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
              disabled={summaryQuery.isError}
              onClick={() => {
                distributeMutation.reset();
                setDistributeOpen(true);
              }}
              sx={desktop ? undefined : { minHeight: 44 }}
            >
              {t("savings.distribute.action")}
            </Button>
            <Button
              size="small"
              variant="outlined"
              disabled={summaryQuery.isError}
              onClick={() => {
                planMutation.reset();
                setConfigOpen(true);
              }}
              sx={desktop ? undefined : { minHeight: 44 }}
            >
              {t("savings.config.action")}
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
          {summaryQuery.isLoading ? (
            <Box
              data-part="savings-skeleton"
              aria-label={t("savings.loading")}
              sx={{ display: "grid", gap: 1 }}
            >
              <Skeleton variant="rounded" height={72} />
              <Skeleton variant="rounded" height={52} />
              <Skeleton variant="rounded" height={52} />
              <Skeleton variant="rounded" height={52} />
            </Box>
          ) : summaryQuery.isError ? (
            <Alert
              severity="error"
              action={
                <Button
                  color="inherit"
                  size="small"
                  onClick={() => void summaryQuery.refetch()}
                >
                  {t("savings.retry")}
                </Button>
              }
            >
              {t("savings.loadError")}{" "}
              {errorMessage(summaryQuery.error, t)}
            </Alert>
          ) : summary ? (
            <>
              {recommendation ? (
                <Paper
                  variant="outlined"
                  sx={{ borderRadius: "12px", px: 1.5, py: 1.25, mb: 2 }}
                >
                  <Typography
                    variant="caption"
                    color="text.secondary"
                    sx={{ display: "block" }}
                  >
                    {t("savings.recommendation.title")}
                  </Typography>
                  <Typography
                    sx={{
                      fontWeight: 700,
                      fontSize: 16,
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    {`${formatReportPercent(recommendation.recommendedPercent, i18n.language)} · ${money(recommendation.recommendedMinor, summaryCurrency)}`}
                  </Typography>
                  <Typography
                    variant="caption"
                    color="text.secondary"
                    sx={{ display: "block" }}
                  >
                    {recommendation.basis === "average"
                      ? t("savings.recommendation.basisAverage", {
                          months: recommendation.monthsWithData,
                        })
                      : t("savings.recommendation.basisReference")}
                  </Typography>
                </Paper>
              ) : null}

              {summary.excludedAccounts.length > 0 ? (
                <Typography
                  variant="caption"
                  color="text.secondary"
                  sx={{ display: "block", mb: 1 }}
                >
                  {t("savings.excluded", {
                    names: summary.excludedAccounts
                      .map((a) => `${a.name} (${a.currency})`)
                      .join(", "),
                  })}
                </Typography>
              ) : null}

              {summary.accounts.length === 0 ? (
                <Typography variant="body2" color="text.secondary">
                  {t("savings.empty")}
                </Typography>
              ) : !desktop ? (
                <Box sx={{ display: "grid", gap: 1 }}>
                  {summary.accounts.map((account) => (
                    <Paper
                      key={account.accountId}
                      variant="outlined"
                      sx={{
                        borderRadius: "12px",
                        px: 1.5,
                        py: 1.25,
                        display: "grid",
                        gap: 0.5,
                      }}
                    >
                      <Box
                        sx={{
                          display: "flex",
                          justifyContent: "space-between",
                          gap: 1,
                          alignItems: "start",
                        }}
                      >
                        <Typography
                          sx={{ fontWeight: 650, fontSize: 14, minWidth: 0 }}
                        >
                          {account.name}
                        </Typography>
                        <Box sx={{ textAlign: "right", flexShrink: 0 }}>
                          <Typography
                            variant="caption"
                            color="text.secondary"
                            sx={{ display: "block" }}
                          >
                            {t("savings.table.balance")}
                          </Typography>
                          <Typography
                            sx={{
                              fontWeight: 700,
                              fontVariantNumeric: "tabular-nums",
                            }}
                          >
                            {money(account.balanceMinor, summaryCurrency)}
                          </Typography>
                        </Box>
                      </Box>
                      {[
                        [
                          t("savings.table.percent"),
                          formatReportPercent(account.percent, i18n.language),
                        ],
                        [
                          t("savings.table.suggested"),
                          money(
                            account.suggestedThisMonthMinor,
                            summaryCurrency,
                          ),
                        ],
                        [
                          t("savings.table.transferred"),
                          money(
                            account.transferredThisMonthMinor,
                            summaryCurrency,
                          ),
                        ],
                      ].map(([label, value]) => (
                        <Box
                          key={label as string}
                          sx={{
                            display: "flex",
                            justifyContent: "space-between",
                            gap: 1,
                          }}
                        >
                          <Typography
                            variant="caption"
                            color="text.secondary"
                          >
                            {label}
                          </Typography>
                          <Typography
                            variant="caption"
                            sx={{
                              fontVariantNumeric: "tabular-nums",
                              textAlign: "right",
                            }}
                          >
                            {value}
                          </Typography>
                        </Box>
                      ))}
                      <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
                        {accountActions(account)}
                      </Box>
                    </Paper>
                  ))}
                </Box>
              ) : (
                <TableContainer
                  component={Paper}
                  variant="outlined"
                  sx={tablePaperSx}
                >
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>{t("savings.table.account")}</TableCell>
                        <TableCell align="right">
                          {t("savings.table.balance")}
                        </TableCell>
                        <TableCell align="right">
                          {t("savings.table.percent")}
                        </TableCell>
                        <TableCell align="right">
                          {t("savings.table.suggested")}
                        </TableCell>
                        <TableCell align="right">
                          {t("savings.table.transferred")}
                        </TableCell>
                        <TableCell align="right">
                          {t("savings.table.actions")}
                        </TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {summary.accounts.map((account) => (
                        <TableRow key={account.accountId}>
                          <TableCell>{account.name}</TableCell>
                          <TableCell sx={amountCellSx}>
                            {money(account.balanceMinor, summaryCurrency)}
                          </TableCell>
                          <TableCell sx={amountCellSx}>
                            {formatReportPercent(
                              account.percent,
                              i18n.language,
                            )}
                          </TableCell>
                          <TableCell sx={amountCellSx}>
                            {money(
                              account.suggestedThisMonthMinor,
                              summaryCurrency,
                            )}
                          </TableCell>
                          <TableCell sx={amountCellSx}>
                            {money(
                              account.transferredThisMonthMinor,
                              summaryCurrency,
                            )}
                          </TableCell>
                          <TableCell align="right">
                            {accountActions(account)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}

              {/* T9/S6 — goals anchored to the savings accounts, with
                  progress = account balance vs target. */}
              <Paper
                variant="outlined"
                sx={{ borderRadius: "12px", px: 1.5, py: 1.25, mt: 2 }}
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
                    {t("savings.goals.title")}
                  </Typography>
                  <Button
                    size="small"
                    variant="outlined"
                    onClick={() => {
                      goalMutation.reset();
                      setGoalDialog({ goal: null });
                    }}
                    sx={desktop ? undefined : { minHeight: 44 }}
                  >
                    {t("savings.goals.new")}
                  </Button>
                </Box>
                {goalsQuery.isError ? (
                  <Alert
                    severity="error"
                    sx={{ mt: 1 }}
                    action={
                      <Button
                        color="inherit"
                        size="small"
                        onClick={() => void goalsQuery.refetch()}
                      >
                        {t("savings.retry")}
                      </Button>
                    }
                  >
                    {t("savings.goals.loadError")}{" "}
                    {errorMessage(goalsQuery.error, t)}
                  </Alert>
                ) : goals.length === 0 ? (
                  <Typography
                    variant="body2"
                    color="text.secondary"
                    sx={{ mt: 1 }}
                  >
                    {t("savings.goals.empty")}
                  </Typography>
                ) : (
                  <Box sx={{ display: "grid", gap: 1.25, mt: 1.25 }}>
                    {goals.map((goal) => (
                      <Box key={goal.id} sx={{ display: "grid", gap: 0.5 }}>
                        <Box
                          sx={{
                            display: "flex",
                            justifyContent: "space-between",
                            gap: 1,
                            alignItems: "start",
                          }}
                        >
                          <Box sx={{ minWidth: 0 }}>
                            <Typography
                              sx={{ fontWeight: 650, fontSize: 14 }}
                            >
                              {goal.name}
                            </Typography>
                            <Typography
                              variant="caption"
                              color="text.secondary"
                            >
                              {goal.accountName}
                            </Typography>
                          </Box>
                          <Box sx={{ display: "flex", flexShrink: 0 }}>
                            <Button
                              size="small"
                              aria-label={t("savings.goals.editNamed", {
                                name: goal.name,
                              })}
                              onClick={() => {
                                goalMutation.reset();
                                setGoalDialog({ goal });
                              }}
                            >
                              {t("savings.goals.edit")}
                            </Button>
                            <Button
                              size="small"
                              color="error"
                              aria-label={t("savings.goals.deleteNamed", {
                                name: goal.name,
                              })}
                              disabled={goalDeleteMutation.isPending}
                              onClick={() =>
                                goalDeleteMutation.mutate(goal.id)
                              }
                            >
                              {t("savings.goals.delete")}
                            </Button>
                          </Box>
                        </Box>
                        <LinearProgress
                          variant="determinate"
                          value={Math.min(
                            100,
                            Math.max(0, goal.progressPercent),
                          )}
                          sx={{ borderRadius: 1, height: 6 }}
                        />
                        <Box
                          sx={{
                            display: "flex",
                            justifyContent: "space-between",
                            gap: 1,
                          }}
                        >
                          <Typography
                            variant="caption"
                            sx={{ fontVariantNumeric: "tabular-nums" }}
                          >
                            {`${goalMoney(goal.progress, goal.currency)} / ${goalMoney(goal.target, goal.currency)}`}
                          </Typography>
                          <Typography
                            variant="caption"
                            sx={{ fontVariantNumeric: "tabular-nums" }}
                          >
                            {`${goal.progressPercent}%`}
                          </Typography>
                        </Box>
                        {goal.deadline !== null ? (
                          <Typography
                            variant="caption"
                            color="text.secondary"
                          >
                            {t("savings.goals.deadlineLabel", {
                              date: deadlineFormatter.format(
                                new Date(`${goal.deadline}T00:00:00`),
                              ),
                            })}
                          </Typography>
                        ) : null}
                        {goal.reached ? (
                          <Typography variant="caption" color="success.main">
                            {t("savings.goals.reached")}
                          </Typography>
                        ) : null}
                      </Box>
                    ))}
                  </Box>
                )}
              </Paper>
            </>
          ) : null}
        </Box>
      </Box>

      {desktop ? null : (
        <MobileNav
          onNavigateList={navigateToMovements}
          onNavigateReports={navigateToReports}
          onNewMovement={() => setMovementOpen(true)}
          active="savings"
        />
      )}

      {distributeOpen ? (
        <DistributeDialog
          sources={distributeSources}
          submitting={distributeMutation.isPending}
          error={
            distributeMutation.error
              ? errorMessage(distributeMutation.error, t)
              : null
          }
          onClose={() => setDistributeOpen(false)}
          onConfirm={(sourceAccountId, amount) =>
            distributeMutation.mutate({ sourceAccountId, amount })
          }
        />
      ) : null}

      {transferTarget ? (
        <TransferDialog
          account={transferTarget}
          currency={summaryCurrency}
          sources={sourcesFor(transferTarget)}
          submitting={transferMutation.isPending}
          error={
            transferMutation.error
              ? errorMessage(transferMutation.error, t)
              : null
          }
          onClose={() => setTransferTarget(null)}
          onConfirm={(sourceAccountId, amount) =>
            transferMutation.mutate({
              account: transferTarget,
              sourceAccountId,
              amount,
            })
          }
        />
      ) : null}

      {configOpen && summary ? (
        <ConfigDialog
          accounts={[...summary.accounts]}
          targetPercent={summary.targetPercent}
          submitting={planMutation.isPending}
          error={
            planMutation.error
              ? errorMessage(planMutation.error, t)
              : null
          }
          onClose={() => setConfigOpen(false)}
          onSave={(targetPercent, percents) =>
            planMutation.mutate({ targetPercent, percents })
          }
        />
      ) : null}

      {goalDialog ? (
        <GoalDialog
          goal={goalDialog.goal}
          accounts={goalAccounts}
          submitting={goalMutation.isPending}
          error={
            goalMutation.error ? errorMessage(goalMutation.error, t) : null
          }
          onClose={() => setGoalDialog(null)}
          onSave={(payload) =>
            goalMutation.mutate({
              goalId: goalDialog.goal?.id ?? null,
              payload,
            })
          }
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
