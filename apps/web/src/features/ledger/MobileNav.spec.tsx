// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import i18n from "../../i18n";
import { MobileNav } from "./MobileNav";

beforeAll(async () => {
  await i18n.changeLanguage("es");
});

afterEach(() => {
  cleanup();
  window.location.hash = "";
});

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

describe("MobileNav diagnosis item (financial-diagnosis T1, S12)", () => {
  const baseProps = () => ({
    onNavigateList: vi.fn(),
  });

  it("renders Salud alongside the four existing items", () => {
    render(<MobileNav {...baseProps()} />);

    const nav = screen.getByRole("navigation", { name: "Navegación principal" });
    for (const label of ["Panel", "Movimientos", "Reportes", "Ahorro", "Salud"]) {
      expect(
        within(nav).getByRole("button", { name: label }),
      ).toBeTruthy();
    }
  });

  it("marks Salud current with aria-current when active='diagnosis'", () => {
    render(<MobileNav {...baseProps()} active="diagnosis" />);

    const health = screen.getByRole("button", { name: "Salud" });
    expect(health.getAttribute("aria-current")).toBe("page");
    expect(
      screen.getByRole("button", { name: "Panel" }).getAttribute("aria-current"),
    ).toBeNull();
  });

  it("navigates to '#/salud' through the shared hash helper by default", () => {
    render(<MobileNav {...baseProps()} />);

    fireEvent.click(screen.getByRole("button", { name: "Salud" }));
    expect(window.location.hash).toBe("#/salud");
  });

  it("keeps the existing items navigating to their routes", () => {
    render(<MobileNav {...baseProps()} />);

    fireEvent.click(screen.getByRole("button", { name: "Ahorro" }));
    expect(window.location.hash).toBe("#/ahorro");
  });

  it("marks only Movimientos current when active='movements'", () => {
    render(<MobileNav {...baseProps()} active="movements" />);

    expect(
      screen.getByRole("button", { name: "Movimientos" }).getAttribute("aria-current"),
    ).toBe("page");
    expect(
      screen.getByRole("button", { name: "Panel" }).getAttribute("aria-current"),
    ).toBeNull();
  });

  it("navigates Panel and Movimientos to different hashes by default", () => {
    render(<MobileNav active="reports" />);

    fireEvent.click(screen.getByRole("button", { name: "Panel" }));
    expect(window.location.hash).toBe("#/");

    fireEvent.click(screen.getByRole("button", { name: "Movimientos" }));
    expect(window.location.hash).toBe("#/movimientos");
  });
});

// ledger-ux-improvements T6 (S15): at narrow mobile widths the six text
// labels overlap/run together. jsdom cannot measure layout, so the spec
// encodes the structural contract of the compact design: only the active
// destination renders a visible text label, while every destination keeps
// its full accessible name and navigation.
describe("MobileNav compact mobile labels (ledger-ux-improvements T6, S15)", () => {
  const ALL_LABELS = [
    "Panel",
    "Movimientos",
    "Reportes",
    "Ahorro",
    "Presupuesto",
    "Salud",
  ];

  it("keeps the full accessible name on every destination button", () => {
    mockViewportWidth(360);
    render(<MobileNav onNavigateList={vi.fn()} active="movements" />);

    const nav = screen.getByRole("navigation", { name: "Navegación principal" });
    for (const label of ALL_LABELS) {
      expect(within(nav).getByRole("button", { name: label })).toBeTruthy();
    }
  });

  it("renders the visible text label only on the active destination at narrow widths", () => {
    mockViewportWidth(360);
    render(<MobileNav onNavigateList={vi.fn()} active="movements" />);

    const nav = screen.getByRole("navigation", { name: "Navegación principal" });
    const activeButton = within(nav).getByRole("button", { name: "Movimientos" });
    expect(activeButton.textContent).toContain("Movimientos");

    for (const label of ["Panel", "Reportes", "Ahorro", "Presupuesto", "Salud"]) {
      const inactiveButton = within(nav).getByRole("button", { name: label });
      expect(inactiveButton.textContent).not.toContain(label);
    }
  });

  it("keeps inactive destinations navigable without a visible label", () => {
    mockViewportWidth(360);
    render(<MobileNav onNavigateList={vi.fn()} active="movements" />);

    fireEvent.click(screen.getByRole("button", { name: "Panel" }));
    expect(window.location.hash).toBe("#/");

    fireEvent.click(screen.getByRole("button", { name: "Salud" }));
    expect(window.location.hash).toBe("#/salud");
  });

  it("keeps every visible label when the mobile viewport has enough width", () => {
    mockViewportWidth(700);
    render(<MobileNav onNavigateList={vi.fn()} active="movements" />);

    const nav = screen.getByRole("navigation", { name: "Navegación principal" });
    for (const label of ALL_LABELS) {
      const button = within(nav).getByRole("button", { name: label });
      expect(button.textContent).toContain(label);
    }
  });
});

