import type { AnomalyView } from "./anomalies.view.js";
import type { ForecastView } from "./forecast.view.js";

/**
 * Narrative layer (analytics-insights T5, S5): the LLM ONLY translates
 * verified structured outputs into natural language — it never does
 * arithmetic, projections or financial estimates. This module owns the
 * deterministic side of that contract:
 *
 * - {@link toForecastNarrativeInput} builds the structured payload the
 *   narrator port receives — every field is a verbatim copy of a
 *   precomputed figure (bands, probability, group stats, detector
 *   outputs), so the adapter can never see raw transactions.
 * - {@link renderForecastNarrativeTemplate} is the always-available
 *   template-string fallback that produces the same narrative without
 *   the LLM (no key, disabled, or provider error).
 * - {@link narrativeNumbersFromInput} is the numeric guard: every
 *   numeric token a narrative emits must already exist in the
 *   serialized input (formatting variants allowed). It guards the
 *   fallback by construction and demotes hallucinating LLM output.
 */

/** Narrative locales — the route accepts the code, the use case validates it. */
export type InsightLocale = "es" | "en";
export const INSIGHT_LOCALES: readonly InsightLocale[] = ["es", "en"];
/** Spanish is the product default (docs/02, es-first UI). */
export const DEFAULT_INSIGHT_LOCALE: InsightLocale = "es";

export interface NarrativeDayBands {
  readonly date: string;
  readonly p20: string;
  readonly p50: string;
  readonly p90: string;
}

export interface NarrativeLowPoint {
  readonly date: string;
  readonly p20: string;
}

export interface NarrativeFixedFlow {
  readonly key: string;
  readonly kind: "income" | "expense";
  readonly cadenceDays: number;
  /** Decimal string, verbatim from the forecast projection. */
  readonly amount: string;
  /** How many occurrences the engine projected inside the horizon. */
  readonly projectedOccurrences: number;
  /** First projected date inside the horizon, null when none. */
  readonly nextDate: string | null;
}

export interface NarrativeVariableGroup {
  readonly key: string;
  readonly kind: "income" | "expense";
  readonly occurrences: number;
  readonly windowDays: number;
  readonly dailyProbability: string;
}

/**
 * The ONLY payload the narrator port ever receives — verified,
 * precomputed figures from {@link ForecastView} plus the T4 detector
 * outputs. No raw transactions, no derived arithmetic the LLM could
 * redo differently.
 */
export interface ForecastNarrativeInput {
  readonly locale: InsightLocale;
  readonly currency: string;
  readonly snapshotDate: string;
  readonly horizonDays: number;
  readonly startBalance: string;
  readonly trajectories: number;
  readonly negativeTrajectories: number;
  readonly probabilityBelowZero: string;
  /** Bands of the last horizon day — null only for a day-less forecast. */
  readonly finalDayBands: NarrativeDayBands | null;
  /** Day with the worst P20 band — the "hardest plausible day". */
  readonly lowestP20Day: NarrativeLowPoint | null;
  readonly fixedFlows: NarrativeFixedFlow[];
  readonly variableGroups: NarrativeVariableGroup[];
  /** T4 detector outputs (S4), empty when detection found nothing. */
  readonly anomalies: AnomalyView[];
}

/**
 * Structural constants that legitimately appear in a narrative without
 * being computed figures: the percentile labels of the bands
 * (P20/P50/P90). They are names, not data — a narrative may always name
 * the band it is describing.
 */
const BAND_PERCENTILE_TOKENS: readonly string[] = ["20", "50", "90"];

const NUMBER_TOKEN = /-?\d[\d.,]*/g;

/**
 * Builds the verified narrative input (S5): pure projection of the
 * forecast view — band summary = final day + worst-P20 day, fixed flows
 * carry their projected cadence/amount/dates, variable groups their
 * empirical frequency. Anomalies pass through unchanged (they already
 * carry precomputed baselines and deltas, T4).
 */
export function toForecastNarrativeInput(
  forecast: ForecastView,
  anomalies: readonly AnomalyView[],
  locale: InsightLocale,
): ForecastNarrativeInput {
  const last = forecast.days.at(-1);
  let lowest: NarrativeLowPoint | null = null;
  for (const day of forecast.days) {
    if (
      lowest === null ||
      Number.parseFloat(day.p20) < Number.parseFloat(lowest.p20)
    ) {
      lowest = { date: day.date, p20: day.p20 };
    }
  }
  return {
    locale,
    currency: forecast.currency,
    snapshotDate: forecast.snapshotDate,
    horizonDays: forecast.horizonDays,
    startBalance: forecast.startBalance,
    trajectories: forecast.trajectories,
    negativeTrajectories: forecast.negativeTrajectories,
    probabilityBelowZero: forecast.probabilityBelowZero,
    finalDayBands: last
      ? { date: last.date, p20: last.p20, p50: last.p50, p90: last.p90 }
      : null,
    lowestP20Day: lowest,
    fixedFlows: forecast.fixedProjections.map((flow) => ({
      key: flow.key,
      kind: flow.kind,
      cadenceDays: flow.cadenceDays,
      amount: flow.amount,
      projectedOccurrences: flow.dates.length,
      nextDate: flow.dates[0] ?? null,
    })),
    variableGroups: forecast.variableGroups.map((group) => ({
      key: group.key,
      kind: group.kind,
      occurrences: group.occurrences,
      windowDays: group.windowDays,
      dailyProbability: group.dailyProbability,
    })),
    anomalies: [...anomalies],
  };
}

