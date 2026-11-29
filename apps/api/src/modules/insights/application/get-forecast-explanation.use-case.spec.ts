import { describe, expect, it, vi } from "vitest";

import {
  DomainError,
  WorkspaceId,
  err,
  ok,
  type Result,
} from "../../shared-kernel/index.js";
import type { AnomaliesView, AnomalyView } from "./anomalies.view.js";
import type { ForecastResponse, ForecastView } from "./forecast.view.js";
import type { InsightNarratorPort } from "./ports/insight-narrator.port.js";
import {
  renderForecastNarrativeTemplate,
  toForecastNarrativeInput,
} from "./forecast-narrative.view.js";
import { GetForecastExplanationUseCase } from "./get-forecast-explanation.use-case.js";

const wsResult = WorkspaceId.create("ws-exp-1");
if (!wsResult.ok) throw new Error("setup failed");
const ws = wsResult.value;

const FORECAST: ForecastView = {
  currency: "EUR",
  snapshotDate: "2026-09-15",
  horizonDays: 30,
  seed: 7,
  trajectories: 1000,
  lastTxHash: "hash-a",
  window: { from: "2025-09-15", to: "2026-09-15" },
  lookbackMonths: 12,
  startBalance: "1000.00",
  groups: [],
  fixedProjections: [
    {
      key: "acme corp",
      kind: "income",
      cadenceDays: 30,
      amount: "3000.00",
      dates: ["2026-10-01"],
    },
  ],
  variableGroups: [],
  days: [
    { date: "2026-10-15", p20: "900.00", p50: "1000.00", p90: "1100.00", income: { p20: "3000.00", p50: "3000.00", p90: "3000.00" }, expense: { p20: "0.00", p50: "0.00", p90: "0.00" } },
  ],
  negativeTrajectories: 0,
  probabilityBelowZero: "0.0000",
  zeroCrossing: null,
};

const ANOMALY: AnomalyView = {
  type: "duplicate_charge",
  groupKind: "merchant",
  key: "farmacia sol",
  label: "Farmacia Sol",
  severity: "high",
  amount: "45.00",
  occurrences: 2,
  firstTransactionId: "tx-dup-a",
  firstDate: "2026-09-10",
  secondTransactionId: "tx-dup-b",
  secondDate: "2026-09-12",
  lastTransactionId: "tx-dup-b",
  lastDate: "2026-09-12",
  daysApart: 2,
  categoryId: null,
  categoryLabel: null,
  transactionIds: ["tx-dup-a", "tx-dup-b"],
};

const ANOMALIES_VIEW: AnomaliesView = {
  currency: "EUR",
  window: { from: "2025-09-15", to: "2026-09-15" },
  lookbackMonths: 12,
  anomalies: [ANOMALY],
};

const baseCommand = {
  workspaceId: ws,
  currency: "EUR",
  timezone: "UTC",
};

type NarratorStub = InsightNarratorPort & {
  narrate: ReturnType<typeof vi.fn>;
};

function makeUseCase(options: {
  forecastResult?: Result<ForecastResponse, DomainError>;
  anomaliesResult?: Result<AnomaliesView, DomainError>;
  narrator?: NarratorStub | null;
  withAnomalies?: boolean;
} = {}) {
  const forecast = {
    execute: vi.fn(
      async () =>
        options.forecastResult ?? ok({ cached: false, forecast: FORECAST }),
    ),
  };
  const anomalies = {
    execute: vi.fn(async () => options.anomaliesResult ?? ok(ANOMALIES_VIEW)),
  };
  const narrator: NarratorStub | null =
    options.narrator === undefined
      ? {
          narrate: vi.fn(async () =>
            ok("Tu saldo se mantiene estable este mes."),
          ),
        }
      : options.narrator;
  const useCase = new GetForecastExplanationUseCase(
    forecast,
    options.withAnomalies === false ? null : anomalies,
    narrator,
  );
  return { useCase, forecast, anomalies, narrator };
}

