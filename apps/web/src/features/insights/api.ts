import { request } from "../ledger/api";

/**
 * Client for the `GET /api/v1/insights/*` surface (analytics-insights
 * T3, S9). The view types mirror the API response shapes one-to-one —
 * amounts are decimal strings (INV-DIN-03), never floats on the wire;
 * the display layer converts to Number only where a chart needs it.
 */

// --- GET /insights/forecast (S2+S9) ------------------------------------

/** One simulated horizon day with its balance bands (decimal strings). */
export interface ForecastDayView {
  readonly date: string; // YYYY-MM-DD
  readonly p20: string;
  readonly p50: string;
  readonly p90: string;
}

export interface RecurringFlowGroupView {
  readonly groupKind: "merchant" | "category";
  readonly key: string;
  readonly label: string;
  readonly kind: "income" | "expense";
  readonly classification: "fixed" | "variable";
  readonly cadence:
    | "weekly"
    | "biweekly"
    | "monthly"
    | "quarterly"
    | "irregular";
  readonly typicalAmount: string;
  readonly occurrences: number;
  readonly transactionIds: string[];
}

export interface FixedFlowProjectionView {
  readonly key: string;
  readonly kind: "income" | "expense";
  readonly cadenceDays: number;
  readonly amount: string;
  readonly dates: string[];
}

export interface VariableGroupForecastView {
  readonly key: string;
  readonly kind: "income" | "expense";
  readonly occurrences: number;
  readonly windowDays: number;
  readonly dailyProbability: string;
}

/** Verified structured forecast output (see api `forecast.view.ts`). */
export interface ForecastView {
  readonly currency: string;
  readonly snapshotDate: string;
  readonly horizonDays: number;
  readonly seed: number;
  readonly trajectories: number;
  readonly lastTxHash: string;
  readonly window: { readonly from: string; readonly to: string };
  readonly lookbackMonths: number;
  readonly startBalance: string;
  readonly groups: readonly RecurringFlowGroupView[];
  readonly fixedProjections: readonly FixedFlowProjectionView[];
  readonly variableGroups: readonly VariableGroupForecastView[];
  readonly days: readonly ForecastDayView[];
  readonly negativeTrajectories: number;
  /** P(balance < 0) as a 4-decimal ratio string, e.g. "0.3750". */
  readonly probabilityBelowZero: string;
}

/** Response envelope: `cached` marks a snapshot hit vs a fresh compute. */
export interface ForecastResponse {
  readonly cached: boolean;
  readonly forecast: ForecastView;
}

/** Query for the forecast endpoint; `horizonDays` ∈ {30, 60} in the UI. */
export interface ForecastQuery {
  readonly currency: string;
  readonly horizonDays?: number;
}

/**
 * `GET /api/v1/insights/forecast?currency&horizonDays` (T2 endpoint,
 * T3 consumer): the Monte Carlo bands + P(balance<0) for the horizon.
 */
export function fetchForecast(query: ForecastQuery): Promise<ForecastResponse> {
  const params = new URLSearchParams({ currency: query.currency });
  if (query.horizonDays !== undefined) {
    params.set("horizonDays", String(query.horizonDays));
  }
  return request<ForecastResponse>(`/insights/forecast?${params.toString()}`);
}

// --- GET /insights/elasticity (T7, S7) ---------------------------------

/** One observed month of the category — input traceability. */
export interface ElasticityMonthView {
  readonly month: string; // YYYY-MM
  readonly total: string; // decimal string
}

/** Verified elasticity classification of one expense category. */
export interface CategoryElasticityView {
  readonly categoryId: string | null;
  readonly key: string;
  readonly label: string;
  readonly nature: string;
  readonly elasticity: "rigid" | "semi_flexible" | "flexible";
  readonly confidence: "insufficient" | "degraded" | "full";
  /** CV of the monthly totals, percent with 2 decimals — "35.00". */
  readonly flexibility: string;
  /** Max plausible monthly reduction — decimal string. */
  readonly suggestedCutCeiling: string;
  readonly typicalMonth: string;
  readonly minMonth: string;
  readonly maxMonth: string;
  readonly monthsObserved: number;
  readonly monthsInWindow: number;
  readonly months: readonly ElasticityMonthView[];
}

export interface ElasticityView {
  readonly currency: string;
  readonly window: { readonly from: string; readonly to: string };
  readonly lookbackMonths: number;
  readonly categories: readonly CategoryElasticityView[];
}

/** Query for the elasticity endpoint (T7): per-currency only. */
export interface ElasticityQuery {
  readonly currency: string;
  readonly lookbackMonths?: number;
}

/**
 * `GET /api/v1/insights/elasticity?currency&lookbackMonths` (T7, S7):
 * the rigid-vs-flexible classification of every expense category over
 * the last complete calendar months.
 */
export function fetchElasticity(
  query: ElasticityQuery,
): Promise<ElasticityView> {
  const params = new URLSearchParams({ currency: query.currency });
  if (query.lookbackMonths !== undefined) {
    params.set("lookbackMonths", String(query.lookbackMonths));
  }
  return request<ElasticityView>(
    `/insights/elasticity?${params.toString()}`,
  );
}
