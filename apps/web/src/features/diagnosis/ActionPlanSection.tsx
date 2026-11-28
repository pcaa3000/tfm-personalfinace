import {
  Box,
  Button,
  Chip,
  Paper,
  Typography,
  useMediaQuery,
  useTheme,
} from "@mui/material";
import { alpha } from "@mui/material/styles";
import { useId } from "react";

import { formatReportAmount, formatReportPercent } from "../reports/format";
import type {
  DiagnosisAction,
  DiagnosisActionCadence,
  DiagnosisActionHorizon,
  DiagnosisActionKind,
} from "./model";

/**
 * financial-diagnosis T18 (S10, S14, S25) — presentational full-width panel
 * for the evidence-backed savings/cost-reduction plan. The component renders
 * the model's priority order verbatim: there is no fixed four-step catalog
 * and no local reordering. Every action already carries a positive monthly
 * savings estimate and a specific object; empty/unavailable input renders an
 * honest empty state instead of generic advice. Monetary and percent values
 * are decimal strings at the model boundary and are formatted only for
 * display through the shared Intl-based report formatters. Copy is a typed
 * prop so integration localizes centrally; behavior is integration-owned
 * through a typed callback and/or optional href.
 */

/** Model action plus the optional integration-supplied link target. */
export type ActionPlanAction = DiagnosisAction & { readonly href?: string };

export interface ActionPlanTextArgs {
  /** Exact model action being rendered. */
  readonly action: ActionPlanAction;
  /** Intl-formatted estimated monthly savings/cost avoidance. */
  readonly formattedAmount: string;
  /** Localized label for the action horizon. */
  readonly horizonLabel: string;
  /** Display-only formatter for additional monetary evidence. */
  readonly formatAmount: (amount: string) => string;
  /** Display-only formatter for percent evidence. */
  readonly formatPercent: (percent: string) => string;
  /** Localized cadence label for recurring fixed-charge evidence. */
  readonly cadenceLabel: (cadence: DiagnosisActionCadence) => string;
}

export interface ActionPlanStepCopy {
  readonly title: (args: ActionPlanTextArgs) => string;
  readonly explanation: (args: ActionPlanTextArgs) => string;
  readonly actionLabel: (args: ActionPlanTextArgs) => string;
}

export interface ActionPlanCopy {
  readonly title: string;
  readonly hint: string;
  readonly emptyTitle: string;
  readonly emptyBody: string;
  readonly listAriaLabel: string;
  readonly stepCountLabel: (count: number) => string;
  readonly horizonLabels: Readonly<Record<DiagnosisActionHorizon, string>>;
  readonly cadenceLabels: Readonly<Record<DiagnosisActionCadence, string>>;
  /** Monetary impact pill text — the exact estimate, never a generic impact. */
  readonly impactText: (args: ActionPlanTextArgs) => string;
  readonly steps: Readonly<Record<DiagnosisActionKind, ActionPlanStepCopy>>;
}

/** Copy input accepted by the component: every field is overridable. */
export type ActionPlanCopyInput = Partial<
  Omit<ActionPlanCopy, "horizonLabels" | "cadenceLabels" | "steps">
> & {
  readonly horizonLabels?: Partial<
    Readonly<Record<DiagnosisActionHorizon, string>>
  >;
  readonly cadenceLabels?: Partial<
    Readonly<Record<DiagnosisActionCadence, string>>
  >;
  readonly steps?: {
    readonly [K in DiagnosisActionKind]?: Partial<ActionPlanStepCopy>;
  };
};

function defaultImpactText({
  action,
  formattedAmount,
}: ActionPlanTextArgs): string {
  return action.kind === "debt_interest"
    ? `Intereses evitados · ${formattedAmount} este mes`
    : `Ahorro estimado · ${formattedAmount}/mes`;
}

function chargeCountText(count: number): string {
  return count === 1 ? "cargo discrecional" : "cargos discrecionales";
}

function monthCountText(count: number): string {
  return count === 1 ? "mes" : "meses";
}

