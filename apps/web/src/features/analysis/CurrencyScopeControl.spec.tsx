// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ThemeModeProvider } from "../../theme-mode";
import { CurrencyScopeControl } from "./CurrencyScopeControl";

function renderControl(overrides: Partial<Parameters<typeof CurrencyScopeControl>[0]> = {}) {
  const props = {
    currency: "PEN",
    currencies: ["PEN", "USD"],
    defaultCurrency: "PEN",
    presentation: "analysis-scope" as const,
    label: "Seleccionar moneda del panel",
    onCurrencyChange: vi.fn(),
    ...overrides,
  };
  render(
    <ThemeModeProvider>
      <CurrencyScopeControl {...props} />
    </ThemeModeProvider>,
  );
  return props;
}

afterEach(cleanup);

describe("CurrencyScopeControl (panel-summary T7, S15)", () => {
  it("renders a non-interactive visible scope for one currency", () => {
    renderControl({ currencies: ["PEN"] });

    expect(screen.getByText("PEN")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Seleccionar moneda del panel" })).toBeNull();
    expect(screen.queryByRole("combobox", { name: "Seleccionar moneda del panel" })).toBeNull();
    expect(screen.queryByRole("button", { name: "PEN" })).toBeNull();
  });

  it("uses segmented semantics for exactly two currencies and notifies the selection", () => {
    const props = renderControl();

    const group = screen.getByRole("group", { name: "Seleccionar moneda del panel" });
    expect(group).toBeTruthy();
    expect(screen.getByRole("button", { name: "PEN" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "USD" }).getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(screen.getByRole("button", { name: "USD" }));
    expect(props.onCurrencyChange).toHaveBeenCalledWith("USD");
  });

  it("uses a combobox for three or more currencies", () => {
    renderControl({ currencies: ["PEN", "USD", "EUR"] });

    expect(screen.getByRole("combobox", { name: "Seleccionar moneda del panel" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "USD" })).toBeNull();
  });

  it("orders the default currency first and exposes localized names plus the default marker in the menu", () => {
    renderControl({
      currencies: ["EUR", "USD", "PEN"],
      currencyNames: { PEN: "Sol peruano", USD: "Dólar estadounidense", EUR: "Euro" },
      defaultBadge: "predeterminada",
    });

    fireEvent.mouseDown(screen.getByRole("combobox", { name: "Seleccionar moneda del panel" }));

    const options = screen.getAllByRole("option");
    expect(options[0]?.textContent).toContain("PEN");
    expect(options[0]?.textContent).toContain("Sol peruano");
    expect(options[0]?.textContent).toContain("predeterminada");
    expect(options[1]?.textContent).toContain("EUR");
    expect(options[2]?.textContent).toContain("USD");
  });

  it("preserves the legacy selector behavior unless analysis-scope presentation is requested", () => {
    renderControl({
      currencies: ["PEN"],
      presentation: undefined,
    });

    expect(screen.getByRole("group", { name: "Seleccionar moneda del panel" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "PEN" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("keeps the source currency order in legacy selector presentation", () => {
    renderControl({
      currencies: ["USD", "PEN"],
      presentation: undefined,
    });

    const buttons = screen.getAllByRole("button");
    expect(buttons.map((button) => button.textContent)).toEqual(["USD", "PEN"]);
  });
});
