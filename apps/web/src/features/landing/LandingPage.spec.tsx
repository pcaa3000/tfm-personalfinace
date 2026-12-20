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

describe("LandingPage (landing-page T5, S5)", () => {
  // S5/S1: the redesign replaces the 7-card feature grid with a
  // demo-first narrative — hero, capability stories, trust band and a
  // final CTA. The old per-feature card grid is gone.
  it("replaces the feature card grid with a demo-first narrative structure", () => {
    render(<LandingPage />);

    expect(
      screen.getByRole("heading", { name: /No te lo cuento/i }),
    ).toBeTruthy();
    expect(screen.getByText("Tus datos son tuyos")).toBeTruthy();
    expect(screen.getByText("Sin conexión bancaria")).toBeTruthy();
  });

  // S1 honesty: never claims passkeys.
  it("never claims passkeys", () => {
    const { container } = render(<LandingPage />);
    const text = container.textContent?.toLowerCase() ?? "";
    expect(text).not.toContain("passkey");
  });

  // S1 honesty: honestly states there is no bank connection.
  it("states honestly that there is no bank connection", () => {
    render(<LandingPage />);

    expect(screen.getByText("Sin conexión bancaria")).toBeTruthy();
  });

  // S1 honesty: never claims to connect or sync to the bank. Honest
  // negatives ("sin conexión bancaria", "nunca se conecta a tu banco")
  // are allowed; affirmative claims are not.
  it("never claims to connect or sync to the bank", () => {
    const { container } = render(<LandingPage />);
    const text = container.textContent?.toLowerCase() ?? "";

    for (const phrase of [
      "conectá tu banco",
      "conectás tu banco",
      "conecta con tu banco",
      "conectamos al banco",
      "sincronizamos tu banco",
      "sincronizás tu banco",
    ]) {
      expect(text).not.toContain(phrase);
    }
  });

  // S7 (L14): the savings-plan story describes the seven-account plan
  // (current/income account + six savings accounts) without inventing
  // capabilities beyond the capture and docs.
  it("tells the seven-account savings plan story", () => {
    render(<LandingPage />);

    expect(
      screen.getByRole("heading", { name: /seis cuentas de ahorro/i }),
    ).toBeTruthy();
    expect(screen.getByText(/Transferencia masiva/)).toBeTruthy();
  });

  // S2: the primary CTA takes the visitor to the public '#/login'
  // route, which renders the existing LoginPage.
  it("navigates to '#/login' from the primary CTA", () => {
    vi.stubEnv("VITE_DEMO_EMAIL", "mariademo@example.com");
    render(<LandingPage />);

    fireEvent.click(screen.getByRole("button", { name: "Entrar a la app" }));

    expect(window.location.hash).toBe("#/login");
  });

  // S1 honesty: the demo is only advertised when VITE_DEMO_EMAIL is
  // configured — same env gate the LoginPage uses for the demo entry
  // (explicit empty stub, so an ambient VITE_DEMO_EMAIL must not leak).
  it("does not mention the demo when VITE_DEMO_EMAIL is not configured", () => {
    // Explicit empty stub: an ambient VITE_DEMO_EMAIL in the dev .env
    // must not leak into the assertion (same pattern as LoginPage.spec).
    vi.stubEnv("VITE_DEMO_EMAIL", "");
    const { container } = render(<LandingPage />);

    expect((container.textContent ?? "").toLowerCase()).not.toContain("demo");
  });

  // S6 (L12): the app is branded FinPulse — the landing header shows it.
  it("shows the FinPulse brand in the header", () => {
    render(<LandingPage />);

    expect(screen.getByText("FinPulse")).toBeTruthy();
  });

  // S6/S7 (L12/L14): the six real app screenshots (design/assets) replace
  // the static mockups, each with a descriptive alt in the active language.
  it("shows the six real app screenshots with descriptive alts", () => {
    vi.stubEnv("VITE_DEMO_EMAIL", "mariademo@example.com");
    render(<LandingPage />);

    const alts = [
      "Panel ejecutivo de FinPulse con resumen del mes y últimos movimientos",
      "Movimientos reales de la app, con gastos e ingresos por cuenta",
      "Reportes mensuales con gastos evitables y exportación a CSV/Excel",
      "Diagnóstico de salud financiera con indicadores y alertas accionables",
      "Escenarios a 30 días con bandas estadísticas p20, p50 y p90",
      "Plan de ahorro de FinPulse: distribución del ahorro en seis cuentas de ahorro con porcentajes configurables y transferencia masiva",
    ];
    for (const alt of alts) {
      expect(screen.getByAltText(alt)).toBeTruthy();
    }
  });

  it("offers the demo in the primary CTA when VITE_DEMO_EMAIL is configured", () => {
    vi.stubEnv("VITE_DEMO_EMAIL", "mariademo@example.com");
    render(<LandingPage />);

    expect(screen.getByText("Probar con datos de demo")).toBeTruthy();
  });
});
