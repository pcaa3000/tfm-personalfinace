import {
  Box,
  MenuItem,
  Paper,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
  useMediaQuery,
  useTheme,
} from "@mui/material";
import { useId } from "react";

import { formatReportAmount } from "../reports/format";
import {
  DIAGNOSIS_SCORE_BANDS,
  type DiagnosisScore,
  type DiagnosisScoreBandKey,
} from "./model";

/**
 * financial-diagnosis T3 (S1, S2) — presentational editorial hero of
 * the financial-health dashboard: circular SVG score with accessible
 * text, the qualitative scale with only the active band marked, the
 * editorial headline/lede, monthly income/essential/variable facts
 * when the view model provides them, honest insufficient/partial
 * states (never a fabricated number) and the currency control that
 * never consolidates — segmented semantics for 1–2 currencies, a
 * combobox when 3 or more exist (artboard UX rule). Every user-facing
 * string arrives through `copy` so the integration localizes the
 * component centrally; the exported Spanish defaults are convenient
 * placeholders, overridable field by field.
 */

/** Editorial narrative of one diagnosis state (band or insufficient). */
export interface HeroNarrativeCopy {
  readonly headline: string;
  readonly lede: string;
}

/**
 * Narrative keys: the four qualitative bands plus the honest
 * data-insufficient state. The hero never renders a static positive
 * editorial example (remediation of the post-verification defect):
 * the headline/lede narrate the actual diagnosis state (S1/S15).
 */
export type HeroNarrativeKey = DiagnosisScoreBandKey | "insufficient";

export interface HeroSectionCopy {
  readonly eyebrow: string;
  readonly narrative: Readonly<Record<HeroNarrativeKey, HeroNarrativeCopy>>;
  readonly scoreCaption: string;
  readonly scoreNote: string;
  readonly scoreTotal: string;
  readonly scaleAriaLabel: string;
  readonly bands: Readonly<Record<DiagnosisScoreBandKey, string>>;
  readonly insufficientScore: string;
  readonly partialScoreNote: string;
  readonly currencyNoteLead: string;
  readonly currencyNoteBody: string;
  readonly currencyControlAriaLabel: string;
  readonly factsAriaLabel: string;
  readonly factLabels: {
    readonly income: string;
    readonly essential: string;
    readonly variable: string;
  };
}

/** Copy input accepted by the component: every field is overridable. */
export type HeroSectionCopyInput = Partial<
  Omit<HeroSectionCopy, "bands" | "factLabels" | "narrative">
> & {
  readonly bands?: Partial<Readonly<Record<DiagnosisScoreBandKey, string>>>;
  readonly factLabels?: Partial<HeroSectionCopy["factLabels"]>;
  readonly narrative?: Partial<
    Readonly<Record<HeroNarrativeKey, Partial<HeroNarrativeCopy>>>
  >;
};

/**
 * Spanish defaults aligned with the artboard voice (S1/S2 exact
 * sentences). They are module-local convenience copy: the integration
 * passes its localized copy object and these never hardcode app copy.
 */
export const defaultHeroSectionCopy: HeroSectionCopy = {
  eyebrow: "Diagnóstico financiero",
  narrative: {
    insufficient: {
      headline:
        "Todavía no hay datos suficientes para diagnosticar tu salud financiera",
      lede:
        "Registra y confirma movimientos en esta moneda para que el índice pueda calcularse; " +
        "mientras tanto, esta vista muestra solo lo disponible, sin inventar cifras.",
    },
    risk: {
      headline: "Tu salud financiera está en riesgo y pide acción inmediata",
      lede:
        "El índice general se ubica en la banda de riesgo. " +
        "Los indicadores y el plan de acción muestran dónde actuar primero para proteger tu liquidez.",
    },
    fragile: {
      headline:
        "Tu salud financiera es frágil: hay una base, pero también brechas",
      lede:
        "El índice general se ubica en la banda frágil. " +
        "Atiende los indicadores en vigilancia y sigue el plan de acción para consolidar lo que ya funciona.",
    },
    good: {
      headline:
        "Tu salud financiera es buena, con margen para seguir mejorando",
      lede:
        "El índice general se ubica en la banda buena. " +
        "Los indicadores muestran qué está sano y qué cerraría la brecha hacia un índice sólido.",
    },
    solid: {
      headline: "Tu salud financiera es sólida",
      lede:
        "El índice general se ubica en la banda sólida. " +
        "Mantén la disciplina que te trajo hasta aquí y revisa las oportunidades del plan de acción.",
    },
  },
  scoreCaption: "Índice de salud financiera",
  scoreNote:
    "Evaluación ponderada de liquidez, deuda, ahorro y disciplina presupuestal.",
  scoreTotal: "de 100",
  scaleAriaLabel: "Escala cualitativa",
  bands: { risk: "riesgo", fragile: "frágil", good: "bueno", solid: "sólido" },
  insufficientScore: "Datos insuficientes para calcular el índice.",
  partialScoreNote:
    "Evaluación parcial: faltan datos de algunos indicadores.",
  currencyNoteLead: "Diagnóstico por moneda:",
  currencyNoteBody:
    "esta vista no consolida soles ni dólares; cada moneda se evalúa por separado para evitar mezclar riesgo cambiario.",
  currencyControlAriaLabel: "Seleccionar moneda del diagnóstico",
  factsAriaLabel: "Contexto monetario del mes",
  factLabels: {
    income: "Ingresos",
    essential: "Gasto esencial",
    variable: "Gasto variable",
  },
};

