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

import { formatReportAmount } from "../reports/format";
import type { DiagnosisAction } from "./model";

/**
 * financial-diagnosis T7 (S10, S14) — presentational full-width panel
 * for the model-derived sequenced action plan. The component renders only
 * the actions it receives: liquidity protection is sequenced before debt,
 * savings and expense optimization, while empty/unavailable input produces
 * an honest empty state instead of fabricated recommendations. Monetary
 * amounts are decimal strings at the model boundary and are formatted only
 * for display through the shared Intl-based report formatter. Copy is a
 * typed prop so integration can localize centrally; action behavior is also
 * integration-owned through a typed callback and/or an optional href, never
 * through hardcoded navigation in this presentational component.
 */

/** Model action plus the optional integration-supplied link target. */
export interface ActionPlanAction extends DiagnosisAction {
  readonly href?: string;
}

export type DiagnosisActionId = DiagnosisAction["id"];
export type DiagnosisActionImpact = DiagnosisAction["impact"];
export type DiagnosisActionHorizon = DiagnosisAction["horizon"];

export interface ActionPlanTextArgs {
  /** Exact model action being rendered. */
  readonly action: ActionPlanAction;
  /** Intl-formatted amount, or null when the model action has none. */
  readonly formattedAmount: string | null;
  /** Localized label for the action impact. */
  readonly impactLabel: string;
  /** Localized label for the action horizon. */
  readonly horizonLabel: string;
}

export interface ActionPlanImpactTextArgs {
  readonly action: ActionPlanAction;
  readonly impact: DiagnosisActionImpact;
  readonly impactLabel: string;
  readonly formattedAmount: string | null;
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
  readonly impactLabels: Readonly<Record<DiagnosisActionImpact, string>>;
  readonly horizonLabels: Readonly<Record<DiagnosisActionHorizon, string>>;
  readonly impactText: (args: ActionPlanImpactTextArgs) => string;
  readonly steps: Readonly<Record<DiagnosisActionId, ActionPlanStepCopy>>;
}

/** Copy input accepted by the component: every field is overridable. */
export type ActionPlanCopyInput = Partial<
  Omit<ActionPlanCopy, "impactLabels" | "horizonLabels" | "steps">
> & {
  readonly impactLabels?: Partial<Readonly<Record<DiagnosisActionImpact, string>>>;
  readonly horizonLabels?: Partial<
    Readonly<Record<DiagnosisActionHorizon, string>>
  >;
  readonly steps?: {
    readonly [K in DiagnosisActionId]?: Partial<ActionPlanStepCopy>;
  };
};

function defaultImpactText({
  impactLabel,
  formattedAmount,
}: ActionPlanImpactTextArgs): string {
  return formattedAmount === null
    ? impactLabel
    : `${impactLabel} · ${formattedAmount}`;
}

/** Spanish defaults aligned with the artboard voice (S10 exact phrases). */
export const defaultActionPlanCopy: ActionPlanCopy = {
  title: "Plan de acción secuenciado",
  hint: "Ordenado para proteger liquidez antes de optimizar",
  emptyTitle: "Sin plan de acción disponible.",
  emptyBody:
    "Los indicadores aún no producen pasos accionables con datos reales; este panel se muestra vacío sin inventar recomendaciones.",
  listAriaLabel: "Pasos del plan de acción",
  stepCountLabel: (count) => (count === 1 ? "1 paso" : `${count} pasos`),
  impactLabels: {
    high: "Impacto alto",
    medium: "Impacto medio",
    low: "Impacto bajo",
  },
  horizonLabels: {
    today: "Hoy",
    this_week: "Esta semana",
    this_month: "Este mes",
  },
  impactText: defaultImpactText,
  steps: {
    "protect-liquidity": {
      title: ({ formattedAmount }) =>
        formattedAmount === null
          ? "Proteger el fondo de emergencia"
          : `Automatizar ${formattedAmount} al fondo de emergencia`,
      explanation: () =>
        "La liquidez es la primera defensa del presupuesto; completa esta brecha antes de optimizar otros objetivos.",
      actionLabel: () => "Proteger liquidez",
    },
    "reduce-debt": {
      title: ({ formattedAmount }) =>
        formattedAmount === null
          ? "Reducir la deuda priorizada"
          : `Destinar ${formattedAmount} a la deuda priorizada`,
      explanation: () =>
        "Reducir las cuotas comprometidas libera flujo mensual y disminuye la presión sobre la liquidez.",
      actionLabel: () => "Revisar deuda",
    },
    "increase-savings": {
      title: () => "Aumentar la tasa de ahorro",
      explanation: () =>
        "El ahorro observado está por debajo del objetivo; aumentar aportaciones mejora la resiliencia financiera.",
      actionLabel: () => "Ajustar ahorro",
    },
    "review-avoidable-expenses": {
      title: ({ formattedAmount }) =>
        formattedAmount === null
          ? "Revisar gastos evitables"
          : `Revisar gastos evitables por ${formattedAmount}`,
      explanation: () =>
        "Los cargos evitables detectados pueden convertirse en ahorro sin afectar necesidades esenciales.",
      actionLabel: () => "Revisar gastos",
    },
  },
};

