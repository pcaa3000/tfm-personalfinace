// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import i18n from "../../i18n";
import { LandingPage } from "./LandingPage";

afterEach(() => {
  cleanup();
  window.location.hash = "";
  vi.unstubAllEnvs();
});

beforeAll(async () => {
  await i18n.changeLanguage("es");
});

describe("LandingPage (landing-page T1/T2, S1–S2)", () => {
  // S1: the landing presents the capabilities that exist today.
  it("shows the currently implemented capabilities", () => {
    render(<LandingPage />);

    expect(screen.getByText("Libro de ingresos y gastos")).toBeTruthy();
    expect(screen.getByText("Escaneo de tickets")).toBeTruthy();
    expect(screen.getByText("Movimientos por voz")).toBeTruthy();
    expect(screen.getByText("Funciona sin conexión")).toBeTruthy();
    expect(screen.getByText("Presupuestos")).toBeTruthy();
    expect(screen.getByText("Ahorro y metas")).toBeTruthy();
    expect(screen.getByText("Reportes y salud financiera")).toBeTruthy();
  });

  it("never claims passkeys or banking connections", () => {
    const { container } = render(<LandingPage />);
    const text = container.textContent?.toLowerCase() ?? "";
    expect(text).not.toContain("passkey");
    expect(text).not.toContain("bancaria");
    expect(text).not.toContain("banco");
  });

  // S2: the primary CTA takes the visitor to the public '#/login'
  // route, which renders the existing LoginPage.
  it("navigates to '#/login' from the primary CTA", () => {
    render(<LandingPage />);

    fireEvent.click(screen.getByRole("button", { name: "Entrar a la app" }));

    expect(window.location.hash).toBe("#/login");
  });

  // S1 accuracy: the demo capability is only advertised when the
  // deployment configures a demo account (VITE_DEMO_EMAIL).
  it("hides the demo capability when VITE_DEMO_EMAIL is not configured", () => {
    // Explicit empty stub: an ambient VITE_DEMO_EMAIL in the dev .env
    // must not leak into the assertion (same pattern as LoginPage.spec).
    vi.stubEnv("VITE_DEMO_EMAIL", "");
    render(<LandingPage />);

    expect(screen.queryByText("Demo con datos de ejemplo")).toBeNull();
  });

  it("shows the demo capability when VITE_DEMO_EMAIL is configured", () => {
    vi.stubEnv("VITE_DEMO_EMAIL", "mariademo@example.com");
    render(<LandingPage />);

    expect(screen.getByText("Demo con datos de ejemplo")).toBeTruthy();
  });
});
