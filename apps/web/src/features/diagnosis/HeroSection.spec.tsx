// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ThemeModeProvider } from "../../theme-mode";
import { HeroSection, type HeroSectionProps } from "./HeroSection";
import type { DiagnosisScore } from "./model";

/**
 * financial-diagnosis T3 (S1, S2) — editorial hero: circular SVG score
 * with accessible text, qualitative scale with the active band marked,
 * monthly facts when available, honest insufficient/partial states and
 * the PEN/USD control that never consolidates.
 */

function completeScore(overrides: Partial<DiagnosisScore> = {}): DiagnosisScore {
  return {
    value: 78,
    band: "good",
    availability: "complete",
    coveredWeight: 100,
    missingIndicators: [],
    ...overrides,
  };
}

function props(overrides: Partial<HeroSectionProps> = {}): HeroSectionProps {
  return {
    score: completeScore(),
    currency: "PEN",
    currencies: ["PEN", "USD"],
    onCurrencyChange: vi.fn(),
    facts: { income: "8900.00", essential: "3050.00", variable: "3400.00" },
    locale: "es",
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

function renderHero(
  overrides: Partial<HeroSectionProps> = {},
  viewportWidth = 1280,
) {
  mockViewportWidth(viewportWidth);
  const given = props(overrides);
  const result = render(
    <ThemeModeProvider>
      <HeroSection {...given} />
    </ThemeModeProvider>,
  );
  return { ...result, given };
}

afterEach(cleanup);

describe("HeroSection (financial-diagnosis T3, S1)", () => {
  it("renders the editorial headline and lede of the active band from copy", () => {
    renderHero();

    // The default fixture is a good-band score (78): the narrative is
    // the honest good-band copy, never the static artboard example.
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Tu salud financiera es buena, con margen para seguir mejorando",
      }),
    ).toBeTruthy();
    expect(
      screen.getByText(/el índice general se ubica en la banda buena/i),
    ).toBeTruthy();
  });

  it("renders the circular score as an accessible img with the value text", () => {
    renderHero();

    const img = screen.getByRole("img", {
      name: /índice de salud financiera/i,
    });
    expect(img).toBeTruthy();
    // The numeric value and the "de 100" total are present as text.
    expect(screen.getByText("78")).toBeTruthy();
    expect(screen.getByText("de 100")).toBeTruthy();
    // The caption note is the exact artboard sentence (S1).
    expect(
      screen.getByText(
        "Evaluación ponderada de liquidez, deuda, ahorro y disciplina presupuestal.",
      ),
    ).toBeTruthy();
  });

  it("marks only the active qualitative band of the scale", () => {
    renderHero();

    const scale = screen.getByLabelText(/escala cualitativa/i);
    expect(scale).toBeTruthy();
    const active = scale.querySelector("[aria-current]");
    expect(active).toBeTruthy();
    expect(active!.textContent).toMatch(/70–84/);
    expect(active!.textContent).toMatch(/bueno/i);
    // The other three pills render without the current marker.
    expect(scale.querySelectorAll("[aria-current]")).toHaveLength(1);
    expect(scale.textContent).toContain("0–49");
    expect(scale.textContent).toContain("50–69");
    expect(scale.textContent).toContain("85+");
  });

  it("follows the score band: a fragile score marks the fragile pill", () => {
    renderHero({ score: completeScore({ value: 55, band: "fragile" }) });

    const scale = screen.getByLabelText(/escala cualitativa/i);
    const active = scale.querySelector("[aria-current]");
    expect(active!.textContent).toMatch(/50–69/);
  });
});

