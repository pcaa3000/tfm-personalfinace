// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import i18n from "../../i18n";
import {
  persistRailCollapsed,
  railCollapsedPreference,
  Sidebar,
  storedRailCollapsed,
} from "./Sidebar";

beforeAll(async () => {
  await i18n.changeLanguage("es");
});

beforeEach(() => {
  localStorage.clear();
});

afterEach(cleanup);

describe("railCollapsedPreference (S10)", () => {
  it("returns null when the user never saved a preference", () => {
    expect(railCollapsedPreference()).toBeNull();
  });

  it("returns true/false for the stored '1'/'0' values", () => {
    persistRailCollapsed(true);
    expect(railCollapsedPreference()).toBe(true);
    persistRailCollapsed(false);
    expect(railCollapsedPreference()).toBe(false);
  });

  it("keeps storedRailCollapsed falling back to expanded when unset", () => {
    expect(storedRailCollapsed()).toBe(false);
    persistRailCollapsed(true);
    expect(storedRailCollapsed()).toBe(true);
  });
});

describe("reports navigation (reports-monthly T7)", () => {
  const baseProps = () => ({
    onToggleCollapsed: vi.fn(),
    onOpenManagement: vi.fn(),
    onNavigateList: vi.fn(),
    onNavigateReports: vi.fn(),
  });

  it("marks the reports item current and calls onNavigateReports when active='reports'", () => {
    const props = baseProps();
    render(<Sidebar collapsed={false} active="reports" {...props} />);

    const reports = screen.getByRole("button", { name: "Reportes" });
    expect(reports.getAttribute("aria-current")).toBe("page");

    fireEvent.click(reports);
    expect(props.onNavigateReports).toHaveBeenCalledTimes(1);
  });

  it("keeps the panel item current by default and navigates to reports on click", () => {
    const props = baseProps();
    render(<Sidebar collapsed={false} {...props} />);

    const panel = screen.getByRole("button", { name: "Panel" });
    const reports = screen.getByRole("button", { name: "Reportes" });
    expect(panel.getAttribute("aria-current")).toBe("page");
    expect(reports.getAttribute("aria-current")).toBeNull();

    fireEvent.click(reports);
    expect(props.onNavigateReports).toHaveBeenCalledTimes(1);
  });

  it("hides the management group when onOpenManagement is not provided", () => {
    render(
      <Sidebar
        collapsed={false}
        onToggleCollapsed={vi.fn()}
        onNavigateList={vi.fn()}
      />,
    );

    expect(screen.queryByText("Cuentas")).toBeNull();
    expect(screen.queryByText("Gestión")).toBeNull();
  });
});

describe("panel and movements navigation (panel-summary T1, S8/S11)", () => {
  afterEach(() => {
    window.location.hash = "";
  });

  const baseProps = () => ({
    onToggleCollapsed: vi.fn(),
    onOpenManagement: vi.fn(),
    onNavigateList: vi.fn(),
  });

  it("marks only Movimientos current when active='movements'", () => {
    render(<Sidebar collapsed={false} active="movements" {...baseProps()} />);

    expect(
      screen.getByRole("button", { name: "Movimientos" }).getAttribute("aria-current"),
    ).toBe("page");
    expect(
      screen.getByRole("button", { name: "Panel" }).getAttribute("aria-current"),
    ).toBeNull();
  });

  it("navigates Panel to '#/' and Movimientos to '#/movimientos' by default", () => {
    render(
      <Sidebar
        collapsed={false}
        active="reports"
        onToggleCollapsed={vi.fn()}
        onOpenManagement={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Panel" }));
    expect(window.location.hash).toBe("#/");

    fireEvent.click(screen.getByRole("button", { name: "Movimientos" }));
    expect(window.location.hash).toBe("#/movimientos");
  });
});

describe("diagnosis navigation (financial-diagnosis T1, S12)", () => {
  afterEach(() => {
    window.location.hash = "";
  });

  const baseProps = () => ({
    onToggleCollapsed: vi.fn(),
    onOpenManagement: vi.fn(),
    onNavigateList: vi.fn(),
  });

  it("renders the Salud item alongside the existing nav items", () => {
    render(<Sidebar collapsed={false} {...baseProps()} />);

    for (const label of ["Panel", "Movimientos", "Reportes", "Ahorro", "Salud"]) {
      expect(screen.getByRole("button", { name: label })).toBeTruthy();
    }
  });

  it("marks the Salud item current with aria-current when active='diagnosis'", () => {
    render(<Sidebar collapsed={false} active="diagnosis" {...baseProps()} />);

    const health = screen.getByRole("button", { name: "Salud" });
    expect(health.getAttribute("aria-current")).toBe("page");
    expect(
      screen.getByRole("button", { name: "Panel" }).getAttribute("aria-current"),
    ).toBeNull();
  });

  it("navigates to '#/salud' through the shared hash helper by default", () => {
    render(<Sidebar collapsed={false} {...baseProps()} />);

    fireEvent.click(screen.getByRole("button", { name: "Salud" }));
    expect(window.location.hash).toBe("#/salud");
  });

  it("prefers the onNavigateDiagnosis handler when provided", () => {
    const onNavigateDiagnosis = vi.fn();
    render(
      <Sidebar collapsed={false} {...baseProps()} onNavigateDiagnosis={onNavigateDiagnosis} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Salud" }));
    expect(onNavigateDiagnosis).toHaveBeenCalledTimes(1);
    expect(window.location.hash).not.toBe("#/salud");
  });
});

describe("Sidebar rail toggle", () => {
  it("offers 'expand' when collapsed and 'collapse' when expanded", () => {
    const props = {
      onToggleCollapsed: vi.fn(),
      onOpenManagement: vi.fn(),
      onNavigateList: vi.fn(),
    };
    const { rerender } = render(<Sidebar collapsed {...props} />);
    expect(
      screen.getByRole("button", { name: "Expandir menú lateral" }),
    ).toBeTruthy();

    rerender(<Sidebar collapsed={false} {...props} />);
    expect(
      screen.getByRole("button", { name: "Colapsar menú lateral" }),
    ).toBeTruthy();
  });
});
