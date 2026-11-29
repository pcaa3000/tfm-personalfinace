import { describe, expect, it, vi } from "vitest";

import type { ForecastNarrativeInput } from "../application/forecast-narrative.view.js";
import {
  GeminiInsightNarratorAdapter,
  GEMINI_NARRATOR_DEFAULT_BASE_URL,
} from "./gemini-insight-narrator.adapter.js";

const INPUT: ForecastNarrativeInput = {
  locale: "es",
  currency: "EUR",
  snapshotDate: "2026-09-15",
  horizonDays: 30,
  startBalance: "1000.00",
  trajectories: 1000,
  negativeTrajectories: 320,
  probabilityBelowZero: "0.3200",
  finalDayBands: {
    date: "2026-10-15",
    p20: "850.00",
    p50: "980.00",
    p90: "1200.00",
  },
  lowestP20Day: { date: "2026-10-01", p20: "700.00" },
  fixedFlows: [],
  variableGroups: [],
  anomalies: [],
};

function geminiOk(text: string): Response {
  return new Response(
    JSON.stringify({
      candidates: [{ content: { parts: [{ text }] } }],
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

function makeAdapter(fetchImpl: typeof fetch) {
  return new GeminiInsightNarratorAdapter({
    apiKey: "spec-key",
    model: "gemini-test-model",
    fetchImpl,
    retryDelayMs: 0,
  });
}

describe("GeminiInsightNarratorAdapter", () => {
  it("POSTs to the model generateContent endpoint with the api key header", async () => {
    const calls: Array<{ url: string; init: RequestInit | undefined }> =
      [];
    const fetchImpl = vi.fn(async (url: unknown, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return geminiOk("narrativa");
    }) as unknown as typeof fetch;
    const adapter = makeAdapter(fetchImpl);

    const result = await adapter.narrate(INPUT);

    expect(result.ok).toBe(true);
    expect(calls[0]?.url).toBe(
      `${GEMINI_NARRATOR_DEFAULT_BASE_URL}/v1beta/models/gemini-test-model:generateContent`,
    );
    expect(
      (calls[0]?.init?.headers as Record<string, string>)["x-goog-api-key"],
    ).toBe("spec-key");
  });

  it("serializes the verified JSON input into the prompt — the adapter never computes", async () => {
    let body = "";
    const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
      body = String(init?.body ?? "");
      return geminiOk("narrativa");
    }) as unknown as typeof fetch;
    const adapter = makeAdapter(fetchImpl);

    await adapter.narrate(INPUT);

    const payload = JSON.parse(body) as {
      contents: Array<{ parts: Array<{ text?: string }> }>;
    };
    const prompt = payload.contents[0]?.parts[0]?.text ?? "";
    // The exact serialized figures appear verbatim in the prompt.
    expect(prompt).toContain(JSON.stringify(INPUT));
    expect(prompt).toContain('"probabilityBelowZero":"0.3200"');
    expect(prompt).toMatch(/Spanish|es/i);
  });

  it("returns the candidate text as the narrative", async () => {
    const adapter = makeAdapter(
      (async () => geminiOk("Tu saldo aguanta.")) as typeof fetch,
    );

    const result = await adapter.narrate(INPUT);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toBe("Tu saldo aguanta.");
    }
  });

  it("errors INSIGHT_NARRATION_FAILED on a deliberate API rejection without retrying", async () => {
    const fetchImpl = vi.fn(
      async () => new Response("bad request", { status: 400 }),
    ) as unknown as typeof fetch;
    const adapter = makeAdapter(fetchImpl);

    const result = await adapter.narrate(INPUT);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("INSIGHT_NARRATION_FAILED");
      expect(result.error.message).toContain("400");
    }
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("retries once on a transient status and succeeds", async () => {
    let attempt = 0;
    const fetchImpl = vi.fn(async () => {
      attempt += 1;
      return attempt === 1
        ? new Response("unavailable", { status: 503 })
        : geminiOk("tras reintento");
    }) as unknown as typeof fetch;
    const adapter = makeAdapter(fetchImpl);

    const result = await adapter.narrate(INPUT);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toBe("tras reintento");
    }
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("errors when every transport attempt fails", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("socket hang up");
    }) as unknown as typeof fetch;
    const adapter = makeAdapter(fetchImpl);

    const result = await adapter.narrate(INPUT);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("INSIGHT_NARRATION_FAILED");
      expect(result.error.message).toContain("socket hang up");
    }
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("errors on a 200 with an empty narrative instead of returning blank text", async () => {
    const adapter = makeAdapter(
      (async () => geminiOk("   ")) as typeof fetch,
    );

    const result = await adapter.narrate(INPUT);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("INSIGHT_NARRATION_FAILED");
    }
  });

  it("bounds each attempt with the configured timeout", async () => {
    let seenSignal: AbortSignal | null = null;
    const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
      seenSignal = (init?.signal as AbortSignal) ?? null;
      return geminiOk("ok");
    }) as unknown as typeof fetch;
    const adapter = new GeminiInsightNarratorAdapter({
      apiKey: "spec-key",
      model: "gemini-test-model",
      fetchImpl,
      requestTimeoutMs: 1234,
      retryDelayMs: 0,
    });

    await adapter.narrate(INPUT);

    expect(seenSignal).not.toBeNull();
  });
});