describe("HeroSection diagnosis-aware narrative (remediation, S1/S15)", () => {
  it("never renders the static artboard example narrative in any state", () => {
    const scores: DiagnosisScore[] = [
      completeScore(),
      completeScore({ value: 30, band: "risk" }),
      completeScore({ value: 55, band: "fragile" }),
      completeScore({ value: 92, band: "solid" }),
      {
        value: null,
        band: null,
        availability: "insufficient",
        coveredWeight: 20,
        missingIndicators: ["netFlow"],
      },
    ];
    for (const score of scores) {
      const { unmount } = renderHero({ score });
      expect(screen.queryByText(/freelance/i)).toBeNull();
      expect(
        screen.queryByText(/el índice general es bueno/i),
      ).toBeNull();
      unmount();
    }
  });

  it("narrates the risk band honestly instead of a positive diagnosis", () => {
    renderHero({ score: completeScore({ value: 30, band: "risk" }) });

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Tu salud financiera está en riesgo y pide acción inmediata",
      }),
    ).toBeTruthy();
    expect(
      screen.getByText(/el índice general se ubica en la banda de riesgo/i),
    ).toBeTruthy();
    // No band-positive copy leaks into a risk diagnosis.
    expect(
      screen.queryByText(/margen para seguir mejorando/i),
    ).toBeNull();
  });

  it("narrates the fragile band with its own copy", () => {
    renderHero({ score: completeScore({ value: 55, band: "fragile" }) });

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Tu salud financiera es frágil: hay una base, pero también brechas",
      }),
    ).toBeTruthy();
    expect(
      screen.getByText(/el índice general se ubica en la banda frágil/i),
    ).toBeTruthy();
  });

  it("narrates the solid band with its own copy", () => {
    renderHero({ score: completeScore({ value: 92, band: "solid" }) });

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Tu salud financiera es sólida",
      }),
    ).toBeTruthy();
    expect(
      screen.getByText(/el índice general se ubica en la banda sólida/i),
    ).toBeTruthy();
  });

  it("renders a neutral data-insufficient narrative when the score cannot be computed", () => {
    renderHero({
      score: {
        value: null,
        band: null,
        availability: "insufficient",
        coveredWeight: 20,
        missingIndicators: ["netFlow", "debt"],
      },
    });

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Todavía no hay datos suficientes para diagnosticar tu salud financiera",
      }),
    ).toBeTruthy();
    expect(screen.getByText(/sin inventar cifras/i)).toBeTruthy();
    // Never a fabricated positive or band narrative in this state.
    expect(screen.queryByText(/margen para seguir mejorando/i)).toBeNull();
    expect(screen.queryByText(/es sólida/i)).toBeNull();
  });

  it("keeps narrating the band when the score is partial but available", () => {
    renderHero({
      score: completeScore({
        availability: "partial",
        coveredWeight: 85,
        missingIndicators: ["budgetDiscipline"],
      }),
    });

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Tu salud financiera es buena, con margen para seguir mejorando",
      }),
    ).toBeTruthy();
  });
});

