// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ThemeModeProvider } from "../../theme-mode";
import {
  ProjectionSection,
  type ProjectionCashFlowDriversInput,
  type ProjectionScenarioInput,
  type ProjectionSectionProps,
} from "./ProjectionSection";

/**
 * financial-diagnosis T5 (S4-S7, S15-S16) — the projection panel renders
 * the current balance and exactly the three statistical scenario bands,
 * keeps weekly income/expense drivers absent when the model marks them
 * insufficient, never fabricates per-scenario cash-flow values, exposes
 * keyboard/pointer probes on desktop, and switches to a compact mobile
 * chart without sideways scrolling.
 */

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

function points(start: number, step: number): ProjectionScenarioInput["points"] {
  const first = Date.UTC(2026, 10, 16);
  return Array.from({ length: 30 }, (_, index) => ({
    date: new Date(first + index * 86_400_000).toISOString().slice(0, 10),
    balance: `${(start + index * step).toFixed(2)}`,
  }));
}

function scenario(
  key: ProjectionScenarioInput["key"],
  sourceBand: ProjectionScenarioInput["sourceBand"],
  start: number,
  step: number,
  overrides: Partial<ProjectionScenarioInput> = {},
): ProjectionScenarioInput {
  const scenarioPoints = points(start, step);
  return {
    key,
    sourceBand,
    points: scenarioPoints,
    finalBalance: scenarioPoints[scenarioPoints.length - 1]!.balance,
    projectedIncome: null,
    projectedExpense: null,
    cashFlowProjectionAvailability: "insufficient",
    ...overrides,
  };
}

function availableScenarios(
  items?: readonly ProjectionScenarioInput[],
): ProjectionSectionProps["scenarios"] {
  return {
    availability: "available",
    reason: null,
    items:
      items ?? [
        scenario("optimal", "p90", 4300, 6.8966),
        scenario("medium", "p50", 4200, -3.4483),
        scenario("bad", "p20", 4100, -10.3448),
      ],
  };
}

function insufficientDrivers(): ProjectionCashFlowDriversInput {
  return {
    availability: "insufficient",
    reason: "weekly_series_unavailable",
    income: [],
    expense: [],
  };
}

function availableDrivers(): ProjectionCashFlowDriversInput {
  const labels = ["Semana 1", "Semana 2", "Semana 3", "Semana 4"];
  const incomeAmounts = ["2100.00", "2050.00", "2150.00", "2600.00"];
  const expenseAmounts = ["1500.00", "1510.00", "1550.00", "1900.00"];
  return {
    availability: "available",
    reason: null,
    income: labels.map((label, index) => ({
      label,
      amount: incomeAmounts[index]!,
    })),
    expense: labels.map((label, index) => ({
      label,
      amount: expenseAmounts[index]!,
    })),
  };
}

function baseProps(): ProjectionSectionProps {
  return {
    lifecycle: "ready",
    currency: "PEN",
    locale: "es",
    balance: {
      availability: "available",
      amount: "4200.00",
      source: "balance",
    },
    cashFlowDrivers: insufficientDrivers(),
    scenarios: availableScenarios(),
  };
}

function renderSection(
  overrides: Partial<ProjectionSectionProps> = {},
  viewportWidth = 1280,
) {
  mockViewportWidth(viewportWidth);
  const props = { ...baseProps(), ...overrides };
  const result = render(
    <ThemeModeProvider>
      <ProjectionSection {...props} />
    </ThemeModeProvider>,
  );
  return { ...result, props };
}

function money(decimal: string): string {
  return new Intl.NumberFormat("es", {
    style: "currency",
    currency: "PEN",
  }).format(Number(decimal));
}

afterEach(cleanup);

