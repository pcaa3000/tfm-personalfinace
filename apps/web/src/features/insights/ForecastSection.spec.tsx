// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import i18n from "../../i18n";
import { ThemeModeProvider } from "../../theme-mode";
import type { ForecastDayView, ForecastResponse } from "./api";
import { ForecastSection } from "./ForecastSection";

const mocks = vi.hoisted(() => ({
  fetchForecast: vi.fn(),
}));

vi.mock("./api", () => mocks);

/** Deterministic 30-day band fixture: p20 crosses zero mid-horizon. */
function forecastDays(count: number): ForecastDayView[] {
  const start = Date.UTC(2026, 10, 15);
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(start + index * 86_400_000)
      .toISOString()
      .slice(0, 10);
    return {
      date,
      p20: `${200 - index * 15}.00`,
      p50: `${200 + index * 10}.00`,
      p90: `${600 + index * 20}.00`,
    };
  });
}

function forecastResponse(
  overrides: Partial<ForecastResponse> = {},
): ForecastResponse {
  const days = forecastDays(30);
  return {
    cached: true,
    forecast: {
      currency: "PEN",
      snapshotDate: "2026-11-15",
      horizonDays: 30,
      seed: 42,
      trajectories: 1000,
      lastTxHash: "hash-abc",
      window: { from: days[0]!.date, to: days[days.length - 1]!.date },
      lookbackMonths: 12,
      startBalance: "500.00",
      groups: [],
      fixedProjections: [],
      variableGroups: [],
      days,
      negativeTrajectories: 375,
      probabilityBelowZero: "0.3750",
    },
    ...overrides,
  };
}

/** Simulate a real viewport width against min/max-width media queries. */
function mockViewportWidth(width: number) {
  window.matchMedia = vi.fn().mockImplementation(
    (query: string): MediaQueryList => {
      const min = /\(min-width:\s*(\d+(?:\.\d+)?)px\)/.exec(query);
      const max = /\(max-width:\s*(\d+(?:\.\d+)?)px\)/.exec(query);
      const matches =
        query.includes("width") &&
        (min === null || width >= Number(min[1])) &&
        (max === null || width <= Number(max[1]));
      return {
        matches,
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      };
    },
  );
}

function renderSection(
  props: Partial<Parameters<typeof ForecastSection>[0]> = {},
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ThemeModeProvider>
        <ForecastSection
          currency="PEN"
          enabled
          expanded
          onToggle={() => {}}
          {...props}
        />
      </ThemeModeProvider>
    </QueryClientProvider>,
  );
}

