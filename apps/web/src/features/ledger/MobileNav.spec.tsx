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
});