/** Spanish defaults aligned with the artboard voice (S10 exact phrases). */
export const defaultActionPlanCopy: ActionPlanCopy = {
  title: "Plan de acción secuenciado",
  hint: "Ordenado para proteger liquidez antes de optimizar",
  emptyTitle: "Sin plan de acción disponible.",
  emptyBody:
    "No hay acciones específicas con ahorro mensual estimable a partir de la evidencia disponible; el panel queda vacío sin consejos genéricos.",
  listAriaLabel: "Pasos del plan de acción",
  stepCountLabel: (count) => (count === 1 ? "1 paso" : `${count} pasos`),
  horizonLabels: {
    today: "Hoy",
    this_week: "Esta semana",
    this_month: "Este mes",
  },
  cadenceLabels: {
    weekly: "semanal",
    biweekly: "quincenal",
    monthly: "mensual",
    quarterly: "trimestral",
  },
  impactText: defaultImpactText,
  steps: {
    debt_interest: {
      title: ({ action, formatAmount }) => {
        if (action.evidence.type !== "debt_interest") {
          return `Revisar ${action.objectLabel}`;
        }
        return `Adelantar ${formatAmount(action.evidence.paymentAmount)} a ${action.objectLabel}`;
      },
      explanation: ({ action, formattedAmount, formatPercent }) => {
        if (action.evidence.type !== "debt_interest") {
          return `El optimizador estima ${formattedAmount} de intereses evitados este mes.`;
        }
        return `El pago extra priorizado evita aproximadamente ${formattedAmount} de intereses este mes; tasa anual declarada del ${formatPercent(action.evidence.annualRatePercent)}.`;
      },
      actionLabel: () => "Revisar deuda",
    },
    avoidable_expense: {
      title: ({ action }) => `Reducir gasto en ${action.objectLabel}`,
      explanation: ({ action, formatAmount }) => {
        if (action.evidence.type !== "avoidable_expense") {
          return `El reporte mensual respalda una reducción estimada en ${action.objectLabel}.`;
        }
        return `El reporte mensual detectó ${formatAmount(action.evidence.total)} en ${action.evidence.operationCount} ${chargeCountText(action.evidence.operationCount)} de ${action.objectLabel}. Revisa cuáles puedes reducir sin tocar necesidades esenciales.`;
      },
      actionLabel: () => "Revisar gastos",
    },
    recurring_fixed_charge: {
      title: ({ action }) => `Revisar o cancelar ${action.objectLabel}`,
      explanation: ({
        action,
        formattedAmount,
        formatAmount,
        cadenceLabel,
      }) => {
        if (action.evidence.type !== "recurring_fixed_charge") {
          return `La evidencia recurrente respalda una revisión de ${action.objectLabel}.`;
        }
        return `El cargo fijo típico es ${formatAmount(action.evidence.typicalAmount)} con cadencia ${cadenceLabel(action.evidence.cadence)}; normalizado equivale a ${formattedAmount}/mes. La evidencia solo prueba cargos recurrentes: revisa, cancela o renegocia si corresponde.`;
      },
      actionLabel: () => "Revisar cargo",
    },
    restaurant_delivery_ratio: {
      title: ({ action, formatPercent }) => {
        if (action.evidence.type !== "restaurant_delivery_ratio") {
          return `Reducir ${action.objectLabel}`;
        }
        return `Reducir ${action.objectLabel} hasta el ${formatPercent(action.evidence.thresholdPercent)} del ingreso`;
      },
      explanation: ({ action, formattedAmount, formatAmount, formatPercent }) => {
        if (action.evidence.type !== "restaurant_delivery_ratio") {
          return `La reducción estimada para volver al umbral es ${formattedAmount}/mes.`;
        }
        return `El gasto combinado fue ${formatAmount(action.evidence.combinedTotal)} frente a ingresos de ${formatAmount(action.evidence.income)} en ${action.evidence.lookbackMonths} ${monthCountText(action.evidence.lookbackMonths)} (${formatPercent(action.evidence.ratioPercent)}). Para volver al umbral, la reducción estimada es ${formattedAmount}/mes.`;
      },
      actionLabel: () => "Revisar gastos",
    },
  },
};