// ledger-ux-improvements T7 (S17): the circular '+' FAB sits exactly over the
// amount/actions column of TransactionDayCards during scroll. The confirmed UX
// rule (L8/L12): hide while scrolling down, reappear while scrolling up, and
// stay visible at the very top or bottom of the list — never on a timer.
// jsdom cannot measure visual overlap, so these specs encode the structural
// contract: presence/absence in the accessibility tree plus the inline
// visibility/opacity/pointer-events style state.
describe("MobileNav FAB hide-on-scroll (ledger-ux-improvements T7, S17)", () => {
  const FAB_NAME = "Nuevo movimiento";

  function mockScrollMetrics() {
    Object.defineProperty(document.documentElement, "scrollHeight", {
      configurable: true,
      value: 3000,
    });
    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      value: 700,
      writable: true,
    });
  }

  function scrollWindowTo(y: number) {
    Object.defineProperty(window, "scrollY", {
      configurable: true,
      value: y,
      writable: true,
    });
    fireEvent.scroll(window);
  }

  function fabElement(container: HTMLElement) {
    return container.querySelector<HTMLButtonElement>(
      `button[aria-label="${FAB_NAME}"]`,
    );
  }

  function expectFabVisible(container: HTMLElement) {
    expect(screen.getByRole("button", { name: FAB_NAME })).toBeTruthy();
    const fab = fabElement(container);
    expect(fab).not.toBeNull();
    expect(fab!.getAttribute("aria-hidden")).not.toBe("true");
    expect(fab!.style.visibility).toBe("visible");
    expect(fab!.style.pointerEvents).toBe("auto");
  }

  function expectFabHidden(container: HTMLElement) {
    // Absent from the accessibility tree while hidden.
    expect(screen.queryByRole("button", { name: FAB_NAME })).toBeNull();
    const fab = fabElement(container);
    expect(fab).not.toBeNull();
    expect(fab!.getAttribute("aria-hidden")).toBe("true");
    expect(fab!.style.visibility).toBe("hidden");
    expect(fab!.style.pointerEvents).toBe("none");
  }

  it("renders the FAB visible initially", () => {
    mockScrollMetrics();
    scrollWindowTo(0);
    const { container } = render(
      <MobileNav onNavigateList={vi.fn()} onNewMovement={vi.fn()} />,
    );

    expectFabVisible(container);
  });

  it("hides the FAB after scrolling down beyond a small threshold", () => {
    mockScrollMetrics();
    scrollWindowTo(0);
    const { container } = render(
      <MobileNav onNavigateList={vi.fn()} onNewMovement={vi.fn()} />,
    );

    scrollWindowTo(120);

    expectFabHidden(container);
  });

  it("shows the FAB again after scrolling up beyond the threshold", () => {
    mockScrollMetrics();
    scrollWindowTo(0);
    const { container } = render(
      <MobileNav onNavigateList={vi.fn()} onNewMovement={vi.fn()} />,
    );

    scrollWindowTo(400);
    expectFabHidden(container);

    scrollWindowTo(320);

    expectFabVisible(container);
  });

  it("shows the FAB again at the top after it was hidden", () => {
    mockScrollMetrics();
    scrollWindowTo(0);
    const { container } = render(
      <MobileNav onNavigateList={vi.fn()} onNewMovement={vi.fn()} />,
    );

    scrollWindowTo(400);
    expectFabHidden(container);

    scrollWindowTo(0);

    expectFabVisible(container);
  });

  it("is visible at the bottom of the list even after scrolling down", () => {
    mockScrollMetrics();
    scrollWindowTo(0);
    const { container } = render(
      <MobileNav onNavigateList={vi.fn()} onNewMovement={vi.fn()} />,
    );

    // scrollHeight 3000 - innerHeight 700 = max scroll 2300.
    scrollWindowTo(2300);

    expectFabVisible(container);
  });

  it("does not reappear on a timer once hidden by downward scroll", () => {
    vi.useFakeTimers();
    try {
      mockScrollMetrics();
      scrollWindowTo(0);
      const { container } = render(
        <MobileNav onNavigateList={vi.fn()} onNewMovement={vi.fn()} />,
      );

      scrollWindowTo(400);
      expectFabHidden(container);

      vi.advanceTimersByTime(5000);

      expectFabHidden(container);
    } finally {
      vi.useRealTimers();
    }
  });

  it("registers a passive scroll listener and removes it on unmount", () => {
    mockScrollMetrics();
    const addSpy = vi.spyOn(window, "addEventListener");
    const removeSpy = vi.spyOn(window, "removeEventListener");

    const { unmount } = render(
      <MobileNav onNavigateList={vi.fn()} onNewMovement={vi.fn()} />,
    );

    expect(addSpy).toHaveBeenCalledWith(
      "scroll",
      expect.any(Function),
      expect.objectContaining({ passive: true }),
    );

    unmount();

    expect(removeSpy).toHaveBeenCalledWith("scroll", expect.any(Function));
    addSpy.mockRestore();
    removeSpy.mockRestore();
  });
});
