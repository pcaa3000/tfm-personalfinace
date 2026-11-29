import { afterEach, describe, expect, it, vi } from "vitest";

import {
  evaluateScenario,
  fetchElasticity,
  fetchForecast,
} from "./api";

const fetchMock = vi.fn<typeof fetch>(
  async () =>
    new Response(JSON.stringify({}), {
      status: 200,
      headers: { "content-type": "application/json" },
    }),
);

vi.stubGlobal("fetch", fetchMock);

afterEach(() => {
  fetchMock.mockClear();
});

function calledUrl(): string {
  const firstCall = fetchMock.mock.calls[0];
  if (!firstCall) throw new Error("fetch was not called");
  return String(firstCall[0]);
}

describe("insights forecast api (analytics-insights T3, S9)", () => {
  it("fetches the forecast with the currency and horizon query params", async () => {
    await fetchForecast({ currency: "PEN", horizonDays: 30 });

    expect(calledUrl()).toBe(
      "/api/v1/insights/forecast?currency=PEN&horizonDays=30",
    );
  });

  it("fetches the 60-day horizon through the same query param", async () => {
    await fetchForecast({ currency: "USD", horizonDays: 60 });

    expect(calledUrl()).toBe(
      "/api/v1/insights/forecast?currency=USD&horizonDays=60",
    );
  });

  it("omits horizonDays when the caller leaves it to the API default", async () => {
    await fetchForecast({ currency: "PEN" });

    expect(calledUrl()).toBe("/api/v1/insights/forecast?currency=PEN");
  });

  it("sends the forecast query through the shared auth path (bearer + dev/demo headers)", async () => {
    const { setAccessTokenProvider } = await import("../ledger/api");
    setAccessTokenProvider(async () => "token-abc");
    try {
      await fetchForecast({ currency: "PEN", horizonDays: 30 });

      const headers = new Headers(fetchMock.mock.calls[0]?.[1]?.headers);
      expect(headers.get("authorization")).toBe("Bearer token-abc");
    } finally {
      setAccessTokenProvider(null);
    }
  });
});

describe("insights elasticity api (analytics-insights T7, S7)", () => {
  it("fetches the elasticity view with the currency query param", async () => {
    await fetchElasticity({ currency: "PEN" });

    expect(calledUrl()).toBe("/api/v1/insights/elasticity?currency=PEN");
  });

  it("passes lookbackMonths when the caller asks for a deeper window", async () => {
    await fetchElasticity({ currency: "USD", lookbackMonths: 6 });

    expect(calledUrl()).toBe(
      "/api/v1/insights/elasticity?currency=USD&lookbackMonths=6",
    );
  });

  it("sends the elasticity query through the shared auth path", async () => {
    const { setAccessTokenProvider } = await import("../ledger/api");
    setAccessTokenProvider(async () => "token-abc");
    try {
      await fetchElasticity({ currency: "PEN" });

      const headers = new Headers(fetchMock.mock.calls[0]?.[1]?.headers);
      expect(headers.get("authorization")).toBe("Bearer token-abc");
    } finally {
      setAccessTokenProvider(null);
    }
  });
});

describe("insights scenario api (analytics-insights T8, S8)", () => {
  it("posts the scenario definition to /insights/scenarios", async () => {
    await evaluateScenario({
      currency: "PEN",
      horizonMonths: 6,
      installments: [
        {
          label: "laptop",
          amount: "1200.00",
          installments: 12,
          startMonth: "2026-11",
        },
      ],
      cuts: [{ category: "restaurants", percent: 25, durationMonths: 4 }],
    });

    expect(calledUrl()).toBe("/api/v1/insights/scenarios");
    const init = fetchMock.mock.calls[0]?.[1];
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({
      currency: "PEN",
      horizonMonths: 6,
      installments: [
        {
          label: "laptop",
          amount: "1200.00",
          installments: 12,
          startMonth: "2026-11",
        },
      ],
      cuts: [{ category: "restaurants", percent: 25, durationMonths: 4 }],
    });
  });

  it("posts a bare currency when the scenario is empty (baseline)", async () => {
    await evaluateScenario({ currency: "EUR" });

    const init = fetchMock.mock.calls[0]?.[1];
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({ currency: "EUR" });
  });

  it("sends the scenario query through the shared auth path", async () => {
    const { setAccessTokenProvider } = await import("../ledger/api");
    setAccessTokenProvider(async () => "token-abc");
    try {
      await evaluateScenario({ currency: "PEN" });

      const headers = new Headers(fetchMock.mock.calls[0]?.[1]?.headers);
      expect(headers.get("authorization")).toBe("Bearer token-abc");
    } finally {
      setAccessTokenProvider(null);
    }
  });
});