function mergeCopy(input: ActionPlanCopyInput | undefined): ActionPlanCopy {
  return {
    ...defaultActionPlanCopy,
    ...input,
    horizonLabels: {
      ...defaultActionPlanCopy.horizonLabels,
      ...input?.horizonLabels,
    },
    cadenceLabels: {
      ...defaultActionPlanCopy.cadenceLabels,
      ...input?.cadenceLabels,
    },
    steps: {
      debt_interest: {
        ...defaultActionPlanCopy.steps.debt_interest,
        ...input?.steps?.debt_interest,
      },
      avoidable_expense: {
        ...defaultActionPlanCopy.steps.avoidable_expense,
        ...input?.steps?.avoidable_expense,
      },
      recurring_fixed_charge: {
        ...defaultActionPlanCopy.steps.recurring_fixed_charge,
        ...input?.steps?.recurring_fixed_charge,
      },
      restaurant_delivery_ratio: {
        ...defaultActionPlanCopy.steps.restaurant_delivery_ratio,
        ...input?.steps?.restaurant_delivery_ratio,
      },
    },
  };
}

export interface ActionPlanSectionProps {
  /**
   * Exact actions derived by the diagnosis view model, already capped and
   * sorted by monthly savings. `null` represents unavailable input and
   * renders the same honest empty state as `[]`.
   */
  readonly actions: readonly ActionPlanAction[] | null;
  /** Currency scope used only to format model decimal-string amounts. */
  readonly currency: string;
  readonly locale: string;
  /** Integration-owned behavior for action controls. */
  readonly onAction?: (action: ActionPlanAction) => void;
  readonly copy?: ActionPlanCopyInput;
}

function StepCard({
  action,
  index,
  copy,
  currency,
  locale,
  onAction,
}: {
  readonly action: ActionPlanAction;
  readonly index: number;
  readonly copy: ActionPlanCopy;
  readonly currency: string;
  readonly locale: string;
  readonly onAction: ActionPlanSectionProps["onAction"];
}) {
  const theme = useTheme();
  const titleId = useId();
  const formatAmount = (amount: string) =>
    formatReportAmount(amount, currency, locale);
  const formatPercent = (percent: string) =>
    formatReportPercent(percent, locale);
  const formattedAmount = formatAmount(action.monthlySavings);
  const horizonLabel = copy.horizonLabels[action.horizon];
  const textArgs: ActionPlanTextArgs = {
    action,
    formattedAmount,
    horizonLabel,
    formatAmount,
    formatPercent,
    cadenceLabel: (cadence) => copy.cadenceLabels[cadence],
  };
  const stepCopy = copy.steps[action.kind];

  return (
    <Box
      component="li"
      data-part="action-plan-step"
      data-action-id={action.id}
      data-action-kind={action.kind}
      aria-labelledby={titleId}
      sx={{
        display: "grid",
        gridTemplateColumns: {
          xs: "32px minmax(0, 1fr)",
          md: "38px minmax(0, 1fr) auto",
        },
        columnGap: { xs: 1.125, md: 1.5 },
        rowGap: 0.875,
        alignItems: "start",
        border: "1px solid",
        borderColor: "divider",
        borderRadius: { xs: "12px", md: "14px" },
        backgroundColor: alpha(
          theme.palette.primary.main,
          theme.palette.mode === "light" ? 0.025 : 0.08,
        ),
        px: { xs: 1.25, md: 1.5 },
        py: { xs: 1.25, md: 1.5 },
      }}
    >
      <Box
        component="span"
        data-part="step-number"
        aria-hidden="true"
        sx={{
          width: { xs: 28, md: 32 },
          height: { xs: 28, md: 32 },
          borderRadius: "50%",
          display: "grid",
          placeItems: "center",
          backgroundColor: alpha(theme.palette.primary.main, 0.12),
          color: "primary.dark",
          fontWeight: 900,
          lineHeight: 1,
        }}
      >
        {index + 1}
      </Box>

      <Box sx={{ minWidth: 0 }}>
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 1,
            mb: 0.375,
          }}
        >
          <Typography
            component="h3"
            id={titleId}
            sx={{ m: 0, fontSize: { xs: 12, md: 13 }, fontWeight: 800 }}
          >
            {stepCopy.title(textArgs)}
          </Typography>
          <Chip
            size="small"
            data-part="impact-chip"
            data-action-kind={action.kind}
            color="primary"
            variant="outlined"
            label={copy.impactText(textArgs)}
            sx={{ fontWeight: 800 }}
          />
        </Box>
        <Typography
          variant="body2"
          color="text.secondary"
          sx={{
            m: 0,
            maxWidth: 610,
            fontSize: { xs: 11, md: 12 },
            lineHeight: 1.4,
          }}
        >
          {stepCopy.explanation(textArgs)}
        </Typography>
        <Button
          size="small"
          variant="outlined"
          color="primary"
          href={action.href}
          type={action.href === undefined ? "button" : undefined}
          onClick={
            onAction === undefined ? undefined : () => onAction(action)
          }
          sx={{ mt: 1, alignSelf: "flex-start", fontWeight: 800 }}
        >
          {stepCopy.actionLabel(textArgs)}
        </Button>
      </Box>

      <Box
        component="span"
        data-part="step-horizon"
        data-horizon={action.horizon}
        sx={{
          gridColumn: { xs: 2, md: "auto" },
          justifySelf: "start",
          borderRadius: "999px",
          backgroundColor: "action.hover",
          color: "text.secondary",
          px: 1,
          py: 0.625,
          fontSize: { xs: 10, md: 11 },
          fontWeight: 800,
          lineHeight: 1,
          whiteSpace: "nowrap",
        }}
      >
        {horizonLabel}
      </Box>
    </Box>
  );
}

