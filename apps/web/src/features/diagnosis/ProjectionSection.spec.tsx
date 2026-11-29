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
    cashFlowProjectionReason: "missing_projection_bands",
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

interface DriverWeekFixture {
  readonly from: string;
  readonly to: string;
  readonly isPartial: boolean;
  readonly income: string;
  readonly expense: string;
}

function driversFromWeeks(
  weeks: readonly DriverWeekFixture[],
): ProjectionCashFlowDriversInput {
  return {
    availability: "available",
    reason: null,
    income: weeks.map((week) => ({
      from: week.from,
      to: week.to,
      isPartial: week.isPartial,
      amount: week.income,
    })),
    expense: weeks.map((week) => ({
      from: week.from,
      to: week.to,
      isPartial: week.isPartial,
      amount: week.expense,
    })),
  };
}

function availableDrivers(): ProjectionCashFlowDriversInput {
  return driversFromWeeks([
    { from: "2026-11-02", to: "2026-11-08", isPartial: false, income: "2100.00", expense: "1500.00" },
    { from: "2026-11-09", to: "2026-11-15", isPartial: false, income: "2050.00", expense: "1510.00" },
    { from: "2026-11-16", to: "2026-11-22", isPartial: false, income: "2150.00", expense: "1550.00" },
    { from: "2026-11-23", to: "2026-11-29", isPartial: false, income: "2600.00", expense: "1900.00" },
  ]);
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

  it("refuses mismatched income/expense series instead of pairing wrong weeks", () => {
    const base = availableDrivers();
    if (base.availability !== "available") throw new Error("fixture");
    const mismatched: ProjectionCashFlowDriversInput = {
      ...base,
      expense: base.expense.map((week, index) =>
        index === 0 ? { ...week, from: "2026-11-03" } : week,
      ),
    };
    const { container } = renderSection({ cashFlowDrivers: mismatched });

    expect(container.querySelectorAll('[data-part="driver-bar"]')).toHaveLength(0);
    expect(
      screen.getByText(/serie semanal de ingresos y gastos no disponible/i),
    ).toBeTruthy();
  });

  it.each([
    [5, 10],
    [6, 12],
  ])("renders %i buckets exactly as carried (%i bars), never assuming a fixed count", (bucketCount, barCount) => {
    const weeks: DriverWeekFixture[] = Array.from(
      { length: bucketCount },
      (_, index) => ({
        from: `2026-11-${String(2 + index * 7).padStart(2, "0")}`,
        to: `2026-11-${String(8 + index * 7).padStart(2, "0")}`,
        isPartial: false,
        income: "100.00",
        expense: "50.00",
      }),
    );
    const { container } = renderSection({
      cashFlowDrivers: driversFromWeeks(weeks),
    });

    expect(
      container.querySelectorAll('[data-part="driver-bar"]'),
    ).toHaveLength(barCount);
  });
});

