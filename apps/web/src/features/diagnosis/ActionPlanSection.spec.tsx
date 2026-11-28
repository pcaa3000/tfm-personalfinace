// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ThemeModeProvider } from "../../theme-mode";
import type {
  ActionPlanAction,
  ActionPlanSectionProps,
} from "./ActionPlanSection";
import { ActionPlanSection } from "./ActionPlanSection";

/**
 * financial-diagnosis T7 (S10, S14) — the action-plan panel renders only
 * the sequenced actions derived by the diagnosis view model, never
 * fabricating steps when the model is empty or unavailable. Liquidity
 * protection stays first, each step exposes a visible number, localized
 * title/explanation, impact chip with Intl-formatted amounts, horizon
 * text and an accessible button/link whose behavior is supplied by the
 * integration through a typed callback or href.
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

function action(
  id: ActionPlanAction["id"],
  overrides: Partial<ActionPlanAction> = {},
): ActionPlanAction {
  const base: Record<ActionPlanAction["id"], ActionPlanAction> = {
    "protect-liquidity": {
      id: "protect-liquidity",
      horizon: "today",
      impact: "high",
      amount: "3660.00",
      referenceId: null,
    },
    "reduce-debt": {
      id: "reduce-debt",
      horizon: "this_week",
      impact: "medium",
      amount: "250.00",
      referenceId: "debt-1",
    },
    "increase-savings": {
      id: "increase-savings",
      horizon: "this_month",
      impact: "medium",
      amount: null,
      referenceId: null,
    },
    "review-avoidable-expenses": {
      id: "review-avoidable-expenses",
      horizon: "this_month",
      impact: "medium",
      amount: "65.00",
      referenceId: "subscriptions",
    },
  };
  return { ...base[id], ...overrides };
}

function scrambledActions(): readonly ActionPlanAction[] {
  return [
    action("review-avoidable-expenses"),
    action("increase-savings"),
    action("protect-liquidity"),
    action("reduce-debt"),
  ];
}

function actionPlanProps(
  overrides: Partial<ActionPlanSectionProps> = {},
): ActionPlanSectionProps {
  return {
    actions: scrambledActions(),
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

describe("ActionPlanSection panel semantics (T7, S10)", () => {
  it("renders the full-width panel heading, exact artboard hint and step count", () => {
    renderActionPlan();

    expect(
      screen.getByRole("heading", { name: "Plan de acción secuenciado" }),
    ).toBeTruthy();
    expect(
      screen.getByText("Ordenado para proteger liquidez antes de optimizar"),
    ).toBeTruthy();
    expect(screen.getByText("4 pasos")).toBeTruthy();
  });

  it("renders the actions as one ordered sequence even when input arrives scrambled", () => {
    const input = scrambledActions();
    const { container } = renderActionPlan({ actions: input });

    const items = planItems();
    expect(
      items.map((item) => item.getAttribute("data-action-id")),
    ).toEqual([
      "protect-liquidity",
      "reduce-debt",
      "increase-savings",
      "review-avoidable-expenses",
    ]);
    expect(
      container.querySelectorAll('[data-part="action-plan-step"]'),
    ).toHaveLength(4);
    expect(input.map((item) => item.id)).toEqual([
      "review-avoidable-expenses",
      "increase-savings",
      "protect-liquidity",
      "reduce-debt",
    ]);
  });

  it("shows a visible sequence number for every step in execution order", () => {
    const { container } = renderActionPlan();

    const numbers = Array.from(
      container.querySelectorAll('[data-part="step-number"]'),
      (node) => node.textContent,
    );
    expect(numbers).toEqual(["1", "2", "3", "4"]);
    expect(planItems()[0]?.textContent).toContain("1");
  });

  it("renders each model-derived step with title, impact chip, explanation and horizon", () => {
    const { container } = renderActionPlan();

    const first = planItems()[0]!;
    expect(first.textContent).toContain(
      `Automatizar ${money("3660.00")} al fondo de emergencia`,
    );
    expect(first.textContent).toContain("Impacto alto");
    expect(first.textContent).toContain(money("3660.00"));
    expect(first.textContent).toContain(
      "La liquidez es la primera defensa del presupuesto",
    );
    expect(within(first).getByText("Hoy")).toBeTruthy();
    expect(
      container.querySelector(
        '[data-part="impact-chip"][data-impact="high"]',
      ),
    ).toBeTruthy();
    expect(
      container.querySelector('[data-part="step-horizon"][data-horizon="today"]'),
    ).toBeTruthy();
  });

  it("formats every monetary impact with Intl currency formatting for the supplied locale and currency", () => {
    renderActionPlan();

    const items = planItems();
    expect(items[0]?.textContent).toContain(money("3660.00"));
    expect(items[1]?.textContent).toContain(money("250.00"));
    expect(items[3]?.textContent).toContain(money("65.00"));
    expect(items[0]?.textContent).not.toContain("3660.00");
  });
});

describe("ActionPlanSection action controls (T7, S10)", () => {
  it("exposes an accessible button per step and calls the typed callback with the model action", () => {
    const onAction = vi.fn();
    renderActionPlan({ onAction });

    const firstControl = screen.getByRole("button", {
      name: "Proteger liquidez",
    });
    fireEvent.click(firstControl);

    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onAction).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "protect-liquidity",
        referenceId: null,
      }),
    );
  });

  it("renders an integration-supplied href as a link instead of hardcoding navigation", () => {
    renderActionPlan({
      actions: [
        action("protect-liquidity", { href: "#/metas/fondo-emergencia" }),
      ],
    });

    const link = screen.getByRole("link", { name: "Proteger liquidez" });
    expect(link.getAttribute("href")).toBe("#/metas/fondo-emergencia");
  });

  it("does not fabricate a navigation href when integration supplies none", () => {
    renderActionPlan({ actions: [action("protect-liquidity")] });

    expect(screen.queryByRole("link")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Proteger liquidez" }),
    ).toBeTruthy();
  });
});

describe("ActionPlanSection honest empty state (T7, S14)", () => {
  it("renders no fabricated steps when the derived action list is empty", () => {
    const { container } = renderActionPlan({ actions: [] });

    expect(screen.getByText(/sin plan de acción disponible/i)).toBeTruthy();
    expect(screen.getByText(/sin inventar recomendaciones/i)).toBeTruthy();
    expect(
      container.querySelectorAll('[data-part="action-plan-step"]'),
    ).toHaveLength(0);
    expect(screen.queryByText(/automatizar/i)).toBeNull();
    expect(screen.getByText("0 pasos")).toBeTruthy();
  });

  it("treats an unavailable action list as the same honest empty state", () => {
    const { container } = renderActionPlan({ actions: null });

    expect(screen.getByText(/sin plan de acción disponible/i)).toBeTruthy();
    expect(
      container.querySelectorAll('[data-part="action-plan-step"]'),
    ).toHaveLength(0);
    expect(screen.queryByText(/revisar gastos evitables/i)).toBeNull();
  });
});

describe("ActionPlanSection responsive presentation (T7, S10)", () => {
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

describe("ActionPlanSection typed copy contract (T7, S10)", () => {
  it("allows integration to override panel, impact, horizon and step copy centrally", () => {
    renderActionPlan({
      copy: {
        title: "Custom action plan",
        hint: "Custom sequencing hint",
        impactLabels: { high: "High impact" },
        horizonLabels: { today: "Today" },
        steps: {
          "protect-liquidity": {
            title: () => "Custom liquidity title",
            explanation: () => "Custom liquidity explanation",
            actionLabel: () => "Custom action",
          },
        },
      },
    });

    expect(
      screen.getByRole("heading", { name: "Custom action plan" }),
    ).toBeTruthy();
    expect(screen.getByText("Custom sequencing hint")).toBeTruthy();
    expect(screen.getByText("Custom liquidity title")).toBeTruthy();
    expect(screen.getByText("Custom liquidity explanation")).toBeTruthy();
    expect(screen.getByText(/High impact/)).toBeTruthy();
    expect(screen.getByText("Today")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Custom action" }),
    ).toBeTruthy();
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
