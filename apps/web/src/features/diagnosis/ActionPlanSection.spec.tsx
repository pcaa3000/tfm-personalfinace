// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ThemeModeProvider } from "../../theme-mode";
import type {
  ActionPlanAction,
  ActionPlanSectionProps,
} from "./ActionPlanSection";
import { ActionPlanSection } from "./ActionPlanSection";

/**
 * financial-diagnosis T18 (S10, S14, S25) — the action-plan panel renders
 * only evidence-backed, object-specific savings actions in the exact order
 * derived by the model. It never reorders them through a fixed catalog and
 * never fabricates generic advice when the model is empty. Monetary amounts
 * are model decimal strings formatted only for display.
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

function debtAction(overrides: Partial<ActionPlanAction> = {}): ActionPlanAction {
  return {
    id: "debt-interest:debt-1",
    kind: "debt_interest",
    objectKind: "debt",
    objectLabel: "Préstamo personal",
    horizon: "this_month",
    monthlySavings: "4.00",
    referenceId: "debt-1",
    evidence: {
      type: "debt_interest",
      debtId: "debt-1",
      debtName: "Préstamo personal",
      paymentAmount: "200.00",
      annualRatePercent: "24.00",
      monthlyInterestAvoided: "4.00",
    },
    ...overrides,
  } as ActionPlanAction;
}

function avoidableAction(
  overrides: Partial<ActionPlanAction> = {},
): ActionPlanAction {
  return {
    id: "avoidable-expense:merchant:cafe",
    kind: "avoidable_expense",
    objectKind: "merchant",
    objectLabel: "Café Central",
    horizon: "this_month",
    monthlySavings: "250.00",
    referenceId: "cafe",
    evidence: {
      type: "avoidable_expense",
      groupKind: "merchant",
      key: "cafe",
      label: "Café Central",
      detectors: ["ant"],
      operationCount: 8,
      total: "250.00",
      period: { from: "2026-11-01", to: "2026-11-30" },
      basis: "monthly_report_window",
    },
    ...overrides,
  } as ActionPlanAction;
}

function recurringAction(
  overrides: Partial<ActionPlanAction> = {},
): ActionPlanAction {
  return {
    id: "recurring-fixed-charge:merchant:disney",
    kind: "recurring_fixed_charge",
    objectKind: "merchant",
    objectLabel: "Disney+",
    horizon: "this_week",
    monthlySavings: "35.90",
    referenceId: "disney",
    evidence: {
      type: "recurring_fixed_charge",
      groupKind: "merchant",
      key: "disney",
      label: "Disney+",
      cadence: "monthly",
      typicalAmount: "35.90",
      occurrences: 6,
      avoidableTotal: "35.90",
      avoidableDetectors: ["monthly_recurring"],
      basis: "fixed_cadence_monthly_normalization",
    },
    ...overrides,
  } as ActionPlanAction;
}

function ratioAction(overrides: Partial<ActionPlanAction> = {}): ActionPlanAction {
  return {
    id: "restaurant-delivery-ratio",
    kind: "restaurant_delivery_ratio",
    objectKind: "concept",
    objectLabel: "Restaurantes + Delivery",
    horizon: "this_month",
    monthlySavings: "166.67",
    referenceId: "restaurant_delivery_income_ratio",
    evidence: {
      type: "restaurant_delivery_ratio",
      period: { from: "2025-12-01", to: "2026-11-30" },
      thresholdPercent: "10.00",
      income: "50000.00",
      combinedTotal: "7000.00",
      ratioPercent: "14.00",
      lookbackMonths: 12,
    },
    ...overrides,
  } as ActionPlanAction;
}

function actionPlanProps(
  overrides: Partial<ActionPlanSectionProps> = {},
): ActionPlanSectionProps {
  return {
    actions: [avoidableAction(), debtAction()],
    currency: "PEN",
    locale: "es",
    ...overrides,
  };
}

function renderActionPlan(
  overrides: Partial<ActionPlanSectionProps> = {},
  viewportWidth = 1280,
) {
  mockViewportWidth(viewportWidth);
  return render(
    <ThemeModeProvider>
      <ActionPlanSection {...actionPlanProps(overrides)} />
    </ThemeModeProvider>,
  );
}

function money(decimal: string): string {
  return new Intl.NumberFormat("es", {
    style: "currency",
    currency: "PEN",
  }).format(Number(decimal));
}

function planItems() {
  return screen.getAllByRole("listitem");
}

afterEach(cleanup);

describe("ActionPlanSection panel semantics (T18, S10/S25)", () => {
  it("renders the full-width panel heading, exact artboard hint and step count", () => {
    renderActionPlan();

    expect(
      screen.getByRole("heading", { name: "Plan de acción secuenciado" }),
    ).toBeTruthy();
    expect(
      screen.getByText("Ordenado para proteger liquidez antes de optimizar"),
    ).toBeTruthy();
    expect(screen.getByText("2 pasos")).toBeTruthy();
  });

  it("preserves the model priority order instead of reordering through a fixed catalog", () => {
    const input = [debtAction(), avoidableAction(), recurringAction()];
    const { container } = renderActionPlan({ actions: input });

    expect(
      planItems().map((item) => item.getAttribute("data-action-id")),
    ).toEqual([
      "debt-interest:debt-1",
      "avoidable-expense:merchant:cafe",
      "recurring-fixed-charge:merchant:disney",
    ]);
    expect(
      container.querySelectorAll('[data-part="action-plan-step"]'),
    ).toHaveLength(3);
    expect(input.map((item) => item.id)).toEqual([
      "debt-interest:debt-1",
      "avoidable-expense:merchant:cafe",
      "recurring-fixed-charge:merchant:disney",
    ]);
  });

  it("shows a visible sequence number for every rendered step", () => {
    const { container } = renderActionPlan({
      actions: [avoidableAction(), debtAction(), recurringAction()],
    });

    const numbers = Array.from(
      container.querySelectorAll('[data-part="step-number"]'),
      (node) => node.textContent,
    );
    expect(numbers).toEqual(["1", "2", "3"]);
  });

  it("renders object-specific debt and avoidable actions with monthly monetary impact and evidence", () => {
    renderActionPlan();

    const avoidable = planItems()[0]!;
    const debt = planItems()[1]!;
    expect(avoidable.textContent).toContain("Reducir gasto en Café Central");
    expect(avoidable.textContent).toContain(
      `Ahorro estimado · ${money("250.00")}/mes`,
    );
    expect(avoidable.textContent).toContain(money("250.00"));
    expect(avoidable.textContent).toContain("8 cargos discrecionales");
    expect(debt.textContent).toContain(
      `Adelantar ${money("200.00")} a Préstamo personal`,
    );
    expect(debt.textContent).toContain(
      `Intereses evitados · ${money("4.00")} este mes`,
    );
    expect(debt.textContent).toContain("tasa anual declarada del 24%");
  });

  it("renders recurring fixed charges as review/cancel/renegotiate actions without claiming non-use", () => {
    renderActionPlan({ actions: [recurringAction()] });

    const item = planItems()[0]!;
    expect(item.textContent).toContain("Revisar o cancelar Disney+");
    expect(item.textContent).toContain("cadencia mensual");
    expect(item.textContent).toContain("revisa, cancela o renegocia");
    expect(item.textContent).not.toMatch(/no usado|sin uso|unused/i);
  });

  it("renders the restaurant+delivery ratio action with its exact object, threshold and monthly reduction evidence", () => {
    renderActionPlan({ actions: [ratioAction()] });

    const item = planItems()[0]!;
    expect(item.textContent).toContain(
      "Reducir Restaurantes + Delivery hasta el 10% del ingreso",
    );
    expect(item.textContent).toContain(`Ahorro estimado · ${money("166.67")}/mes`);
    expect(item.textContent).toContain(money("7000.00"));
    expect(item.textContent).toContain(money("50000.00"));
    expect(item.textContent).toContain("14%");
    expect(item.textContent).toContain("12 meses");
  });
});

describe("ActionPlanSection action controls (T18, S10)", () => {
  it("exposes an accessible button per step and calls the typed callback with the model action", () => {
    const onAction = vi.fn();
    renderActionPlan({ actions: [avoidableAction()], onAction });

    fireEvent.click(screen.getByRole("button", { name: "Revisar gastos" }));

    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onAction).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "avoidable-expense:merchant:cafe",
        objectLabel: "Café Central",
      }),
    );
  });

  it("renders an integration-supplied href as a link instead of hardcoding navigation", () => {
    renderActionPlan({
      actions: [avoidableAction({ href: "#/reports" })],
    });

    const link = screen.getByRole("link", { name: "Revisar gastos" });
    expect(link.getAttribute("href")).toBe("#/reports");
  });

  it("does not fabricate a navigation href when integration supplies none", () => {
    renderActionPlan({ actions: [avoidableAction()] });

    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByRole("button", { name: "Revisar gastos" })).toBeTruthy();
  });
});

describe("ActionPlanSection honest empty state (T18, S15/S25)", () => {
  it("renders no fabricated or generic steps when the derived action list is empty", () => {
    const { container } = renderActionPlan({ actions: [] });

    expect(screen.getByText(/sin plan de acción disponible/i)).toBeTruthy();
    expect(screen.getByText(/sin consejos genéricos/i)).toBeTruthy();
    expect(
      container.querySelectorAll('[data-part="action-plan-step"]'),
    ).toHaveLength(0);
    expect(screen.queryByText(/gasta menos/i)).toBeNull();
    expect(screen.queryByText(/aumentar la tasa de ahorro/i)).toBeNull();
    expect(screen.getByText("0 pasos")).toBeTruthy();
  });

  it("treats an unavailable action list as the same honest empty state", () => {
    const { container } = renderActionPlan({ actions: null });

    expect(screen.getByText(/sin plan de acción disponible/i)).toBeTruthy();
    expect(
      container.querySelectorAll('[data-part="action-plan-step"]'),
    ).toHaveLength(0);
  });
});

describe("ActionPlanSection responsive presentation (T18, S10/S11)", () => {
  it("uses a multi-column card layout on wide viewports", () => {
    const { container } = renderActionPlan({}, 1280);

    expect(
      container
        .querySelector('[data-part="action-plan-list"]')
        ?.getAttribute("data-layout"),
    ).toBe("multi-column");
  });

  it("uses a one-column layout on mobile viewports", () => {
    const { container } = renderActionPlan({}, 400);

    expect(
      container
        .querySelector('[data-part="action-plan-list"]')
        ?.getAttribute("data-layout"),
    ).toBe("single-column");
  });
});

describe("ActionPlanSection typed copy contract (T18, S10)", () => {
  it("allows integration to override panel, horizon, impact and kind copy centrally", () => {
    renderActionPlan({
      actions: [avoidableAction()],
      copy: {
        title: "Custom action plan",
        hint: "Custom priority hint",
        horizonLabels: { this_month: "This month" },
        impactText: () => "Custom money impact",
        steps: {
          avoidable_expense: {
            title: () => "Custom avoidable title",
            explanation: () => "Custom avoidable explanation",
            actionLabel: () => "Custom action",
          },
        },
      },
    });

    expect(
      screen.getByRole("heading", { name: "Custom action plan" }),
    ).toBeTruthy();
    expect(screen.getByText("Custom priority hint")).toBeTruthy();
    expect(screen.getByText("Custom avoidable title")).toBeTruthy();
    expect(screen.getByText("Custom avoidable explanation")).toBeTruthy();
    expect(screen.getByText("Custom money impact")).toBeTruthy();
    expect(screen.getByText("This month")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Custom action" })).toBeTruthy();
  });

  it("allows integration to override the empty copy centrally", () => {
    renderActionPlan({
      actions: [],
      copy: {
        emptyTitle: "No localized actions",
        emptyBody: "Localized honest explanation",
      },
    });

    expect(screen.getByText("No localized actions")).toBeTruthy();
    expect(screen.getByText("Localized honest explanation")).toBeTruthy();
  });
});
