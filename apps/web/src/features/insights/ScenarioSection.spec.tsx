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
import type { ElasticityView, ScenarioEvaluationView } from "./api";
import { ScenarioSection } from "./ScenarioSection";

const mocks = vi.hoisted(() => ({
  fetchElasticity: vi.fn(),
  evaluateScenario: vi.fn(),
}));

vi.mock("./api", () => mocks);

const ELASTICITY: ElasticityView = {
  currency: "PEN",
  window: { from: "2025-09-01", to: "2026-08-31" },
  lookbackMonths: 12,
  categories: [
    {
      categoryId: "cat-rest",
      key: "restaurants",
      label: "Restaurantes",
      nature: "discretionary",
      elasticity: "flexible",
      confidence: "full",
      flexibility: "55.00",
      suggestedCutCeiling: "150.00",
      typicalMonth: "400.00",
      minMonth: "250.00",
      maxMonth: "550.00",
      monthsObserved: 12,
      monthsInWindow: 12,
      months: [{ month: "2026-08", total: "400.00" }],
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
      months: [],
    },
  ],
};

function scenarioView(
  overrides: Partial<ScenarioEvaluationView> = {},
): ScenarioEvaluationView {
  return {
    currency: "PEN",
    startMonth: "2026-10",
    horizonMonths: 3,
    baseline: {
      startBalance: "2000.00",
      monthlyIncome: "3000.00",
      monthlyExpense: "1014.75",
      monthlyDebtMinimum: "50.00",
      floorTarget: "900.00",
      window: { from: "2025-09-15", to: "2026-09-15" },
      lookbackMonths: 12,
    },
    plans: [
      {
        label: "laptop",
        amount: "1200.00",
        installments: 12,
        installmentAmount: "100.00",
        residual: "0.00",
        startMonth: "2026-11",
        payments: [
          { month: "2026-11", amount: "100.00", inHorizon: true },
          { month: "2026-12", amount: "100.00", inHorizon: true },
        ],
      },
    ],
    cuts: [
      {
        category: "restaurants",
        label: "Restaurantes",
        elasticity: "flexible",
        requestedPercent: 50,
        appliedPercent: 37.5,
        requestedCut: "200.00",
        appliedCut: "150.00",
        cutCeiling: "150.00",
        clamped: true,
        durationMonths: 2,
        activeMonths: ["2026-10", "2026-11"],
      },
    ],
    months: [
      {
        month: "2026-10",
        baselineBalance: "3935.25",
        balance: "4085.25",
        delta: "150.00",
        floorBreached: false,
        belowZero: false,
        attributions: [
          {
            source: "cut",
            key: "restaurants",
            label: "Restaurantes",
            delta: "150.00",
          },
        ],
      },
      {
        month: "2026-11",
        baselineBalance: "5870.50",
        balance: "4900.00",
        delta: "-970.50",
        floorBreached: false,
        belowZero: false,
        attributions: [
          {
            source: "installment",
            key: "laptop",
            label: "laptop",
            delta: "-100.00",
          },
          {
            source: "cut",
            key: "restaurants",
            label: "Restaurantes",
            delta: "300.00",
          },
        ],
      },
    ],
    viable: true,
    firstBreachedMonth: null,
    ...overrides,
  };
}

