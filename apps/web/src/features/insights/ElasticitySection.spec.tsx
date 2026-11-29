// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import i18n from "../../i18n";
import { ThemeModeProvider } from "../../theme-mode";
import type { ElasticityView } from "./api";
import { ElasticitySection } from "./ElasticitySection";

const mocks = vi.hoisted(() => ({
  fetchElasticity: vi.fn(),
}));

vi.mock("./api", () => mocks);

function elasticityResponse(
  overrides: Partial<ElasticityView> = {},
): ElasticityView {
  return {
    currency: "PEN",
    window: { from: "2025-09-01", to: "2026-08-31" },
    lookbackMonths: 12,
    categories: [
      {
        categoryId: "cat-travel",
        key: "travel",
        label: "Viajes",
        nature: "discretionary",
        elasticity: "flexible",
        confidence: "degraded",
        flexibility: "331.66",
        suggestedCutCeiling: "20.00",
        typicalMonth: "20.00",
        minMonth: "0.00",
        maxMonth: "240.00",
        monthsObserved: 1,
        monthsInWindow: 12,
        months: [{ month: "2026-03", total: "240.00" }],
      },
      {
        categoryId: "cat-rent",
        key: "rent",
        label: "Alquiler",
        nature: "essential",
        elasticity: "rigid",
        confidence: "full",
        flexibility: "0.00",
        suggestedCutCeiling: "0.00",
        typicalMonth: "900.00",
        minMonth: "900.00",
        maxMonth: "900.00",
        monthsObserved: 12,
        monthsInWindow: 12,
        months: [
          { month: "2025-09", total: "900.00" },
          { month: "2026-08", total: "900.00" },
        ],
      },
    ],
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
  props: Partial<Parameters<typeof ElasticitySection>[0]> = {},
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ThemeModeProvider>
        <ElasticitySection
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

describe("ElasticitySection (analytics-insights T7, S7)", () => {
  it("renders the section and fetches the elasticity view for the currency", async () => {
    mocks.fetchElasticity.mockResolvedValue(elasticityResponse());
    renderSection();

    expect(
      await screen.findByRole("region", {
        name: "Elasticidad de categorías",
      }),
    ).toBeTruthy();
    await waitFor(() =>
      expect(mocks.fetchElasticity).toHaveBeenCalledWith({
        currency: "PEN",
      }),
    );
  });

  it("renders each category with its classification, flexibility and cut ceiling", async () => {
    mockViewportWidth(1400);
    mocks.fetchElasticity.mockResolvedValue(elasticityResponse());
    renderSection();

    const table = await screen.findByRole("table");
    expect(within(table).getByText("Categoría")).toBeTruthy();
    expect(within(table).getByText("Elasticidad")).toBeTruthy();
    expect(within(table).getByText("Flexibilidad")).toBeTruthy();
    expect(within(table).getByText("Mes típico")).toBeTruthy();
    expect(within(table).getByText("Mes mínimo")).toBeTruthy();
    expect(within(table).getByText("Corte sugerido")).toBeTruthy();
    expect(within(table).getByText("Meses")).toBeTruthy();

    const travelRow = within(table)
      .getByText("Viajes")
      .closest("tr") as HTMLElement;
    expect(within(travelRow).getByText("Flexible")).toBeTruthy();
    expect(within(travelRow).getByText(/331,66\s?%/)).toBeTruthy();
    // Typical month and suggested cut both render 20,00 PEN.
    expect(
      within(travelRow).getAllByText(/20,00\s?PEN/),
    ).toHaveLength(2);
    // Anchored: "20,00 PEN" also contains the "0,00 PEN" substring.
    expect(within(travelRow).getByText(/^0,00\s?PEN$/)).toBeTruthy();
    expect(within(travelRow).getByText("1/12")).toBeTruthy();
    // Degraded coverage is surfaced honestly, not hidden.
    expect(
      within(travelRow).getByText("evidencia parcial"),
    ).toBeTruthy();

    const rentRow = within(table)
      .getByText("Alquiler")
      .closest("tr") as HTMLElement;
    expect(within(rentRow).getByText("Rígida")).toBeTruthy();
    // formatReportPercent trims trailing zeros: "0.00" renders "0%".
    expect(within(rentRow).getByText("0%")).toBeTruthy();
    expect(within(rentRow).getByText("12/12")).toBeTruthy();
  });

  it("keeps the headline figures in the collapsed section header", async () => {
    mocks.fetchElasticity.mockResolvedValue(elasticityResponse());
    renderSection({ expanded: false });

    const section = await screen.findByRole("region", {
      name: "Elasticidad de categorías",
    });
    const header = within(section).getByRole("button", {
      name: /Elasticidad de categorías/,
    });
    expect(header.getAttribute("aria-expanded")).toBe("false");
    // 2 categories · total suggested cut 20.00/month.
    expect(
      await within(header).findByText(
        /2 categorías · corte hasta 20,00\s?PEN\/mes/,
      ),
    ).toBeTruthy();
  });

  it("shows the empty state when no category has history", async () => {
    mocks.fetchElasticity.mockResolvedValue(
      elasticityResponse({ categories: [] }),
    );
    renderSection();

    expect(
      await screen.findByText(
        "Sin historial de gasto por categoría en esta moneda.",
      ),
    ).toBeTruthy();
  });

  it("offers a retry when the elasticity view fails to load", async () => {
    mocks.fetchElasticity.mockRejectedValue(new Error("boom"));
    renderSection();

    expect(
      await screen.findByText(/No se pudo cargar el reporte/),
    ).toBeTruthy();
    expect(
      screen.getAllByRole("button", { name: "Reintentar" }).length,
    ).toBeGreaterThan(0);
  });
});