function mergeCopy(input: HeroSectionCopyInput | undefined): HeroSectionCopy {
  const narrative = { ...defaultHeroSectionCopy.narrative } as {
    -readonly [K in HeroNarrativeKey]: HeroNarrativeCopy;
  };
  for (const key of Object.keys(narrative) as HeroNarrativeKey[]) {
    narrative[key] = {
      ...defaultHeroSectionCopy.narrative[key],
      ...input?.narrative?.[key],
    };
  }
  return {
    ...defaultHeroSectionCopy,
    ...input,
    narrative,
    bands: { ...defaultHeroSectionCopy.bands, ...input?.bands },
    factLabels: { ...defaultHeroSectionCopy.factLabels, ...input?.factLabels },
  };
}

export interface HeroFacts {
  /** Decimal strings (model convention); null means unavailable. */
  readonly income: string | null;
  readonly essential: string | null;
  readonly variable: string | null;
}

export interface HeroSectionProps {
  /** Currency-scoped score from the diagnosis view model. */
  readonly score: DiagnosisScore;
  /** Currency the diagnosis is evaluated in. */
  readonly currency: string;
  /**
   * Workspace currencies. 1–2 render as a segmented control; 3 or
   * more render as a combobox (artboard UX rule, S2).
   */
  readonly currencies: readonly string[];
  /** Single-currency switch — the view never consolidates (INV-DIN-06). */
  readonly onCurrencyChange: (currency: string) => void;
  readonly facts: HeroFacts;
  readonly locale: string;
  readonly copy?: HeroSectionCopyInput;
}

const SCORE_RADIUS = 100;
const SCORE_CIRCUMFERENCE = 2 * Math.PI * SCORE_RADIUS;

function bandRangeLabel(min: number, max: number): string {
  return max >= 100 ? `${min}+` : `${min}–${max}`;
}

