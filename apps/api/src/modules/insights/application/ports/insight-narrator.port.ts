import type {
  DomainError,
  Result,
} from "../../../shared-kernel/index.js";
import type { ForecastNarrativeInput } from "../forecast-narrative.view.js";

/**
 * LLM narration port (analytics-insights T5, S5): receives ONLY the
 * verified structured input — precomputed forecast figures and
 * detector outputs, never raw transactions — and returns narrative
 * text. Implementations must ask the model for prose, not numbers:
 * the caller re-checks the output with `narrativeNumbersFromInput`
 * and falls back to the deterministic template on any failure, so an
 * unavailable or hallucinating narrator can never break the endpoint.
 */
export interface InsightNarratorPort {
  narrate(
    input: ForecastNarrativeInput,
  ): Promise<Result<string, DomainError>>;
}

export const INSIGHT_NARRATOR = Symbol("INSIGHT_NARRATOR");