describe("ProjectionSection structure and scenario bands (T5, S4-S5-S16)", () => {
  it("renders the panel heading, exact artboard hint, illustrative tag and honest statistical label", () => {
    renderSection();

    expect(
      screen.getByRole("heading", {
        name: "Ingresos, gastos y saldo proyectado",
      }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Barras: ingresos vs. gastos semanales · líneas y tarjetas: saldo, ingresos y gastos proyectados",
      ),
    ).toBeTruthy();
    expect(screen.getByText("Proyección ilustrativa")).toBeTruthy();
    expect(screen.getByText(/bandas estadísticas/i)).toBeTruthy();
    expect(
      screen.getByText(
        "El flujo neto permanece en las cards; las proyecciones son ilustrativas.",
      ),
    ).toBeTruthy();
  });

  it("renders exactly three scenario cards in optimal/medium/bad order with their p90/p50/p20 source bands", () => {
    renderSection();

    const strip = screen.getByLabelText(/proyección de ingresos y gastos/i);
    const cards = within(strip).getAllByRole("article");
    expect(cards).toHaveLength(3);
    expect(cards.map((card) => within(card).getByRole("heading").textContent)).toEqual([
      "Óptimo",
      "Medio",
      "Malo",
    ]);
    expect(cards[0]!.textContent).toContain("p90");
    expect(cards[1]!.textContent).toContain("p50");
    expect(cards[2]!.textContent).toContain("p20");
    expect(cards[0]!.textContent).toContain("banda estadística");
  });

  it("renders exactly three scenario series anchored to the real current balance", () => {
    const { container } = renderSection();

    const chart = screen.getByRole("img", {
      name: /ingresos y gastos semanales con proyección de saldo/i,
    });
    expect(chart).toBeTruthy();
    expect(
      container.querySelectorAll('[data-part="scenario-series"]'),
    ).toHaveLength(3);
    expect(
      container.querySelector('[data-scenario-series="optimal"]'),
    ).toBeTruthy();
    expect(
      container.querySelector('[data-scenario-series="medium"]'),
    ).toBeTruthy();
    expect(
      container.querySelector('[data-scenario-series="bad"]'),
    ).toBeTruthy();
    expect(chart.textContent).toContain(money("4200.00"));
  });

  it("uses the locale currency format for final balances instead of compact fabricated figures", () => {
    renderSection();

    const optimal = screen.getByRole("article", { name: /óptimo/i });
    expect(optimal.textContent).toContain(money("4500.00"));
  });

  it("refuses mismatched band mappings instead of rendering a wrongly labelled scenario", () => {
    const { container } = renderSection({
      scenarios: availableScenarios([
        scenario("optimal", "p50", 4300, 6.8966),
        scenario("medium", "p50", 4200, -3.4483),
        scenario("bad", "p20", 4100, -10.3448),
      ]),
    });

    expect(screen.getByText(/proyección de saldo no disponible/i)).toBeTruthy();
    expect(container.querySelectorAll('[data-part="scenario-series"]')).toHaveLength(0);
    expect(screen.queryAllByRole("article")).toHaveLength(0);
  });
});

describe("ProjectionSection weekly drivers (S4, S15)", () => {
  it("renders an explicit honest state and no bars when weekly driver data is insufficient", () => {
    const { container } = renderSection();

    expect(
      screen.getByText(/serie semanal de ingresos y gastos no disponible/i),
    ).toBeTruthy();
    expect(container.querySelectorAll('[data-part="driver-bar"]')).toHaveLength(0);
  });

  it("renders paired income and expense bars only when real weekly driver data exists", () => {
    const { container } = renderSection({ cashFlowDrivers: availableDrivers() });

    const bars = container.querySelectorAll('[data-part="driver-bar"]');
    expect(bars).toHaveLength(8);
    expect(
      container.querySelectorAll('[data-driver-kind="income"]'),
    ).toHaveLength(4);
    expect(
      container.querySelectorAll('[data-driver-kind="expense"]'),
    ).toHaveLength(4);
    expect(
      screen.queryByText(/serie semanal de ingresos y gastos no disponible/i),
    ).toBeNull();
  });
});