/**
 * Normalizes a numeric token for comparison: drops grouping commas,
 * leading zeros and trailing decimal zeros so "1,000.00", "1000.00",
 * "1000" and "1,000" are the same figure.
 */
function normalizeNumberToken(token: string): string {
  const negative = token.startsWith("-");
  let t = token.replace(/^-/, "").replace(/,/g, "");
  t = t.replace(/^0+(?=\d)/, "");
  t = t.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
  return `${negative ? "-" : ""}${t}`;
}

/** Numeric tokens of a narrative text, normalized for set comparison. */
export function narrativeNumberTokens(text: string): Set<string> {
  const tokens = new Set<string>();
  for (const match of text.matchAll(NUMBER_TOKEN)) {
    tokens.add(normalizeNumberToken(match[0]));
  }
  return tokens;
}

/**
 * Every figure a narrative may legitimately mention: the numeric
 * tokens of the serialized verified input plus the band-percentile
 * labels (P20/P50/P90 — names, not data).
 */
export function allowedNarrativeNumbers(input: object): Set<string> {
  const allowed = new Set<string>();
  for (const match of JSON.stringify(input).matchAll(NUMBER_TOKEN)) {
    allowed.add(normalizeNumberToken(match[0]));
  }
  for (const token of BAND_PERCENTILE_TOKENS) {
    allowed.add(token);
  }
  return allowed;
}

/**
 * The S5 numeric guard: every numeric token in `text` must already
 * exist in the structured input (formatting variants normalized). A
 * narrative emitting anything else — a computed total, an invented
 * projection — fails the guard and must not be served.
 */
export function narrativeNumbersFromInput(
  text: string,
  input: object,
): boolean {
  const allowed = allowedNarrativeNumbers(input);
  for (const token of narrativeNumberTokens(text)) {
    if (!allowed.has(token)) {
      return false;
    }
  }
  return true;
}

function anomalySentenceEs(
  anomaly: AnomalyView,
  currency: string,
): string {
  switch (anomaly.type) {
    case "subscription_price_increase":
      return `Además, ${anomaly.label} subió de ${anomaly.baselineMedian} a ${anomaly.latestAmount} ${currency} el ${anomaly.latestDate} (un ${anomaly.deltaPercent}% más que tu mediana habitual).`;
    case "duplicate_charge":
      // T15: a cluster of 3+ repeated identical charges is narrated by
      // count and date range — never as a pair.
      if (anomaly.occurrences > 2) {
        return `Detectamos ${anomaly.occurrences} cargos idénticos de ${anomaly.amount} ${currency} en ${anomaly.label} entre el ${anomaly.firstDate} y el ${anomaly.lastDate} — conviene revisar si hubo cobros duplicados.`;
      }
      return `Detectamos dos cargos idénticos de ${anomaly.amount} ${currency} en ${anomaly.label}, el ${anomaly.firstDate} y el ${anomaly.secondDate} — conviene revisar si fue un cobro duplicado.`;
    case "spending_spike":
      return `Hubo un gasto inusual de ${anomaly.amount} ${currency} en ${anomaly.label} el ${anomaly.date}, por encima de tu cerca habitual de ${anomaly.upperFence} ${currency}.`;
    case "restaurant_delivery_income_ratio":
      // T16: burden ratio narrated with the exact verified figures —
      // combined spend, income and the strict threshold, never advice
      // beyond the evidence.
      return `Tus gastos de ${anomaly.label} suman ${anomaly.combinedTotal} ${currency} en el período, un ${anomaly.ratioPercent}% de tus ingresos de ${anomaly.income} ${currency} — por encima del umbral del ${anomaly.thresholdPercent}%.`;
    case "vehicle_installment_income_ratio":
      return `La cuota de ${anomaly.debtName} (${anomaly.installment} ${currency} al mes) representa un ${anomaly.ratioPercent}% de tus ingresos — por encima del umbral del ${anomaly.attentionThresholdPercent}%.`;
  }
}