beforeAll(async () => {
  await i18n.changeLanguage("es");
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ForecastSection (analytics-insights T3, S9)", () => {
  it("renders the section and fetches the default 30-day horizon", async () => {
    mocks.fetchForecast.mockResolvedValue(forecastResponse());
    renderSection();

    expect(
      await screen.findByRole("region", { name: "Proyección del saldo" }),
    ).toBeTruthy();
    await waitFor(() =>
      expect(mocks.fetchForecast).toHaveBeenCalledWith({
        currency: "PEN",
        horizonDays: 30,
      }),
    );
  });

  it("shows P(balance<0) as the headline metric with trajectory counts", async () => {
    mocks.fetchForecast.mockResolvedValue(forecastResponse());
    renderSection();

    expect(
      await screen.findByText("Probabilidad de saldo negativo"),
    ).toBeTruthy();
    expect(screen.getAllByText(/37,5\s?%/).length).toBeGreaterThan(0);
    expect(
      screen.getByText("375 de 1000 trayectorias tocaron saldo negativo"),
    ).toBeTruthy();
  });

  it("shows the textual summary equivalent of the chart (docs/02)", async () => {
    mocks.fetchForecast.mockResolvedValue(forecastResponse());
    renderSection();

    // Last-day P50 (490,00) + the negative-balance probability, in prose.
    const summary = await screen.findByText(/P50 al día 30: 490,00\s?PEN/);
    expect(summary.textContent).toMatch(
      /probabilidad de saldo negativo: 37,5\s?%/,
    );
  });

  it("renders the chart container with an accessible label", async () => {
    mocks.fetchForecast.mockResolvedValue(forecastResponse());
    const { container } = renderSection();

    await screen.findByRole("region", { name: "Proyección del saldo" });
    await waitFor(() =>
      expect(
        container.querySelector('[data-part="forecast-chart"]'),
      ).toBeTruthy(),
    );
    expect(
      screen.getByRole("img", {
        name: /banda P20-P90/i,
      }),
    ).toBeTruthy();
  });

  it("renders the accessible band table with every day and its P20/P50/P90", async () => {
    mockViewportWidth(1400);
    mocks.fetchForecast.mockResolvedValue(forecastResponse());
    renderSection();

    const table = await screen.findByRole("table");
    expect(within(table).getByText("Fecha")).toBeTruthy();
    expect(within(table).getByText("P20")).toBeTruthy();
    expect(within(table).getByText("P50")).toBeTruthy();
    expect(within(table).getByText("P90")).toBeTruthy();

    // One row per horizon day, amounts localized.
    const firstRow = within(table)
      .getByText("15/11/2026")
      .closest("tr") as HTMLElement;
    // P20 and P50 both render 200,00 on day one — two cells match.
    expect(
      within(firstRow).getAllByText(/200,00\s?PEN/),
    ).toHaveLength(2);
    expect(within(firstRow).getByText(/600,00\s?PEN/)).toBeTruthy();

    const lastRow = within(table)
      .getByText("14/12/2026")
      .closest("tr") as HTMLElement;
    expect(within(lastRow).getByText(/490,00\s?PEN/)).toBeTruthy();
    // p20 dips below zero on the last day (200 - 29*15 = -235).
    expect(within(lastRow).getByText(/-235,00\s?PEN/)).toBeTruthy();
  });

  it("shows the cached badge on a snapshot hit", async () => {
    mocks.fetchForecast.mockResolvedValue(forecastResponse());
    renderSection();

    expect(await screen.findByText("en caché")).toBeTruthy();
  });

  it("omits the cached badge on a fresh compute", async () => {
    mocks.fetchForecast.mockResolvedValue(
      forecastResponse({ cached: false }),
    );
    renderSection();

    await screen.findByRole("region", { name: "Proyección del saldo" });
    await waitFor(() =>
      expect(mocks.fetchForecast).toHaveBeenCalledTimes(1),
    );
    expect(screen.queryByText("en caché")).toBeNull();
  });

  it("keeps the headline figures in the collapsed section header", async () => {
    mocks.fetchForecast.mockResolvedValue(forecastResponse());
    renderSection({ expanded: false });

    const section = await screen.findByRole("region", {
      name: "Proyección del saldo",
    });
    const header = within(section).getByRole("button", {
      name: /Proyección del saldo/,
    });
    expect(header.getAttribute("aria-expanded")).toBe("false");
    expect(await within(header).findByText(/37,5\s?%/)).toBeTruthy();
    expect(
      within(header).getByText(/15\/11\/2026 – 14\/12\/2026/),
    ).toBeTruthy();
  });

  it("switches to the 60-day horizon through the selector", async () => {
    mocks.fetchForecast.mockResolvedValue(forecastResponse());
    renderSection();

    fireEvent.mouseDown(
      await screen.findByRole("combobox", { name: "Horizonte" }),
    );
    fireEvent.click(await screen.findByRole("option", { name: "60 días" }));

    await waitFor(() =>
      expect(mocks.fetchForecast).toHaveBeenCalledWith({
        currency: "PEN",
        horizonDays: 60,
      }),
    );
  });

  it("offers a retry when the forecast fails to load", async () => {
    mocks.fetchForecast.mockRejectedValue(new Error("boom"));
    renderSection();

    expect(
      await screen.findByText(/No se pudo cargar el reporte/),
    ).toBeTruthy();
    expect(
      screen.getAllByRole("button", { name: "Reintentar" }).length,
    ).toBeGreaterThan(0);
  });
});