describe("ProjectionSection honest scenario cash-flow fields (S5, S15-S16)", () => {
  it("shows unavailable income, expense and flow text rather than zeros or invented values", () => {
    renderSection();

    for (const name of [/óptimo/i, /medio/i, /malo/i]) {
      const card = screen.getByRole("article", { name });
      expect(card.textContent).toContain("Ingresos proyectados: No disponible");
      expect(card.textContent).toContain("Gastos proyectados: No disponible");
      expect(card.textContent).toContain("Flujo: No disponible");
      expect(card.textContent).not.toContain("+0");
      expect(card.textContent).not.toMatch(/Ingresos proyectados: 0/);
      expect(card.textContent).not.toMatch(/Gastos proyectados: 0/);
    }
  });

  it("renders real projected income and expense values when the input model truthfully provides them", () => {
    const truthful = scenario("optimal", "p90", 4300, 6.8966, {
      projectedIncome: "9300.00",
      projectedExpense: "6100.00",
      cashFlowProjectionAvailability: "available",
    });
    renderSection({
      scenarios: availableScenarios([
        truthful,
        scenario("medium", "p50", 4200, -3.4483),
        scenario("bad", "p20", 4100, -10.3448),
      ]),
    });

    const optimal = screen.getByRole("article", { name: /óptimo/i });
    expect(optimal.textContent).toContain(
      `Ingresos proyectados: ${money("9300.00")}`,
    );
    expect(optimal.textContent).toContain(
      `Gastos proyectados: ${money("6100.00")}`,
    );
    expect(optimal.textContent).toContain(`Flujo: +${money("3200.00")}`);
    const medium = screen.getByRole("article", { name: /medio/i });
    expect(medium.textContent).toContain("Ingresos proyectados: No disponible");
  });
});

describe("ProjectionSection desktop probes and tooltips (S6)", () => {
  it("exposes focusable projection probes with aria-labels and shows the tooltip on keyboard focus", () => {
    const { container } = renderSection();

    const probes = Array.from(
      container.querySelectorAll<HTMLElement>('[data-part="projection-probe"]'),
    );
    // One current-balance probe plus three representative probes for each
    // of the three scenario series.
    expect(probes).toHaveLength(10);
    for (const probe of probes) {
      expect(probe.tabIndex).toBe(0);
      expect(probe.getAttribute("tabindex")).toBe("0");
      expect(probe.getAttribute("aria-label")).toBeTruthy();
    }

    const finalOptimal = probes.find((probe) =>
      probe.getAttribute("aria-label")?.includes("escenario óptimo"),
    );
    expect(finalOptimal).toBeTruthy();
    const tooltip = container.querySelector('[data-part="projection-tooltip"]');
    expect(tooltip).toBeTruthy();
    expect(tooltip).toHaveProperty("hidden", true);

    fireEvent.focus(finalOptimal!);

    expect(tooltip).toHaveProperty("hidden", false);
    expect(tooltip!.textContent).toContain("escenario óptimo");
    expect(tooltip!.textContent).toContain("p90");
  });

  it("shows the tooltip on desktop pointer entry and hides it when the pointer leaves", () => {
    const { container } = renderSection();

    const probe = container.querySelector<HTMLElement>(
      '[data-part="projection-probe"]',
    );
    const tooltip = container.querySelector('[data-part="projection-tooltip"]');
    expect(probe).toBeTruthy();
    expect(tooltip).toBeTruthy();

    fireEvent.pointerEnter(probe!);
    expect(tooltip).toHaveProperty("hidden", false);
    fireEvent.pointerLeave(probe!);
    expect(tooltip).toHaveProperty("hidden", true);
  });
});

describe("ProjectionSection compact mobile rendering (S7)", () => {
  it("uses the compact no-horizontal-scroll chart variant at a 390px viewport", () => {
    const { container } = renderSection(
      { cashFlowDrivers: availableDrivers() },
      390,
    );

    const mobile = container.querySelector('[data-chart-variant="mobile"]');
    expect(mobile).toBeTruthy();
    expect(container.querySelector('[data-chart-variant="desktop"]')).toBeNull();
    expect(container.querySelector('[data-part="chart-scroll"]')).toBeNull();
    expect(mobile!.textContent).toContain("Versión compacta sin scroll horizontal.");
    expect(mobile!.textContent).toContain("Ingresos vs. gastos semanales");
  });
});