describe("GetForecastExplanationUseCase", () => {
  it("returns {cached, forecast, explanation} narrated by the LLM port", async () => {
    const { useCase } = makeUseCase();

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.cached).toBe(false);
    expect(result.value.forecast).toEqual(FORECAST);
    expect(result.value.explanation).toEqual({
      locale: "es",
      source: "llm",
      text: "Tu saldo se mantiene estable este mes.",
    });
  });

  it("feeds the narrator only the deterministic precomputed input", async () => {
    const { useCase, narrator } = makeUseCase();

    await useCase.execute({ ...baseCommand, horizonDays: 60, locale: "en" });

    expect(narrator?.narrate).toHaveBeenCalledTimes(1);
    expect(narrator?.narrate).toHaveBeenCalledWith(
      toForecastNarrativeInput(FORECAST, [ANOMALY], "en"),
    );
  });

  it("reuses the forecast use case verbatim — currency, horizon and timezone", async () => {
    const { useCase, forecast } = makeUseCase();

    await useCase.execute({ ...baseCommand, currency: "PEN", horizonDays: 60 });

    expect(forecast.execute).toHaveBeenCalledWith({
      workspaceId: ws,
      currency: "PEN",
      timezone: "UTC",
      horizonDays: 60,
    });
  });

  it("propagates the cached flag and forecast errors unchanged", async () => {
    const cached = makeUseCase({
      forecastResult: ok({ cached: true, forecast: FORECAST }),
    });
    const hit = await cached.useCase.execute(baseCommand);
    expect(hit.ok && hit.value.cached).toBe(true);

    const failing = makeUseCase({
      forecastResult: err(new DomainError("HORIZON_INVALID", "horizon must be 30 or 60")),
    });
    const miss = await failing.useCase.execute(baseCommand);
    expect(miss.ok).toBe(false);
    if (!miss.ok) {
      expect(miss.error.code).toBe("HORIZON_INVALID");
    }
  });

  it("defaults locale to es and validates membership before delegating", async () => {
    const { useCase, forecast, narrator } = makeUseCase();

    const result = await useCase.execute({ ...baseCommand, locale: "en" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.explanation.locale).toBe("en");
    }
    expect(narrator?.narrate).toHaveBeenCalledWith(
      expect.objectContaining({ locale: "en" }),
    );

    const bad = await useCase.execute({ ...baseCommand, locale: "fr" });
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.error.code).toBe("LOCALE_INVALID");
    }
    // Locale is validated before any downstream work.
    expect(forecast.execute).toHaveBeenCalledTimes(1);
  });

  it("falls back to the deterministic template when no narrator is wired", async () => {
    const { useCase } = makeUseCase({ narrator: null });

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const expected = toForecastNarrativeInput(FORECAST, [ANOMALY], "es");
    expect(result.value.explanation).toEqual({
      locale: "es",
      source: "template",
      text: renderForecastNarrativeTemplate(expected),
    });
  });

  it("falls back to the template when the narrator errors", async () => {
    const { useCase } = makeUseCase({
      narrator: {
        narrate: vi.fn(async () =>
          err(new DomainError("INSIGHT_NARRATION_FAILED", "Gemini API responded 503")),
        ),
      },
    });

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.explanation.source).toBe("template");
    expect(result.value.explanation.text).toBe(
      renderForecastNarrativeTemplate(
        toForecastNarrativeInput(FORECAST, [ANOMALY], "es"),
      ),
    );
  });

  it("falls back to the template when the LLM output invents a figure", async () => {
    const { useCase } = makeUseCase({
      narrator: {
        narrate: vi.fn(async () =>
          ok("Your balance could reach 99999 EUR soon."),
        ),
      },
    });

    const result = await useCase.execute({ ...baseCommand, locale: "en" });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.explanation.source).toBe("template");
    expect(result.value.explanation.text).toBe(
      renderForecastNarrativeTemplate(
        toForecastNarrativeInput(FORECAST, [ANOMALY], "en"),
      ),
    );
  });

  it("narrates without anomalies when the anomalies dep is absent", async () => {
    const { useCase, narrator } = makeUseCase({ withAnomalies: false });

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    expect(narrator?.narrate).toHaveBeenCalledWith(
      expect.objectContaining({ anomalies: [] }),
    );
  });

  it("still narrates when anomaly detection fails — anomalies are enrichment, not a gate", async () => {
    const { useCase, narrator } = makeUseCase({
      anomaliesResult: err(new DomainError("LOOKBACK_INVALID", "bad window")),
    });

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    expect(narrator?.narrate).toHaveBeenCalledWith(
      expect.objectContaining({ anomalies: [] }),
    );
  });
});