function mergeCopy(input: ActionPlanCopyInput | undefined): ActionPlanCopy {
  return {
    ...defaultActionPlanCopy,
    ...input,
    impactLabels: {
      ...defaultActionPlanCopy.impactLabels,
      ...input?.impactLabels,
    },
    horizonLabels: {
      ...defaultActionPlanCopy.horizonLabels,
      ...input?.horizonLabels,
    },
    steps: {
      "protect-liquidity": {
        ...defaultActionPlanCopy.steps["protect-liquidity"],
        ...input?.steps?.["protect-liquidity"],
      },
      "reduce-debt": {
        ...defaultActionPlanCopy.steps["reduce-debt"],
        ...input?.steps?.["reduce-debt"],
      },
      "increase-savings": {
        ...defaultActionPlanCopy.steps["increase-savings"],
        ...input?.steps?.["increase-savings"],
      },
      "review-avoidable-expenses": {
        ...defaultActionPlanCopy.steps["review-avoidable-expenses"],
        ...input?.steps?.["review-avoidable-expenses"],
      },
    },
  };
}

export interface ActionPlanSectionProps {
  /**
   * Exact actions derived by the diagnosis view model. `null` represents
   * unavailable input and renders the same honest empty state as `[]`.
   */
  readonly actions: readonly ActionPlanAction[] | null;
  /** Currency scope used only to format model decimal-string amounts. */
  readonly currency: string;
  readonly locale: string;
  /** Integration-owned behavior for action controls. */
  readonly onAction?: (action: ActionPlanAction) => void;
  readonly copy?: ActionPlanCopyInput;
}

const ACTION_SEQUENCE_ORDER: Record<DiagnosisActionId, number> = {
  "protect-liquidity": 0,
  "reduce-debt": 1,
  "increase-savings": 2,
  "review-avoidable-expenses": 3,
};

function sequencedActions(
  actions: readonly ActionPlanAction[] | null,
): readonly ActionPlanAction[] {
  if (actions === null) return [];
  return [...actions].sort(
    (left, right) =>
      ACTION_SEQUENCE_ORDER[left.id] - ACTION_SEQUENCE_ORDER[right.id],
  );
}

const IMPACT_CHIP_COLOR: Record<
  DiagnosisActionImpact,
  "success" | "info" | "default"
> = {
  high: "success",
  medium: "info",
  low: "default",
};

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
  const formattedAmount =
    action.amount === null
      ? null
      : formatReportAmount(action.amount, currency, locale);
  const impactLabel = copy.impactLabels[action.impact];
  const horizonLabel = copy.horizonLabels[action.horizon];
  const textArgs: ActionPlanTextArgs = {
    action,
    formattedAmount,
    impactLabel,
    horizonLabel,
  };
  const stepCopy = copy.steps[action.id];

  return (
    <Box
      component="li"
      data-part="action-plan-step"
      data-action-id={action.id}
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
            data-impact={action.impact}
            color={IMPACT_CHIP_COLOR[action.impact]}
            variant="outlined"
            label={copy.impactText({
              action,
              impact: action.impact,
              impactLabel,
              formattedAmount,
            })}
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
  const steps = sequencedActions(actions);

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
