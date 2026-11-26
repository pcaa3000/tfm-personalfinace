import {
  DomainError,
  err,
  ok,
  type DomainError as DomainErrorType,
  type Result,
  type WorkspaceId,
} from "../../shared-kernel/index.js";
import type { GetAnomaliesUseCase } from "./get-anomalies.use-case.js";
import type { GetForecastUseCase } from "./get-forecast.use-case.js";
import type { ForecastView } from "./forecast.view.js";
import type { AnomalyView } from "./anomalies.view.js";
import type { InsightNarratorPort } from "./ports/insight-narrator.port.js";
import {
  DEFAULT_INSIGHT_LOCALE,
  INSIGHT_LOCALES,
  narrativeNumbersFromInput,
  renderForecastNarrativeTemplate,
  toForecastNarrativeInput,
  type ForecastNarrativeInput,
  type InsightLocale,
} from "./forecast-narrative.view.js";

export interface GetForecastExplanationCommand {
  readonly workspaceId: WorkspaceId;
  readonly currency: string;
  /** Workspace timezone resolved server-side; never client input. */
  readonly timezone: string;
  readonly horizonDays?: number;
  /** Narrative locale — es|en; defaults to {@link DEFAULT_INSIGHT_LOCALE}. */
  readonly locale?: string;
}

export type ExplanationSource = "llm" | "template";

export interface ForecastExplanation {
  readonly locale: InsightLocale;
  /** Which path produced the text — LLM prose or template fallback. */
  readonly source: ExplanationSource;
  readonly text: string;
}

export interface ForecastExplanationResponse {
  readonly cached: boolean;
  readonly forecast: ForecastView;
  readonly explanation: ForecastExplanation;
}

/**
 * Forecast explanation orchestrator (analytics-insights T5, S5):
 * reuses {@link GetForecastUseCase} verbatim — cache hit or Monte
 * Carlo recompute — then builds the verified narrative input and asks
 * the {@link InsightNarratorPort} for prose.
 *
 * The LLM never does arithmetic: it receives only precomputed figures,
 * and its output is re-checked with {@link narrativeNumbersFromInput}
 * — a hallucinated number demotes the response to the deterministic
 * template. The template fallback also covers every unavailable path:
 * narrator not wired (no GEMINI_API_KEY) or returning an error. The
 * endpoint therefore never depends on the provider being up.
 */
export class GetForecastExplanationUseCase {
  constructor(
    private readonly forecast: Pick<GetForecastUseCase, "execute">,
    private readonly anomalies: Pick<GetAnomaliesUseCase, "execute"> | null,
    private readonly narrator: InsightNarratorPort | null,
  ) {}

  async execute(
    command: GetForecastExplanationCommand,
  ): Promise<Result<ForecastExplanationResponse, DomainErrorType>> {
    const locale = this.parseLocale(command.locale);
    if (locale instanceof DomainError) {
      return err(locale);
    }

    const fetched = await this.forecast.execute({
      workspaceId: command.workspaceId,
      currency: command.currency,
      timezone: command.timezone,
      ...(command.horizonDays === undefined
        ? {}
        : { horizonDays: command.horizonDays }),
    });
    if (!fetched.ok) {
      return fetched;
    }

    // Anomalies enrich the narrative but never gate it — a failing
    // detector run narrates the forecast alone.
    const anomalies = await this.fetchAnomalies(command);
    const input = toForecastNarrativeInput(
      fetched.value.forecast,
      anomalies,
      locale,
    );
    const explanation = await this.explain(input);
    return ok({
      cached: fetched.value.cached,
      forecast: fetched.value.forecast,
      explanation,
    });
  }

  private parseLocale(
    raw: string | undefined,
  ): InsightLocale | DomainError {
    const value = raw ?? DEFAULT_INSIGHT_LOCALE;
    if ((INSIGHT_LOCALES as readonly string[]).includes(value)) {
      return value as InsightLocale;
    }
    return new DomainError(
      "LOCALE_INVALID",
      `locale must be one of ${INSIGHT_LOCALES.join(", ")}`,
    );
  }

  private async fetchAnomalies(
    command: GetForecastExplanationCommand,
  ): Promise<AnomalyView[]> {
    if (!this.anomalies) {
      return [];
    }
    const result = await this.anomalies.execute({
      workspaceId: command.workspaceId,
      currency: command.currency,
      timezone: command.timezone,
    });
    return result.ok ? result.value.anomalies : [];
  }

  private async explain(
    input: ForecastNarrativeInput,
  ): Promise<ForecastExplanation> {
    const fallback = (): ForecastExplanation => ({
      locale: input.locale,
      source: "template",
      text: renderForecastNarrativeTemplate(input),
    });
    if (!this.narrator) {
      return fallback();
    }
    const narrated = await this.narrator.narrate(input);
    if (!narrated.ok || narrated.value.trim().length === 0) {
      return fallback();
    }
    // S5 guard: the LLM may only repeat verified figures. Anything
    // else — a computed total, an invented projection — falls back.
    if (!narrativeNumbersFromInput(narrated.value, input)) {
      return fallback();
    }
    return {
      locale: input.locale,
      source: "llm",
      text: narrated.value.trim(),
    };
  }
}
