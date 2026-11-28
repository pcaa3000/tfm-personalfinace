import { Box, Button, Typography, useTheme } from "@mui/material";
import { alpha } from "@mui/material/styles";

import { formatReportAmount } from "../reports/format";
import {
  defaultDiagnosisAlertDetailText,
  resolveDiagnosisAlertLabel,
  type DiagnosisAlertDetailArgs,
} from "./DistributionAlertsSection";
import { formatBusinessDate } from "../ledger/format";
import type { DiagnosisAlert } from "./model";

/**
 * financial-diagnosis T14 (S9/S20) — compact critical-alert escalation
 * summary rendered near the top of the dashboard when at least one
 * critical alert exists. It is a summary/escalation, never a
 * replacement: the complete alerts stay in the detailed panel, and the
 * review action delegates the scroll/focus escalation to the
 * integration through `onReview` (no fragment hash navigation — the
 * app already uses hash routing). The severity is always textual and
 * colored, never color alone; the action is a native button, keyboard
 * operable. The principal alert is the first critical one in priority
 * order — the model already sorted severity/impact/recency. When the
 * list carries no critical alert the component renders nothing at all,
 * never an empty banner. Every user-facing string arrives through the
 * typed `copy` contract so the integration localizes centrally; the
 * exported Spanish defaults follow the artboard voice and are
 * overridable field by field. The compact layout wraps and shrinks
 * inside narrow viewports — no fixed widths, no horizontal overflow.
 */

export interface CriticalAlertHighlightCopy {
  /** Accessible name of the alert landmark. */
  readonly ariaLabel: string;
  /** Visible severity text for the critical level. */
  readonly severityLabel: string;
  /** Visible critical-count text, only rendered when count > 1. */
  readonly multipleCountText: (count: number) => string;
  /** Label of the review action button. */
  readonly ctaLabel: string;
  /** Detail sentence for the principal alert; receives formatted values. */
  readonly detailText: (args: DiagnosisAlertDetailArgs) => string;
  /**
   * Localized visible labels for indicator-sourced alerts, keyed by the
   * stable alert `type` — the same resolution rule as the detailed
   * alerts panel; backend anomaly labels are user data, never translated.
   */
  readonly indicatorLabels: Readonly<Record<string, string>>;
}

/** Copy input accepted by the component: every field is overridable. */
export type CriticalAlertHighlightCopyInput = Partial<
  Omit<CriticalAlertHighlightCopy, "indicatorLabels">
> & {
  readonly indicatorLabels?: Readonly<Record<string, string>>;
};

/** Spanish defaults aligned with the artboard voice. */
export const defaultCriticalAlertHighlightCopy: CriticalAlertHighlightCopy = {
  ariaLabel: "Alerta crítica prioritaria",
  severityLabel: "Crítica",
  multipleCountText: (count) => `${count} alertas críticas`,
  ctaLabel: "Revisar alertas",
  detailText: defaultDiagnosisAlertDetailText,
  indicatorLabels: {
    net_flow_deficit: "Flujo neto",
    liquidity_below_safe_floor: "Liquidez",
  },
};

function mergeCopy(
  input: CriticalAlertHighlightCopyInput | undefined,
): CriticalAlertHighlightCopy {
  return {
    ...defaultCriticalAlertHighlightCopy,
    ...input,
    indicatorLabels: {
      ...defaultCriticalAlertHighlightCopy.indicatorLabels,
      ...input?.indicatorLabels,
    },
  };
}

export interface CriticalAlertHighlightProps {
  /** Alerts exactly as derived — and priority-sorted — by the view model. */
  readonly alerts: readonly DiagnosisAlert[];
  readonly currency: string;
  readonly locale: string;
  /** Escalation callback: the integration scrolls/focuses the full panel. */
  readonly onReview: () => void;
  readonly copy?: CriticalAlertHighlightCopyInput;
}

export function CriticalAlertHighlight({
  alerts,
  currency,
  locale,
  onReview,
  copy: copyInput,
}: CriticalAlertHighlightProps) {
  const copy = mergeCopy(copyInput);
  const theme = useTheme();
  const critical = alerts.filter((alert) => alert.severity === "critical");
  const principal = critical[0];

  if (!principal) return null;

  const amount =
    principal.amount !== null
      ? formatReportAmount(principal.amount, currency, locale)
      : null;
  const date =
    principal.date !== null
      ? formatBusinessDate(principal.date, locale)
      : null;
  const detail = copy.detailText({ alert: principal, amount, date });
  const label = resolveDiagnosisAlertLabel(principal, copy.indicatorLabels);

  return (
    <Box
      role="alert"
      aria-label={copy.ariaLabel}
      data-part="critical-alert-highlight"
      sx={{
        minWidth: 0,
        maxWidth: "100%",
        border: "1px solid",
        borderColor: alpha(theme.palette.error.main, 0.4),
        backgroundColor: alpha(theme.palette.error.main, 0.08),
        borderRadius: { xs: "14px", md: "18px" },
        px: { xs: 1.5, md: 2 },
        py: { xs: 1.25, md: 1.5 },
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        columnGap: { xs: 1.25, md: 1.75 },
        rowGap: 1,
      }}
    >
      <Box
        aria-hidden="true"
        sx={{
          width: { xs: 28, md: 32 },
          height: { xs: 28, md: 32 },
          borderRadius: { xs: "9px", md: "11px" },
          display: "grid",
          placeItems: "center",
          flex: "0 0 auto",
          fontWeight: 950,
          color: theme.palette.error.main,
          backgroundColor: alpha(theme.palette.error.main, 0.18),
        }}
      >
        !
      </Box>
      <Box sx={{ flex: "1 1 220px", minWidth: 0 }}>
        <Typography
          component="strong"
          variant="body2"
          sx={{ display: "block", fontSize: { xs: 12, md: 13 } }}
        >
          <Typography
            component="span"
            sx={{
              display: "inline-block",
              mr: 0.75,
              fontSize: 10,
              textTransform: "uppercase",
              letterSpacing: "0.06em",
              fontWeight: 900,
              color: theme.palette.error.main,
            }}
          >
            {copy.severityLabel}
          </Typography>
          {label}
          {critical.length > 1 ? (
            <Typography
              component="span"
              sx={{
                ml: 0.75,
                fontSize: { xs: 10, md: 11 },
                fontWeight: 800,
                color: theme.palette.error.dark,
              }}
            >
              {copy.multipleCountText(critical.length)}
            </Typography>
          ) : null}
        </Typography>
        <Typography
          variant="body2"
          color="text.secondary"
          data-part="critical-alert-detail"
          sx={{
            mt: 0.25,
            fontSize: { xs: 11, md: 12 },
            overflowWrap: "anywhere",
          }}
        >
          {detail}
        </Typography>
      </Box>
      <Button
        variant="contained"
        color="error"
        size="small"
        onClick={onReview}
        sx={{
          flex: "0 0 auto",
          textTransform: "none",
          fontWeight: 800,
          borderRadius: "999px",
        }}
      >
        {copy.ctaLabel}
      </Button>
    </Box>
  );
}