describe("ProjectionSection week labels and partial weeks (T12, S19)", () => {
  const formatRange = (from: string, to: string) => {
    const parse = (iso: string) => {
      const [year, month, day] = iso.split("-").map(Number);
      return new Date(year!, month! - 1, day);
    };
    return new Intl.DateTimeFormat("es", {
      day: "numeric",
      month: "short",
    }).formatRange(parse(from), parse(to));
  };

  it("formats week labels in frontend with Intl from the ISO bounds, never a serialized label", () => {
    renderSection({ cashFlowDrivers: availableDrivers() });

    const chart = screen.getByRole("img", {
      name: /ingresos y gastos semanales con proyección de saldo/i,
    });
    for (const [from, to] of [
      ["2026-11-02", "2026-11-08"],
      ["2026-11-09", "2026-11-15"],
      ["2026-11-16", "2026-11-22"],
      ["2026-11-23", "2026-11-29"],
    ] as const) {
      expect(chart.textContent).toContain(formatRange(from, to));
    }
    // The input carries no label at all: nothing like the old
    // placeholder week naming may appear.
    expect(chart.textContent).not.toMatch(/semana\s*\d/i);
  });

  it("marks partial weeks honestly: dimmed bars, data attribute and exact truncated range in the accessible label", () => {
    const drivers = driversFromWeeks([
      { from: "2026-11-01", to: "2026-11-01", isPartial: true, income: "300.00", expense: "100.00" },
      { from: "2026-11-02", to: "2026-11-08", isPartial: false, income: "2100.00", expense: "1500.00" },
      { from: "2026-11-09", to: "2026-11-15", isPartial: true, income: "2050.00", expense: "1510.00" },
    ]);
    const { container } = renderSection({ cashFlowDrivers: drivers });

    const partialBars = container.querySelectorAll(
      '[data-part="driver-bar"][data-partial="true"]',
    );
    // Two partial weeks × two kinds = four honestly marked bars.
    expect(partialBars).toHaveLength(4);
    const fullBars = container.querySelectorAll(
      '[data-part="driver-bar"][data-partial="false"]',
    );
    expect(fullBars).toHaveLength(2);

    // The accessible label carries the exact truncated ISO-derived
    // range, so a screen-reader user hears the real week bounds.
    const partialIncome = container.querySelector(
      '[data-driver-kind="income"][data-partial="true"]',
    );
    expect(partialIncome?.getAttribute("aria-label")).toContain(
      formatRange("2026-11-01", "2026-11-01"),
    );
    expect(partialIncome?.getAttribute("aria-label")).toContain(
      money("300.00"),
    );
  });

  it("marks partial weeks in the accessible bar text with an explicit partial-week tag, never opacity/color alone", () => {
    const { container } = renderSection({
      cashFlowDrivers: driversFromWeeks([
        { from: "2026-11-01", to: "2026-11-01", isPartial: true, income: "300.00", expense: "100.00" },
        { from: "2026-11-02", to: "2026-11-08", isPartial: false, income: "2100.00", expense: "1500.00" },
      ]),
    });

    const partialIncome = container.querySelector(
      '[data-driver-kind="income"][data-partial="true"]',
    );
    expect(partialIncome?.getAttribute("aria-label")).toContain(
      "semana parcial",
    );
    const partialExpense = container.querySelector(
      '[data-driver-kind="expense"][data-partial="true"]',
    );
    expect(partialExpense?.getAttribute("aria-label")).toContain(
      "semana parcial",
    );
    // Full weeks never carry the partial marking.
    for (const kind of ["income", "expense"]) {
      const fullBar = container.querySelector(
        `[data-driver-kind="${kind}"][data-partial="false"]`,
      );
      expect(fullBar?.getAttribute("aria-label")).not.toContain(
        "semana parcial",
      );
    }
  });

  it("passes the partial flag to the copy contract so integration can localize the marking", () => {
    const driverBarLabel = vi.fn(
      ({ weekLabel, kindLabel, amount }: {
        readonly weekLabel: string;
        readonly kindLabel: string;
        readonly amount: string;
        readonly isPartial: boolean;
      }) => `${weekLabel}: ${kindLabel} ${amount}`,
    );
    renderSection({
      cashFlowDrivers: driversFromWeeks([
        { from: "2026-11-01", to: "2026-11-01", isPartial: true, income: "300.00", expense: "100.00" },
        { from: "2026-11-02", to: "2026-11-08", isPartial: false, income: "2100.00", expense: "1500.00" },
      ]),
      copy: { driverBarLabel },
    });

    expect(driverBarLabel).toHaveBeenCalled();
    const partialFlags = driverBarLabel.mock.calls.map(
      (call) => (call[0] as { readonly isPartial: boolean }).isPartial,
    );
    expect(partialFlags).toContain(true);
    expect(partialFlags).toContain(false);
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
      cashFlowProjectionReason: null,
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

  it("renders a negative net flow signed and honest when the scenario expense exceeds the income (T21, S28)", () => {
    const bad = scenario("bad", "p20", 4100, -10.3448, {
      projectedIncome: "4000.00",
      projectedExpense: "4200.00",
      cashFlowProjectionAvailability: "available",
      cashFlowProjectionReason: null,
    });
    renderSection({
      scenarios: availableScenarios([
        scenario("optimal", "p90", 4300, 6.8966),
        scenario("medium", "p50", 4200, -3.4483),
        bad,
      ]),
    });

    const card = screen.getByRole("article", { name: /malo/i });
    // income − expense = 4000.00 − 4200.00 = exactly -200.00 with the
    // exact decimal subtraction — never a fabricated positive, never a
    // hidden zero, never a float artifact.
    expect(card.textContent).toContain(`Flujo: ${money("-200.00")}`);
    expect(card.textContent).not.toContain(`Flujo: +${money("-200.00")}`);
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

describe("ProjectionSection chart label spacing (T13, S4-S11)", () => {
  /**
   * L41: the axis-row label "Saldo actual" and the driver chart title
   * "Ingresos vs. gastos semanales" share horizontal space, so they must
   * be clearly separated vertically. Exact visual spacing is only fully
   * verifiable visually; these structural SVG assertions pin the layout
   * invariant: the driver title baseline sits at least 20px below the
   * axis-row baseline in every viewport (previously 7px desktop / 18px
   * mobile — glyph boxes overlapping or touching).
   */
  function labelSeparation(container: HTMLElement) {
    const svg = container.querySelector("[data-chart-variant]");
    expect(svg).toBeTruthy();
    const texts = Array.from(svg!.querySelectorAll("text"));
    const driverTitle = texts.find(
      (text) => text.textContent === "Ingresos vs. gastos semanales",
    );
    expect(driverTitle).toBeTruthy();
    const axisRowY = Math.max(
      ...texts
        .filter((text) => text.textContent === "Saldo actual")
        .map((text) => Number(text.getAttribute("y"))),
    );
    expect(Number.isFinite(axisRowY)).toBe(true);
    return Number(driverTitle!.getAttribute("y")) - axisRowY;
  }

  it("separates the driver chart title at least 20px below the axis-row 'Saldo actual' label on desktop", () => {
    const { container } = renderSection(
      { cashFlowDrivers: availableDrivers() },
      1280,
    );

    expect(container.querySelector('[data-chart-variant="desktop"]')).toBeTruthy();
    expect(labelSeparation(container)).toBeGreaterThanOrEqual(20);
  });

  it("separates the driver chart title at least 20px below the axis-row 'Saldo actual' label on mobile", () => {
    const { container } = renderSection(
      { cashFlowDrivers: availableDrivers() },
      390,
    );

    expect(container.querySelector('[data-chart-variant="mobile"]')).toBeTruthy();
    expect(labelSeparation(container)).toBeGreaterThanOrEqual(20);
  });

});