describe("ProjectionSection responsive scenario strip (T8, S11)", () => {
  it("keeps the three scenario cards side by side at the exact tablet boundary of 621px", () => {
    const { container } = renderSection({}, 621);

    expect(
      container
        .querySelector('[data-part="scenario-strip"]')
        ?.getAttribute("data-layout"),
    ).toBe("three-column");
  });

  it("stacks the scenario cards in one column at the exact mobile boundary of 620px", () => {
    const { container } = renderSection({}, 620);

    expect(
      container
        .querySelector('[data-part="scenario-strip"]')
        ?.getAttribute("data-layout"),
    ).toBe("single-column");
  });
});

describe("ProjectionSection lifecycle and insufficient branches (S15-S16)", () => {
  it("renders the loading branch without chart or fabricated figures", () => {
    const { container } = renderSection({ lifecycle: "loading" });

    expect(screen.getByRole("status")).toBeTruthy();
    expect(screen.getByText(/cargando proyección/i)).toBeTruthy();
    expect(container.querySelector('[data-chart-variant]')).toBeNull();
  });

  it("renders the error branch with the supplied error detail", () => {
    renderSection({ lifecycle: "error", error: "forecast endpoint failed" });

    expect(screen.getByRole("alert").textContent).toContain(
      "forecast endpoint failed",
    );
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("renders the empty branch without chart or scenario cards", () => {
    const { container } = renderSection({ lifecycle: "empty" });

    expect(screen.getByText(/no hay movimientos suficientes/i)).toBeTruthy();
    expect(container.querySelector('[data-chart-variant]')).toBeNull();
    expect(screen.queryByLabelText(/proyección de ingresos y gastos/i)).toBeNull();
  });

  it("renders an explicit insufficient state instead of partial scenario series when scenarios are unavailable", () => {
    const { container } = renderSection({
      scenarios: {
        availability: "insufficient",
        reason: "missing_forecast",
        items: [],
      },
    });

    expect(screen.getByText(/proyección de saldo no disponible/i)).toBeTruthy();
    expect(container.querySelectorAll('[data-part="scenario-series"]')).toHaveLength(0);
    expect(screen.queryByLabelText(/proyección de ingresos y gastos/i)).toBeNull();
  });

  it("keeps truthful weekly driver bars visible when only the scenario projection is insufficient", () => {
    const { container } = renderSection({
      cashFlowDrivers: availableDrivers(),
      scenarios: {
        availability: "insufficient",
        reason: "missing_forecast",
        items: [],
      },
    });

    expect(screen.getByText(/proyección de saldo no disponible/i)).toBeTruthy();
    expect(container.querySelectorAll('[data-part="scenario-series"]')).toHaveLength(0);
    expect(container.querySelectorAll('[data-part="driver-bar"]')).toHaveLength(8);
  });

  it("treats an available payload with fewer than three scenarios as insufficient rather than rendering partial certainty", () => {
    const { container } = renderSection({
      scenarios: availableScenarios([
        scenario("optimal", "p90", 4300, 6.8966),
        scenario("medium", "p50", 4200, -3.4483),
      ]),
    });

    expect(screen.getByText(/proyección de saldo no disponible/i)).toBeTruthy();
    expect(container.querySelectorAll('[data-part="scenario-series"]')).toHaveLength(0);
    expect(screen.queryAllByRole("article")).toHaveLength(0);
  });
});

describe("ProjectionSection localization contract", () => {
  it("honours copy overrides supplied by the integration", () => {
    renderSection({
      copy: {
        title: "Custom projection title",
        insufficientDrivers: "Custom unavailable weekly series",
      },
    });

    expect(
      screen.getByRole("heading", { name: "Custom projection title" }),
    ).toBeTruthy();
    expect(screen.getByText("Custom unavailable weekly series")).toBeTruthy();
  });
});
