import {
  DomainError,
  err,
  ok,
  type Result,
} from "../../shared-kernel/index.js";
import type { InsightNarratorPort } from "../application/ports/insight-narrator.port.js";
import type { ForecastNarrativeInput } from "../application/forecast-narrative.view.js";

export const GEMINI_NARRATOR_DEFAULT_BASE_URL =
  "https://generativelanguage.googleapis.com";

export interface GeminiInsightNarratorConfig {
  /** GEMINI_API_KEY — sent as `x-goog-api-key` header (never in the URL). */
  readonly apiKey: string;
  /** GEMINI_MODEL — e.g. `gemini-3.5-flash-lite`. */
  readonly model: string;
  /** Override for gateways/tests; defaults to the Google API host. */
  readonly baseUrl?: string;
  /** Injectable for specs; defaults to global fetch. */
  readonly fetchImpl?: typeof fetch;
  /**
   * Per-request timeout — a stalled upstream must fail fast so the
   * use case can serve the template fallback (same policy as the
   * voice-draft adapter, R4-1).
   */
  readonly requestTimeoutMs?: number;
  /** Backoff before the single transport retry (0 in specs). */
  readonly retryDelayMs?: number;
}

const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
const DEFAULT_RETRY_DELAY_MS = 500;

/**
 * Transient statuses worth ONE bounded retry — deliberate API
 * rejections (400/401/403/404/422) still fail immediately so the
 * caller can fall back to the template without waiting.
 */
const RETRYABLE_STATUSES: ReadonlySet<number> = new Set([
  429, 500, 502, 503, 504,
]);

interface GeminiPart {
  readonly text?: string;
}

interface GeminiResponseBody {
  readonly candidates?: ReadonlyArray<{
    readonly content?: { readonly parts?: readonly GeminiPart[] };
  }>;
}

function buildPrompt(input: ForecastNarrativeInput): string {
  const language = input.locale === "es" ? "Spanish" : "English";
  return [
    "You are a kind, empathetic narrator for a personal-finance app. You receive a JSON object with VERIFIED figures produced by a deterministic forecast and anomaly-detection engine.",
    "Rules:",
    "- Your ONLY job is to explain those figures in warm, plain language. NEVER compute, estimate or project numbers yourself.",
    "- Every figure you mention MUST appear verbatim in the JSON below. Do not invent percentages, totals, dates or thresholds.",
    "- Do not give financial advice or instructions; describe what the data says.",
    "- Answer with short narrative prose only — no JSON, no markdown, no bullet lists.",
    `- Language: ${language}.`,
    "Verified data (JSON):",
    JSON.stringify(input),
  ].join("\n");
}

/**
 * Gemini adapter for {@link InsightNarratorPort} (analytics-insights
 * T5, S5): `generateContent` with the serialized verified JSON embedded
 * in the prompt — the model translates figures to prose, never
 * computes them. Response is plain narrative text (no schema): a
 * 200 with empty text is an error, and every transport failure is a
 * typed `INSIGHT_NARRATION_FAILED` so the use case falls back to the
 * deterministic template. One bounded retry on transient failures
 * (network error, timeout, 429/5xx), same policy as the voice-draft
 * adapter.
 */
export class GeminiInsightNarratorAdapter implements InsightNarratorPort {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly requestTimeoutMs: number;
  private readonly retryDelayMs: number;

  constructor(private readonly config: GeminiInsightNarratorConfig) {
    this.baseUrl = config.baseUrl ?? GEMINI_NARRATOR_DEFAULT_BASE_URL;
    this.fetchImpl = config.fetchImpl ?? fetch;
    this.requestTimeoutMs =
      config.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
    this.retryDelayMs = config.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
  }

  async narrate(
    input: ForecastNarrativeInput,
  ): Promise<Result<string, DomainError>> {
    const fetched = await this.request(
      JSON.stringify({
        contents: [
          { role: "user", parts: [{ text: buildPrompt(input) }] },
        ],
      }),
    );
    if (!fetched.ok) {
      return fetched;
    }
    let body: GeminiResponseBody;
    try {
      body = (await fetched.value.json()) as GeminiResponseBody;
    } catch (cause) {
      return err(
        new DomainError(
          "INSIGHT_NARRATION_FAILED",
          `Gemini response body was not JSON: ${causeMessage(cause)}`,
        ),
      );
    }
    const text = extractText(body).trim();
    if (text.length === 0) {
      return err(
        new DomainError(
          "INSIGHT_NARRATION_FAILED",
          "Gemini returned an empty narrative",
        ),
      );
    }
    return ok(text);
  }

  private endpoint(): string {
    return `${this.baseUrl}/v1beta/models/${this.config.model}:generateContent`;
  }

  /**
   * One HTTP call bounded by `requestTimeoutMs` with ONE transport
   * retry after a short backoff — only transient failures retry;
   * deliberate API rejections fail fast to the template fallback.
   */
  private async request(body: string): Promise<Result<Response, DomainError>> {
    for (const lastAttempt of [false, true]) {
      let response: Response;
      try {
        response = await this.fetchImpl(this.endpoint(), {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-goog-api-key": this.config.apiKey,
          },
          body,
          signal: AbortSignal.timeout(this.requestTimeoutMs),
        });
      } catch (cause) {
        if (!lastAttempt) {
          await sleep(this.retryDelayMs);
          continue;
        }
        return err(
          new DomainError(
            "INSIGHT_NARRATION_FAILED",
            `Gemini request failed: ${causeMessage(cause)}`,
          ),
        );
      }

      if (response.ok) {
        return ok(response);
      }
      if (RETRYABLE_STATUSES.has(response.status) && !lastAttempt) {
        await sleep(this.retryDelayMs);
        continue;
      }
      return err(
        new DomainError(
          "INSIGHT_NARRATION_FAILED",
          `Gemini API responded ${response.status}`,
        ),
      );
    }
    return err(
      new DomainError("INSIGHT_NARRATION_FAILED", "Gemini request failed"),
    );
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function causeMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function extractText(body: GeminiResponseBody): string {
  const parts = body.candidates?.[0]?.content?.parts ?? [];
  return parts.map((p) => p.text ?? "").join("");
}