/**
 * Full-width presentational panel. Width is owned locally (`100%`) while
 * placement in the page grid remains integration-owned; internally the
 * cards use two columns on wide viewports and one column at the artboard's
 * ≤620px mobile breakpoint.
 */
export function ActionPlanSection({
  actions,
  currency,
  locale,
  onAction,
  copy: copyInput,
}: ActionPlanSectionProps) {
  const copy = mergeCopy(copyInput);
  const titleId = useId();
  const compact = useMediaQuery("(max-width:620px)");
  const steps = actions ?? [];

  return (
    <Paper
      component="section"
      variant="outlined"
      aria-labelledby={titleId}
      sx={{
        width: "100%",
        minWidth: 0,
        borderRadius: { xs: "16px", md: "20px" },
        px: { xs: 1.625, md: 2.375 },
        py: { xs: 1.625, md: 2.375 },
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
          label={copy.stepCountLabel(steps.length)}
          sx={{ flex: "0 0 auto", fontWeight: 800 }}
        />
      </Box>

      {steps.length === 0 ? (
        <Box data-part="action-plan-empty">
          <Typography variant="body2" sx={{ fontWeight: 700 }}>
            {copy.emptyTitle}
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            {copy.emptyBody}
          </Typography>
        </Box>
      ) : (
        <Box
          component="ol"
          data-part="action-plan-list"
          data-layout={compact ? "single-column" : "multi-column"}
          aria-label={copy.listAriaLabel}
          sx={{
            display: "grid",
            gridTemplateColumns: compact
              ? "1fr"
              : "repeat(2, minmax(0, 1fr))",
            gap: { xs: 1.125, md: 1.5 },
            m: 0,
            p: 0,
            listStyle: "none",
          }}
        >
          {steps.map((action, index) => (
            <StepCard
              key={action.id}
              action={action}
              index={index}
              copy={copy}
              currency={currency}
              locale={locale}
              onAction={onAction}
            />
          ))}
        </Box>
      )}
    </Paper>
  );
}