function renderSection(
  props: Partial<Parameters<typeof ScenarioSection>[0]> = {},
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ThemeModeProvider>
        <ScenarioSection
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

describe("ScenarioSection (analytics-insights T8, S8)", () => {
  it("renders the section with the installment-plan form and the elasticity categories", async () => {
    mocks.fetchElasticity.mockResolvedValue(ELASTICITY);
    renderSection();

    expect(
      await screen.findByRole("region", { name: "Simulador de escenarios" }),
    ).toBeTruthy();
    expect(await screen.findByLabelText("Concepto")).toBeTruthy();
    expect(screen.getByLabelText("Importe")).toBeTruthy();
    expect(screen.getByLabelText("Cuotas")).toBeTruthy();
    expect(screen.getByLabelText("Mes de inicio")).toBeTruthy();
    // The category picker is fed by the elasticity surface (S7).
    await screen.findByLabelText("Categoría");
    fireEvent.mouseDown(
      screen.getByRole("combobox", { name: "Categoría" }),
    );
    expect(
      await within(screen.getByRole("listbox")).findByRole("option", {
        name: "Restaurantes",
      }),
    ).toBeTruthy();
  });

  it("posts the scenario and renders the month-by-month viability with attribution", async () => {
    mocks.fetchElasticity.mockResolvedValue(ELASTICITY);
    mocks.evaluateScenario.mockResolvedValue(scenarioView());
    renderSection();

    fireEvent.change(await screen.findByLabelText("Concepto"), {
      target: { value: "laptop" },
    });
    fireEvent.change(screen.getByLabelText("Importe"), {
      target: { value: "1200.00" },
    });
    fireEvent.change(screen.getByLabelText("Cuotas"), {
      target: { value: "12" },
    });
    fireEvent.change(screen.getByLabelText("Mes de inicio"), {
      target: { value: "2026-11" },
    });
    // Cut row: restaurants −50% for 2 months — wait for the
    // elasticity-fed options to arrive.
    fireEvent.mouseDown(
      await screen.findByRole("combobox", { name: "Categoría" }),
    );
    fireEvent.click(
      await within(screen.getByRole("listbox")).findByRole("option", {
        name: "Restaurantes",
      }),
    );
    fireEvent.change(screen.getByLabelText("Corte %"), {
      target: { value: "50" },
    });
    fireEvent.change(screen.getByLabelText("Meses de corte"), {
      target: { value: "2" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Añadir corte" }));
    // The draft cut materializes in the scenario list.
    await screen.findByText(/Restaurantes −50% × 2/);

    fireEvent.click(screen.getByRole("button", { name: "Evaluar escenario" }));

    await waitFor(() =>
      expect(mocks.evaluateScenario).toHaveBeenCalled(),
    );
    // The mutation's first arg is the scenario body (the second is the
    // react-query mutation context).
    expect(mocks.evaluateScenario.mock.calls[0]?.[0]).toEqual({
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
      cuts: [{ category: "restaurants", percent: 50, durationMonths: 2 }],
    });

    // Viability timeline + per-month attribution text.
    expect(await screen.findByText("2026-10")).toBeTruthy();
    expect(screen.getByText("2026-11")).toBeTruthy();
    expect(screen.getAllByText("Viable").length).toBeGreaterThan(0);
    expect(screen.getByText(/laptop −100,00/)).toBeTruthy();
    // The clamped cut is surfaced honestly: asked −50%, applied 37,5%.
    expect(
      screen.getByText(/pedido −50% → aplicado −37,5%/),
    ).toBeTruthy();
  });

  it("surfaces the first breached month when the scenario is not viable", async () => {
    mocks.fetchElasticity.mockResolvedValue(ELASTICITY);
    mocks.evaluateScenario.mockResolvedValue(
      scenarioView({
        viable: false,
        firstBreachedMonth: "2026-11",
        months: [
          {
            month: "2026-10",
            baselineBalance: "3935.25",
            balance: "3935.25",
            delta: "0.00",
            floorBreached: false,
            belowZero: false,
            attributions: [],
          },
          {
            month: "2026-11",
            baselineBalance: "5870.50",
            balance: "700.00",
            delta: "-5170.50",
            floorBreached: true,
            belowZero: false,
            attributions: [
              {
                source: "installment",
                key: "laptop",
                label: "laptop",
                delta: "-5170.50",
              },
            ],
          },
        ],
      }),
    );
    renderSection();

    fireEvent.click(
      await screen.findByRole("button", { name: "Evaluar escenario" }),
    );

    // The breach summary lands in the result alert AND the section
    // header — both intentionally carry it.
    expect(
      (await screen.findAllByText(/Rompe el fondo de emergencia en 2026-11/))
        .length,
    ).toBeGreaterThan(0);
    expect(screen.getByText("Bajo el fondo")).toBeTruthy();
  });

  it("shows the API error honestly when the evaluation fails", async () => {
    mocks.fetchElasticity.mockResolvedValue(ELASTICITY);
    mocks.evaluateScenario.mockRejectedValue(new Error("boom"));
    renderSection();

    fireEvent.click(
      await screen.findByRole("button", { name: "Evaluar escenario" }),
    );

    expect(
      await screen.findByText(/No se pudo completar la operación/),
    ).toBeTruthy();
  });
});