function CurrencyControl({
  copy,
  currency,
  currencies,
  onCurrencyChange,
}: {
  readonly copy: HeroSectionCopy;
  readonly currency: string;
  readonly currencies: readonly string[];
  readonly onCurrencyChange: (currency: string) => void;
}) {
  if (currencies.length >= 3) {
    return (
      <TextField
        select
        size="small"
        label={copy.currencyControlAriaLabel}
        value={currency}
        onChange={(event) => onCurrencyChange(event.target.value)}
        sx={{ minWidth: 120 }}
      >
        {currencies.map((code) => (
          <MenuItem key={code} value={code}>
            {code}
          </MenuItem>
        ))}
      </TextField>
    );
  }
  return (
    <ToggleButtonGroup
      exclusive
      size="small"
      value={currency}
      aria-label={copy.currencyControlAriaLabel}
      onChange={(_event, next: string | null) => {
        if (next !== null) onCurrencyChange(next);
      }}
    >
      {currencies.map((code) => (
        <ToggleButton key={code} value={code} sx={{ px: 1.5, fontWeight: 800 }}>
          {code}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}

/**
 * Presentational hero. It derives nothing: the score, the facts and
 * the currency scope come fully formed from the view model, and copy
 * arrives through props.
 */
export function HeroSection({
  score,
  currency,
  currencies,
  onCurrencyChange,
  facts,
  locale,
  copy: copyInput,
}: HeroSectionProps) {
  const copy = mergeCopy(copyInput);
  const theme = useTheme();
  const titleId = useId();
  const descId = useId();

  // S11 exact artboard breakpoints: mobile <=620px (single column,
  // horizontal 126px score beside its caption), tablet 621-980px
  // (compact two-column hero with the lateral 190px score) and desktop
  // >=981px (full two-column hero, 250px score). The generic MUI
  // sm/md breakpoints (600/900) do not match the artboard, so the
  // arrangement derives from these exact media queries instead.
  const mobile = useMediaQuery("(max-width:620px)");
  const desktop = useMediaQuery("(min-width:981px)");
  const layout = mobile ? "mobile" : desktop ? "desktop" : "tablet";
  const scoreSize = layout === "mobile" ? 126 : layout === "tablet" ? 190 : 250;

  const hasScore = score.value !== null && score.band !== null;
  const arc = hasScore
    ? (score.value / 100) * SCORE_CIRCUMFERENCE
    : 0;
  const activeBand = hasScore ? score.band : null;
  // S1/S15 honest narrative: the headline and lede follow the actual
  // diagnosis state — the band when the score is available (complete
  // or partial), the neutral data-insufficient copy when it is not.
  // A static positive editorial example never renders.
  const narrative =
    copy.narrative[hasScore ? activeBand! : "insufficient"];

  const money = (decimal: string) =>
    formatReportAmount(decimal, currency, locale);
  const factItems: ReadonlyArray<{
    readonly key: keyof HeroFacts;
    readonly value: string;
  }> = (
    [
      { key: "income", value: facts.income },
      { key: "essential", value: facts.essential },
      { key: "variable", value: facts.variable },
    ] as const
  ).filter((fact): fact is { key: keyof HeroFacts; value: string } =>
    fact.value !== null,
  );

  return (
    <Paper
      component="section"
      variant="outlined"
      aria-label={narrative.headline}
      data-part="diagnosis-hero"
      data-layout={layout}
      sx={{
        display: "grid",
        gridTemplateColumns:
          layout === "mobile"
            ? "1fr"
            : layout === "tablet"
              ? "minmax(0, 1fr) 230px"
              : "minmax(0, 1.1fr) minmax(300px, 0.9fr)",
        gap: { xs: 2.5, md: 4 },
        alignItems: "center",
        borderRadius: { xs: "20px", md: "28px" },
        px: { xs: 2, md: 4 },
        py: { xs: 2.5, md: 4 },
      }}
    >
      <Box>
        <Typography
          variant="overline"
          color="primary"
          sx={{ display: "block", fontWeight: 800, letterSpacing: "0.09em" }}
        >
          {copy.eyebrow}
        </Typography>
        <Typography
          component="h1"
          sx={{
            fontSize: { xs: 24, sm: 32, md: 40 },
            lineHeight: 1.05,
            letterSpacing: "-0.03em",
            fontWeight: 800,
            m: 0,
            mb: 1.5,
          }}
        >
          {narrative.headline}
        </Typography>
        <Typography
          color="text.secondary"
          sx={{ fontSize: { xs: 14, md: 16 }, lineHeight: 1.55, maxWidth: 690 }}
        >
          {narrative.lede}
        </Typography>

        <Box sx={{ mt: 2 }}>
          <CurrencyControl
            copy={copy}
            currency={currency}
            currencies={currencies}
            onCurrencyChange={onCurrencyChange}
          />
          <Typography
            variant="body2"
            color="text.secondary"
            sx={{ mt: 1, fontSize: 12 }}
          >
            <Box component="strong" sx={{ color: "text.primary" }}>
              {copy.currencyNoteLead}
            </Box>{" "}
            {copy.currencyNoteBody}
          </Typography>
        </Box>

        {factItems.length > 0 ? (
          <Box
            aria-label={copy.factsAriaLabel}
            sx={{
              display: "flex",
              flexWrap: "wrap",
              gap: 1.25,
              mt: 2.5,
            }}
          >
            {factItems.map((fact) => (
              <Box
                key={fact.key}
                sx={{
                  minWidth: { xs: 0, md: 140 },
                  flex: { xs: "1 1 30%", md: "0 0 auto" },
                  border: "1px solid",
                  borderColor: "divider",
                  borderRadius: "16px",
                  px: 1.75,
                  py: 1.25,
                }}
              >
                <Typography
                  variant="caption"
                  color="text.secondary"
                  sx={{
                    display: "block",
                    textTransform: "uppercase",
                    letterSpacing: "0.06em",
                    fontWeight: 800,
                  }}
                >
                  {copy.factLabels[fact.key]}
                </Typography>
                <Typography
                  sx={{
                    display: "block",
                    mt: 0.5,
                    fontSize: { xs: 15, md: 19 },
                    fontWeight: 800,
                    fontVariantNumeric: "tabular-nums",
                    color:
                      fact.key === "income"
                        ? "success.main"
                        : fact.key === "variable"
                          ? "error.main"
                          : "text.primary",
                  }}
                >
                  {money(fact.value)}
                </Typography>
              </Box>
            ))}
          </Box>
        ) : null}
      </Box>

      <Box
        sx={{
          display: "grid",
          // Mobile (<=620px) is the horizontal arrangement: score left,
          // caption right. Tablet and desktop center the score above
          // its caption, matching the artboard score-stage.
          justifyItems: layout === "mobile" ? "start" : "center",
          textAlign: layout === "mobile" ? "left" : "center",
          gridTemplateColumns:
            layout === "mobile" ? "auto minmax(0, 1fr)" : "1fr",
          gap: { xs: 1.5, md: 0 },
          alignItems: "center",
        }}
      >
        <Box
          component="svg"
          viewBox="0 0 250 250"
          role="img"
          aria-labelledby={titleId}
          aria-describedby={descId}
          width={scoreSize}
          height={scoreSize}
          sx={{
            display: "block",
          }}
        >
          <title id={titleId}>{copy.scoreCaption}</title>
          <desc id={descId}>
            {hasScore
              ? `${score.value} ${copy.scoreTotal} — ${copy.bands[score.band!]}`
              : copy.insufficientScore}
          </desc>
          <circle
            cx={125}
            cy={125}
            r={SCORE_RADIUS}
            fill="none"
            stroke={theme.palette.divider}
            strokeWidth={22}
          />
          {hasScore ? (
            <circle
              cx={125}
              cy={125}
              r={SCORE_RADIUS}
              fill="none"
              strokeWidth={22}
              strokeLinecap="round"
              strokeDasharray={`${arc} ${SCORE_CIRCUMFERENCE}`}
              transform="rotate(-90 125 125)"
              stroke={theme.palette.primary.main}
            />
          ) : null}
          <circle
            cx={125}
            cy={125}
            r={76}
            fill={theme.palette.background.paper}
          />
          {hasScore ? (
            <>
              <text
                x={125}
                y={126}
                textAnchor="middle"
                fill={theme.palette.text.primary}
                fontSize={54}
                fontWeight={900}
                letterSpacing="-0.04em"
              >
                {score.value}
              </text>
              <text
                x={125}
                y={150}
                textAnchor="middle"
                fill={theme.palette.text.secondary}
                fontSize={14}
                fontWeight={800}
              >
                {copy.scoreTotal}
              </text>
            </>
          ) : null}
        </Box>

        <Box sx={{ maxWidth: 320 }}>
          <Typography sx={{ fontWeight: 800, fontSize: { xs: 14, md: 17 } }}>
            {copy.scoreCaption}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {hasScore ? copy.scoreNote : copy.insufficientScore}
          </Typography>
          {score.availability === "partial" ? (
            <Typography
              variant="caption"
              color="warning.main"
              sx={{ display: "block", mt: 0.5, fontWeight: 700 }}
            >
              {copy.partialScoreNote}
            </Typography>
          ) : null}
        </Box>

        <Box
          aria-label={copy.scaleAriaLabel}
          sx={{
            gridColumn: layout === "mobile" ? "1 / -1" : "auto",
            display: "flex",
            flexWrap: "wrap",
            justifyContent: { xs: "flex-start", md: "center" },
            gap: 0.75,
            mt: { xs: 0.5, md: 1.5 },
          }}
        >
          {DIAGNOSIS_SCORE_BANDS.map((band) => {
            const active = activeBand === band.key;
            return (
              <Box
                key={band.key}
                component="span"
                aria-current={active ? true : undefined}
                sx={{
                  borderRadius: "999px",
                  px: 1,
                  py: 0.5,
                  fontSize: { xs: 10, md: 11 },
                  fontWeight: 800,
                  bgcolor: active ? "success.main" : "action.hover",
                  color: active ? "success.contrastText" : "text.secondary",
                }}
              >
                {`${bandRangeLabel(band.min, band.max)} ${copy.bands[band.key]}`}
              </Box>
            );
          })}
        </Box>
      </Box>
    </Paper>
  );
}
