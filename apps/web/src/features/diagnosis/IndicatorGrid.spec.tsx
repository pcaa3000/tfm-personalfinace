// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ThemeModeProvider } from "../../theme-mode";
import { IndicatorGrid, type IndicatorGridProps } from "./IndicatorGrid";
import type { DiagnosisIndicator, DiagnosisIndicatorKey } from "./model";

/**
 * financial-diagnosis T4 (S3) — exactly six indicator cards driven by
 * the view model: title, localized status pill, truthfully formatted
 * value or honest insufficient state, progressbar semantics and an
 * explanatory note. Unknown inputs never render as fabricated zeros.
 */

function available(
  key: DiagnosisIndicatorKey,
  overrides: Partial<DiagnosisIndicator> = {},
): DiagnosisIndicator {
  return {
    key,
    weight: 15,
    availability: "available",
    score: 76,
    value: "2450.00",
    unit: "currency",
    state: "warn",
    reason: null,
    evidence: {},
    ...overrides,
  };
}

function insufficient(key: DiagnosisIndicatorKey, reason = "missing"): DiagnosisIndicator {
  return {
    key,
    weight: 15,
    availability: "insufficient",
    score: null,
    value: null,
    unit: "none",
    state: "unknown",
    reason,
    evidence: {},
  };
}

function indicators(
  overrides: Partial<Record<DiagnosisIndicatorKey, DiagnosisIndicator>> = {},
): IndicatorGridProps["indicators"] {
  return {
    netFlow: available("netFlow", { state: "ok", score: 100 }),
    liquidity: available("liquidity", {
      value: "1.80",
      unit: "months",
      score: 60,
      state: "warn",
    }),
    variableExpenses: available("variableExpenses", {
      value: "24.00",
      unit: "percent",
      score: 82,
      state: "bad",
    }),
    debt: available("debt", {
      value: "22.00",
      unit: "percent",
      score: 78,
      state: "ok",
    }),
    savingsRate: available("savingsRate", {
      value: "18.00",
      unit: "percent",
      score: 90,
      state: "ok",
    }),
    budgetDiscipline: insufficient("budgetDiscipline", "budget_data_unavailable"),
    ...overrides,
  };
}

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

function renderGrid(
  overrides: Partial<IndicatorGridProps> = {},
  viewportWidth = 1280,
) {
  mockViewportWidth(viewportWidth);
  const given: IndicatorGridProps = {
    indicators: indicators(),
    currency: "PEN",
    locale: "es",
    ...overrides,
  };
  const result = render(
    <ThemeModeProvider>
      <IndicatorGrid {...given} />
    </ThemeModeProvider>,
  );
  return { ...result, given };
}

afterEach(cleanup);

describe("IndicatorGrid structure (financial-diagnosis T4, S3)", () => {
  it("renders exactly six indicator cards in model order", () => {
    renderGrid();

    const grid = screen.getByLabelText(/indicadores de salud financiera/i);
    const cards = within(grid).getAllByRole("article");
    expect(cards).toHaveLength(6);
    const titles = cards.map((card) =>
      within(card).getByRole("heading").textContent,
    );
    expect(titles).toEqual([
      "Flujo neto",
      "Liquidez",
      "Gastos variables",
      "Endeudamiento",
      "Tasa de ahorro",
      "Presupuesto cumplido",
    ]);
  });

  it("renders the explanatory note of each indicator", () => {
    renderGrid();

    expect(screen.getByText(/superávit o déficit del mes/i)).toBeTruthy();
    expect(screen.getByText(/meta mínima: 3 meses/i)).toBeTruthy();
  });
});

describe("IndicatorGrid values and states (S3, S15)", () => {
  it("formats currency values in the locale and currency", () => {
    renderGrid();

    const netFlow = screen.getByRole("article", { name: /flujo neto/i });
    const expected = new Intl.NumberFormat("es", {
      style: "currency",
      currency: "PEN",
    }).format(2450);
    expect(netFlow.textContent).toContain(expected);
  });

  it("formats percent and months values with unit semantics", () => {
    renderGrid();

    const debt = screen.getByRole("article", { name: /endeudamiento/i });
    expect(debt.textContent).toMatch(/22/);
    expect(debt.textContent).toMatch(/%/);
    const liquidity = screen.getByRole("article", { name: /liquidez/i });
    expect(liquidity.textContent).toMatch(/mes/);
  });

  it("renders the localized status label supplied through copy", () => {
    renderGrid();

    const netFlow = screen.getByRole("article", { name: /flujo neto/i });
    expect(netFlow.textContent).toContain("Sano");
    const variable = screen.getByRole("article", {
      name: /gastos variables/i,
    });
    expect(variable.textContent).toContain("Alto");
  });

  it("honours copy overrides for status labels", () => {
    renderGrid({ copy: { statusLabels: { ok: "Custom OK" } } });

    const netFlow = screen.getByRole("article", { name: /flujo neto/i });
    expect(netFlow.textContent).toContain("Custom OK");
  });

  it("never fabricates a zero value for an insufficient indicator", () => {
    renderGrid();

    const budget = screen.getByRole("article", {
      name: /presupuesto cumplido/i,
    });
    expect(budget.textContent).toMatch(/sin datos/i);
    // No "0%" / "0,00" style fabricated figure inside the value area.
    expect(budget.textContent).not.toMatch(/0[.,]0/);
    expect(within(budget).queryByText(/^0/)).toBeNull();
  });
});

describe("IndicatorGrid progressbar semantics (S3)", () => {
  it("exposes one accessible progressbar per card with the score value", () => {
    renderGrid();

    const meters = screen.getAllByRole("progressbar");
    expect(meters).toHaveLength(6);
    const netFlowMeter = screen.getByRole("progressbar", {
      name: /flujo neto/i,
    });
    expect(netFlowMeter.getAttribute("aria-valuemin")).toBe("0");
    expect(netFlowMeter.getAttribute("aria-valuemax")).toBe("100");
    expect(netFlowMeter.getAttribute("aria-valuenow")).toBe("100");
    const liquidityMeter = screen.getByRole("progressbar", {
      name: /liquidez/i,
    });
    expect(liquidityMeter.getAttribute("aria-valuenow")).toBe("60");
  });

  it("leaves the meter indeterminate for insufficient indicators", () => {
    renderGrid();

    const budgetMeter = screen.getByRole("progressbar", {
      name: /presupuesto cumplido/i,
    });
    expect(budgetMeter.getAttribute("aria-valuenow")).toBeNull();
    expect(budgetMeter.getAttribute("aria-valuemin")).toBe("0");
    expect(budgetMeter.getAttribute("aria-valuemax")).toBe("100");
  });
});

describe("IndicatorGrid responsive columns (financial-diagnosis T8, S11)", () => {
  it("uses three columns at the exact tablet lower boundary of 621px", () => {
    const { container } = renderGrid({}, 621);

    expect(
      container
        .querySelector('[data-part="indicator-grid"]')
        ?.getAttribute("data-layout"),
    ).toBe("three-column");
  });

  it("keeps two columns at the exact mobile upper boundary of 620px", () => {
    const { container } = renderGrid({}, 620);

    expect(
      container
        .querySelector('[data-part="indicator-grid"]')
        ?.getAttribute("data-layout"),
    ).toBe("two-column");
  });
});
