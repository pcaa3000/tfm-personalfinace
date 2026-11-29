import {
  Alert,
  Box,
  Button,
  ButtonBase,
  Chip,
  Collapse,
  Skeleton,
  Typography,
} from "@mui/material";
import { useTranslation } from "react-i18next";

import { formatBusinessDate } from "../ledger/format";
import { ChevronDownIcon } from "../ledger/icons";
import type { ReportPeriod, ReportPeriodStatus } from "./api";

/**
 * Shared report-section chrome extracted from ReportsPage
 * (analytics-insights T3): the collapsible heading + skeleton /
 * error+retry / content states every report-style section reuses, plus
 * the responsive table helpers (wide table on desktop, stacked labeled
 * cards on mobile — reports-monthly S12). Lives in its own module so
 * sections outside ReportsPage (e.g. the forecast timeline) can reuse
 * it without an import cycle.
 */

/** S7/CA-013: the resolved window status, "Provisional" or "Cerrado". */
function PeriodBadge({ status }: { status: ReportPeriodStatus }) {
  const { t } = useTranslation();
  return (
    <Chip
      size="small"
      color={status === "closed" ? "success" : "warning"}
      label={t(status === "closed" ? "reports.closed" : "reports.provisional")}
    />
  );
}

export interface SectionFrameProps {
  title: string;
  period: ReportPeriod | undefined;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  /** S13/T14 — whether the section content is expanded. */
  expanded: boolean;
  onToggle: () => void;
  /** S13/T14 — one-line headline figures kept in the always-visible header. */
  summary: string | null;
  children: React.ReactNode;
}

/**
 * Shared chrome of every report section: a heading button (title +
 * period badge + resolved window + headline `summary` + chevron) that
 * expands/collapses the content (S13), then skeleton / error+retry /
 * content — the same states the ledger list uses (S2, S3).
 */
export function ReportSection({
  title,
  period,
  loading,
  error,
  onRetry,
  expanded,
  onToggle,
  summary,
  children,
}: SectionFrameProps) {
  const { t, i18n } = useTranslation();
  return (
    <Box component="section" aria-label={title} sx={{ mb: { xs: 3, md: 4 } }}>
      <Typography
        component="h3"
        sx={{ m: 0, mb: 1, fontSize: { xs: 13, md: 14 }, fontWeight: 750 }}
      >
        <ButtonBase
          onClick={onToggle}
          aria-expanded={expanded}
          sx={{
            width: "100%",
            display: "flex",
            alignItems: "baseline",
            gap: 1.25,
            flexWrap: "wrap",
            justifyContent: "flex-start",
            textAlign: "left",
            py: 0.5,
            font: "inherit",
            color: "inherit",
          }}
        >
          <Box component="span">{title}</Box>
          {period ? <PeriodBadge status={period.periodStatus} /> : null}
          {period ? (
            <Typography variant="caption" color="text.secondary">
              {`${formatBusinessDate(period.from, i18n.language)} – ${formatBusinessDate(period.to, i18n.language)}`}
            </Typography>
          ) : null}
          {summary ? (
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{ fontVariantNumeric: "tabular-nums" }}
            >
              {summary}
            </Typography>
          ) : null}
          <ChevronDownIcon
            sx={{
              ml: "auto",
              fontSize: 18,
              flexShrink: 0,
              alignSelf: "center",
              transform: expanded ? "rotate(180deg)" : "none",
              transition: "transform 200ms",
            }}
          />
        </ButtonBase>
      </Typography>
      <Collapse in={expanded}>
        <Box>
          {loading ? (
            <Box
              data-part="report-skeleton"
              aria-label={t("reports.loading")}
              sx={{ display: "grid", gap: 1 }}
            >
              <Skeleton variant="rounded" height={36} />
              <Skeleton variant="rounded" height={52} />
              <Skeleton variant="rounded" height={52} />
            </Box>
          ) : error ? null : (
            children
          )}
        </Box>
      </Collapse>
      {/* A load error is a signal — it stays visible even collapsed (S13). */}
      {error ? (
        <Alert
          severity="error"
          action={
            <Button color="inherit" size="small" onClick={onRetry}>
              {t("reports.retry")}
            </Button>
          }
        >
          {t("reports.loadError")} {error}
        </Alert>
      ) : null}
    </Box>
  );
}

export function EmptyState({ text }: { text: string }) {
  return (
    <Typography variant="body2" color="text.secondary">
      {text}
    </Typography>
  );
}

export const tablePaperSx = {
  borderRadius: "12px",
  overflow: "hidden",
} as const;
export const amountCellSx = {
  textAlign: "right",
  fontVariantNumeric: "tabular-nums",
} as const;
export const stackedCardSx = {
  borderRadius: "12px",
  px: 1.5,
  py: 1.25,
  display: "grid",
  gap: 0.5,
} as const;

/**
 * S12 (T13) — mobile variant of a wide report table: one Paper card
 * per record, identifying field + headline figure prominent, every
 * remaining column as a labeled caption line. Nothing is dropped.
 */
export function StackedRows({ children }: { children: React.ReactNode }) {
  return (
    <Box
      data-part="report-stacked-rows"
      sx={{ display: "grid", gap: 1 }}
    >
      {children}
    </Box>
  );
}

/** S12 — labeled secondary figure inside a stacked row. */
export function RowStat({
  label,
  value,
  strong = false,
}: {
  label: string;
  value: React.ReactNode;
  strong?: boolean;
}) {
  return (
    <Box sx={{ display: "flex", justifyContent: "space-between", gap: 1 }}>
      <Typography variant="caption" color="text.secondary">
        {label}
      </Typography>
      <Typography
        variant="caption"
        sx={{
          fontVariantNumeric: "tabular-nums",
          fontWeight: strong ? 700 : 400,
          textAlign: "right",
        }}
      >
        {value}
      </Typography>
    </Box>
  );
}

/** S12 — the prominent figure + its label at the top of a stacked row. */
export function CardHeadline({
  label,
  value,
}: {
  label: string;
  value: React.ReactNode;
}) {
  return (
    <Box sx={{ textAlign: "right", flexShrink: 0 }}>
      <Typography
        variant="caption"
        color="text.secondary"
        sx={{ display: "block" }}
      >
        {label}
      </Typography>
      <Typography sx={{ fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
        {value}
      </Typography>
    </Box>
  );
}