describe("HeroSection currency control (S2)", () => {
  it("renders segmented control semantics for two currencies", () => {
    renderHero();

    const group = screen.getByRole("group", {
      name: /seleccionar moneda del diagnóstico/i,
    });
    expect(group).toBeTruthy();
    const pen = screen.getByRole("button", { name: "PEN" });
    const usd = screen.getByRole("button", { name: "USD" });
    expect(pen.getAttribute("aria-pressed")).toBe("true");
    expect(usd.getAttribute("aria-pressed")).toBe("false");
  });

  it("notifies the selected currency without consolidating", () => {
    const { given } = renderHero();

    fireEvent.click(screen.getByRole("button", { name: "USD" }));
    expect(given.onCurrencyChange).toHaveBeenCalledWith("USD");
    // The segregation note is always visible (S2, exact artboard text).
    expect(
      screen.getByText(/esta vista no consolida soles ni dólares/i),
    ).toBeTruthy();
    expect(screen.getByText(/Diagnóstico por moneda:/)).toBeTruthy();
  });

  it("preserves the existing single-currency selector behavior in Salud", () => {
    renderHero({ currencies: ["PEN"] });

    expect(screen.getByRole("group", { name: "Seleccionar moneda del diagnóstico" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "PEN" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("uses a combobox when three or more currencies exist", () => {
    renderHero({ currencies: ["PEN", "USD", "EUR"] });

    expect(
      screen.getByRole("combobox", {
        name: /seleccionar moneda del diagnóstico/i,
      }),
    ).toBeTruthy();
    // Segmented buttons are gone at 3+ currencies.
    expect(screen.queryByRole("button", { name: "USD" })).toBeNull();
  });
});

describe("HeroSection honest states (S15)", () => {
  it("renders the insufficient state without a fabricated number", () => {
    renderHero({
      score: {
        value: null,
        band: null,
        availability: "insufficient",
        coveredWeight: 20,
        missingIndicators: ["netFlow", "debt"],
      },
    });

    // The honest text appears in the visible caption and the svg desc.
    expect(screen.getAllByText(/datos insuficientes/i).length).toBeGreaterThan(0);
    // No pill is current and no zero score is fabricated.
    const scale = screen.getByLabelText(/escala cualitativa/i);
    expect(scale.querySelector("[aria-current]")).toBeNull();
    expect(screen.queryByText("0")).toBeNull();
  });

  it("labels a partial score as partial", () => {
    renderHero({
      score: completeScore({
        availability: "partial",
        coveredWeight: 85,
        missingIndicators: ["budgetDiscipline"],
      }),
    });

    expect(screen.getByText(/evaluación parcial/i)).toBeTruthy();
  });

  it("does not render the partial note for a complete score", () => {
    renderHero();

    expect(screen.queryByText(/evaluación parcial/i)).toBeNull();
  });
});

describe("HeroSection monthly facts (S1)", () => {
  it("renders income, essential and variable facts formatted in the locale", () => {
    renderHero();

    const facts = screen.getByLabelText(/contexto monetario/i);
    expect(facts).toBeTruthy();
    expect(facts.textContent).toContain("Ingresos");
    expect(facts.textContent).toContain("Gasto esencial");
    expect(facts.textContent).toContain("Gasto variable");
    const expectedIncome = new Intl.NumberFormat("es", {
      style: "currency",
      currency: "PEN",
    }).format(8900);
    expect(facts.textContent).toContain(expectedIncome);
  });

  it("omits facts that are unavailable instead of fabricating zeros", () => {
    renderHero({
      facts: { income: null, essential: "3050.00", variable: null },
    });

    const facts = screen.queryByLabelText(/contexto monetario/i);
    expect(facts).toBeTruthy();
    expect(facts!.textContent).not.toContain("Ingresos");
    expect(facts!.textContent).toContain("Gasto esencial");
    expect(facts!.textContent).not.toContain("Gasto variable");
  });

  it("omits the whole facts strip when nothing is available", () => {
    renderHero({ facts: { income: null, essential: null, variable: null } });

    expect(screen.queryByLabelText(/contexto monetario/i)).toBeNull();
  });
});

describe("HeroSection copy override", () => {
  it("honours copy supplied by the integration", () => {
    renderHero({
      copy: {
        narrative: {
          good: { headline: "Custom headline for testing" },
        },
      },
    });

    expect(
      screen.getByRole("heading", { level: 1, name: "Custom headline for testing" }),
    ).toBeTruthy();
  });
});

describe("HeroSection responsive breakpoints (financial-diagnosis T8, S11)", () => {
  function scoreSvg() {
    return screen.getByRole("img", { name: "Índice de salud financiera" });
  }

  function heroLayout(): string | null {
    return document
      .querySelector('[data-part="diagnosis-hero"]')
      ?.getAttribute("data-layout") ?? null;
  }

  it("uses the horizontal 126px score arrangement at the exact mobile boundary of 620px", () => {
    renderHero({}, 620);

    expect(heroLayout()).toBe("mobile");
    expect(scoreSvg().getAttribute("width")).toBe("126");
    expect(scoreSvg().getAttribute("height")).toBe("126");
  });

  it("uses the compact two-column hero with the lateral 190px score at the exact tablet boundary of 621px", () => {
    renderHero({}, 621);

    expect(heroLayout()).toBe("tablet");
    expect(scoreSvg().getAttribute("width")).toBe("190");
    expect(scoreSvg().getAttribute("height")).toBe("190");
  });

  it("keeps the tablet arrangement with the 190px score at the exact tablet upper boundary of 980px", () => {
    renderHero({}, 980);

    expect(heroLayout()).toBe("tablet");
    expect(scoreSvg().getAttribute("width")).toBe("190");
  });

  it("uses the full desktop arrangement with the 250px score at the exact desktop boundary of 981px", () => {
    renderHero({}, 981);

    expect(heroLayout()).toBe("desktop");
    expect(scoreSvg().getAttribute("width")).toBe("250");
    expect(scoreSvg().getAttribute("height")).toBe("250");
  });
});