function anomalySentenceEn(
  anomaly: AnomalyView,
  currency: string,
): string {
  switch (anomaly.type) {
    case "subscription_price_increase":
      return `Also, ${anomaly.label} went up from ${anomaly.baselineMedian} to ${anomaly.latestAmount} ${currency} on ${anomaly.latestDate} (${anomaly.deltaPercent}% above your usual median).`;
    case "duplicate_charge":
      if (anomaly.occurrences > 2) {
        return `We spotted ${anomaly.occurrences} identical charges of ${anomaly.amount} ${currency} at ${anomaly.label} between ${anomaly.firstDate} and ${anomaly.lastDate} — worth checking for duplicate billing.`;
      }
      return `We spotted two identical charges of ${anomaly.amount} ${currency} at ${anomaly.label}, on ${anomaly.firstDate} and ${anomaly.secondDate} — worth checking for a double charge.`;
    case "spending_spike":
      return `There was an unusual expense of ${anomaly.amount} ${currency} at ${anomaly.label} on ${anomaly.date}, above your usual fence of ${anomaly.upperFence} ${currency}.`;
    case "restaurant_delivery_income_ratio":
      return `Your ${anomaly.label} spend adds up to ${anomaly.combinedTotal} ${currency} over the period, ${anomaly.ratioPercent}% of your income of ${anomaly.income} ${currency} — above the ${anomaly.thresholdPercent}% threshold.`;
    case "vehicle_installment_income_ratio":
      return `The installment of ${anomaly.debtName} (${anomaly.installment} ${currency} a month) is ${anomaly.ratioPercent}% of your income — above the ${anomaly.attentionThresholdPercent}% threshold.`;
  }
}

/**
 * Deterministic template fallback (S5): produces the full narrative
 * without any LLM — always available when the provider is disabled,
 * unconfigured or failing. Every figure is interpolated verbatim from
 * the verified input; the template itself contains no numeric literals
 * other than the P-band labels, so {@link narrativeNumbersFromInput}
 * holds by construction.
 */
export function renderForecastNarrativeTemplate(
  input: ForecastNarrativeInput,
): string {
  const sentences: string[] = [];
  if (input.locale === "es") {
    sentences.push(
      `Tu saldo actual es ${input.startBalance} ${input.currency}.`,
    );
    if (input.finalDayBands) {
      sentences.push(
        `En los próximos ${input.horizonDays} días, la mediana de los ` +
          `${input.trajectories} escenarios simulados llega a ` +
          `${input.finalDayBands.p50} ${input.currency} el ` +
          `${input.finalDayBands.date}, con un rango probable entre ` +
          `${input.finalDayBands.p20} (P20) y ${input.finalDayBands.p90} ` +
          `(P90).`,
      );
    }
    if (
      input.lowestP20Day &&
      input.lowestP20Day.date !== input.finalDayBands?.date
    ) {
      sentences.push(
        `El día más exigente sería ${input.lowestP20Day.date}, cuando ` +
          `el escenario pesimista (P20) baja hasta ` +
          `${input.lowestP20Day.p20} ${input.currency}.`,
      );
    }
    sentences.push(
      `La probabilidad de que el saldo quede por debajo de cero es ` +
        `${input.probabilityBelowZero} (${input.negativeTrajectories} de ` +
        `${input.trajectories} escenarios).`,
    );
  } else {
    sentences.push(
      `Your current balance is ${input.startBalance} ${input.currency}.`,
    );
    if (input.finalDayBands) {
      sentences.push(
        `Over the next ${input.horizonDays} days, the median of the ` +
          `${input.trajectories} simulated scenarios reaches ` +
          `${input.finalDayBands.p50} ${input.currency} on ` +
          `${input.finalDayBands.date}, with a likely range between ` +
          `${input.finalDayBands.p20} (P20) and ${input.finalDayBands.p90} ` +
          `(P90).`,
      );
    }
    if (
      input.lowestP20Day &&
      input.lowestP20Day.date !== input.finalDayBands?.date
    ) {
      sentences.push(
        `The tightest day would be ${input.lowestP20Day.date}, when the ` +
          `pessimistic scenario (P20) dips to ` +
          `${input.lowestP20Day.p20} ${input.currency}.`,
      );
    }
    sentences.push(
      `The probability of the balance dropping below zero is ` +
        `${input.probabilityBelowZero} (${input.negativeTrajectories} of ` +
        `${input.trajectories} scenarios).`,
    );
  }

  for (const flow of input.fixedFlows) {
    sentences.push(
      input.locale === "es"
        ? `${
            flow.kind === "income" ? "Tu ingreso" : "Tu gasto"
          } fijo ${flow.key} repite cada ${flow.cadenceDays} días por ` +
            `${flow.amount} ${input.currency}${
              flow.nextDate
                ? `; la próxima fecha proyectada es ${flow.nextDate}`
                : ""
            }.`
        : `Your fixed ${
            flow.kind === "income" ? "income" : "expense"
          } ${flow.key} repeats every ${flow.cadenceDays} days for ` +
            `${flow.amount} ${input.currency}${
              flow.nextDate
                ? `; the next projected date is ${flow.nextDate}`
                : ""
            }.`,
    );
  }

  for (const group of input.variableGroups) {
    sentences.push(
      input.locale === "es"
        ? `${group.key} es variable: apareció ${group.occurrences} veces ` +
            `en ${group.windowDays} días.`
        : `${group.key} is variable: it occurred ${group.occurrences} ` +
            `times in ${group.windowDays} days.`,
    );
  }

  for (const anomaly of input.anomalies) {
    sentences.push(
      input.locale === "es"
        ? anomalySentenceEs(anomaly, input.currency)
        : anomalySentenceEn(anomaly, input.currency),
    );
  }

  return sentences.join(" ");
}
