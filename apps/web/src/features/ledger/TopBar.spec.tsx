// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const getSupabaseClient = vi.hoisted(() => vi.fn());
const isAuthConfigured = vi.hoisted(() => vi.fn(() => true));
const isAuthBypassed = vi.hoisted(() => vi.fn(() => false));
vi.mock("../auth/supabase", () => ({
  getSupabaseClient,
  isAuthConfigured,
  isAuthBypassed,
}));

import i18n from "../../i18n";
import { AuthProvider } from "../auth/auth";
import { ThemeModeProvider } from "../../theme-mode";
import { TopBar } from "./TopBar";

beforeAll(async () => {
  await i18n.changeLanguage("es");
});

afterEach(() => {
  cleanup();
  isAuthBypassed.mockReturnValue(false);
  vi.unstubAllEnvs();
});

function makeClient(overrides: Record<string, unknown> = {}) {
  const unsubscribe = vi.fn();
  return {
    auth: {
      getSession: vi.fn(async () => ({
        data: { session: { access_token: "tok", user: { id: "u", email: "a@b.c" } } },
        error: null,
      })),
      onAuthStateChange: vi.fn(() => ({
        data: { subscription: { unsubscribe } },
      })),
      signInWithPassword: vi.fn(),
      signUp: vi.fn(),
      signOut: vi.fn(async () => ({ error: null })),
      updateUser: vi.fn(async () => ({ data: {}, error: null })),
      ...overrides,
    },
  };
}

function renderTopBar() {
  return render(
    <ThemeModeProvider>
      <AuthProvider>
        <TopBar
          pendingCount={0}
          desktop
          onNewMovement={() => {}}
          onOpenManagement={() => {}}
        />
      </AuthProvider>
    </ThemeModeProvider>,
  );
}

async function openManagementMenu() {
  fireEvent.click(await screen.findByRole("button", { name: "Gestión" }));
}

describe("TopBar user menu (T29, L38)", () => {
  it("shows the session email and account actions when a session exists", async () => {
    const client = makeClient();
    getSupabaseClient.mockReturnValue(client);
    isAuthConfigured.mockReturnValue(true);

    renderTopBar();
    fireEvent.click(
      await screen.findByRole("button", { name: "Menú de cuenta" }),
    );

    expect(await screen.findByText("a@b.c")).toBeTruthy();
    expect(
      screen.getByRole("menuitem", { name: "Cambiar contraseña" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("menuitem", { name: "Cerrar sesión" }),
    ).toBeTruthy();
  });

  it("hides the user menu when there is no session (bypass)", async () => {
    isAuthBypassed.mockReturnValue(true);
    isAuthConfigured.mockReturnValue(true);
    const client = makeClient();
    getSupabaseClient.mockReturnValue(client);

    renderTopBar();

    await screen.findByRole("button", { name: "Gestión" });
    expect(
      screen.queryByRole("button", { name: "Menú de cuenta" }),
    ).toBeNull();
    expect(client.auth.getSession).not.toHaveBeenCalled();
  });

  it("hides the user menu when configured but the session is empty", async () => {
    isAuthConfigured.mockReturnValue(true);
    const client = makeClient({
      getSession: vi.fn(async () => ({ data: { session: null }, error: null })),
    });
    getSupabaseClient.mockReturnValue(client);

    renderTopBar();

    await waitFor(() => {
      expect(client.auth.getSession).toHaveBeenCalled();
    });
    await screen.findByRole("button", { name: "Gestión" });
    expect(
      screen.queryByRole("button", { name: "Menú de cuenta" }),
    ).toBeNull();
  });

  it("offers a Tickets entry that opens the tickets section (receipt-review-link T4, S1)", async () => {
    const client = makeClient();
    getSupabaseClient.mockReturnValue(client);
    isAuthConfigured.mockReturnValue(true);
    const onOpenManagement = vi.fn();

    render(
      <ThemeModeProvider>
        <AuthProvider>
          <TopBar
            pendingCount={0}
            desktop
            onNewMovement={() => {}}
            onOpenManagement={onOpenManagement}
          />
        </AuthProvider>
      </ThemeModeProvider>,
    );
    await openManagementMenu();

    fireEvent.click(await screen.findByRole("menuitem", { name: "Tickets" }));
    expect(onOpenManagement).toHaveBeenCalledWith("tickets");
  });

  it("no longer offers logout inside the Gestión menu", async () => {
    const client = makeClient();
    getSupabaseClient.mockReturnValue(client);
    isAuthConfigured.mockReturnValue(true);

    renderTopBar();
    await openManagementMenu();

    await screen.findByRole("menuitem", { name: "Cuentas" });
    expect(
      screen.queryByRole("menuitem", { name: "Cerrar sesión" }),
    ).toBeNull();
  });

  it("signs out from the user menu", async () => {
    const client = makeClient();
    getSupabaseClient.mockReturnValue(client);
    isAuthConfigured.mockReturnValue(true);

    renderTopBar();
    fireEvent.click(
      await screen.findByRole("button", { name: "Menú de cuenta" }),
    );
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Cerrar sesión" }),
    );

    await waitFor(() => {
      expect(client.auth.signOut).toHaveBeenCalledTimes(1);
    });
  });

  it("opens the change-password dialog from the user menu", async () => {
    const client = makeClient();
    getSupabaseClient.mockReturnValue(client);
    isAuthConfigured.mockReturnValue(true);

    renderTopBar();
    fireEvent.click(
      await screen.findByRole("button", { name: "Menú de cuenta" }),
    );
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Cambiar contraseña" }),
    );

    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(screen.getByLabelText("Nueva contraseña")).toBeTruthy();
    expect(screen.getByLabelText("Confirmar contraseña")).toBeTruthy();
  });

  it("can hide operational actions while preserving account and preference controls (panel-summary T1, S14)", async () => {
    const client = makeClient();
    getSupabaseClient.mockReturnValue(client);
    isAuthConfigured.mockReturnValue(true);

    render(
      <ThemeModeProvider>
        <AuthProvider>
          <TopBar pendingCount={0} desktop />
        </AuthProvider>
      </ThemeModeProvider>,
    );

    expect(await screen.findByRole("button", { name: "Menú de cuenta" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cambiar a modo oscuro" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Nuevo movimiento" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Gestión" })).toBeNull();
  });

  // demo-seed-six-months T6 (S7): the demo account must not change its
  // password — the menu item is hidden while logout stays available.
  it("hides the change-password item for the demo session but keeps logout (S7)", async () => {
    vi.stubEnv("VITE_DEMO_EMAIL", "mariademo@example.com");
    const client = makeClient({
      getSession: vi.fn(async () => ({
        data: {
          session: {
            access_token: "demo-tok",
            user: { id: "demo-1", email: "mariademo@example.com" },
          },
        },
        error: null,
      })),
    });
    getSupabaseClient.mockReturnValue(client);
    isAuthConfigured.mockReturnValue(true);

    renderTopBar();
    fireEvent.click(
      await screen.findByRole("button", { name: "Menú de cuenta" }),
    );

    expect(
      screen.queryByRole("menuitem", { name: "Cambiar contraseña" }),
    ).toBeNull();
    expect(
      screen.getByRole("menuitem", { name: "Cerrar sesión" }),
    ).toBeTruthy();
  });
});

// ledger-ux-improvements T6 (S16): on narrow mobile widths the Movimientos
// topbar clips the language/theme controls. jsdom cannot measure layout, so
// the spec encodes the structural contract of the compact design: on mobile
// the management control is icon-only (no visible text) while preserving its
// accessible name and opening the same menu.
describe("TopBar mobile management control (ledger-ux-improvements T6, S16)", () => {
  function renderMobileTopBar(onOpenManagement = vi.fn()) {
    return render(
      <ThemeModeProvider>
        <AuthProvider>
          <TopBar
            pendingCount={0}
            desktop={false}
            onNewMovement={() => {}}
            onOpenManagement={onOpenManagement}
          />
        </AuthProvider>
      </ThemeModeProvider>,
    );
  }

  it("renders Gestión as an icon-only control with an accessible name on mobile", async () => {
    const client = makeClient();
    getSupabaseClient.mockReturnValue(client);
    isAuthConfigured.mockReturnValue(true);

    renderMobileTopBar();

    const management = await screen.findByRole("button", { name: "Gestión" });
    expect(management.textContent).not.toContain("Gestión");
  });

  it("opens the same management menu from the compact control", async () => {
    const client = makeClient();
    getSupabaseClient.mockReturnValue(client);
    isAuthConfigured.mockReturnValue(true);
    const onOpenManagement = vi.fn();

    renderMobileTopBar(onOpenManagement);
    fireEvent.click(await screen.findByRole("button", { name: "Gestión" }));

    expect(await screen.findByRole("menuitem", { name: "Cuentas" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Categorías" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Monedas" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Tickets" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Preferencias" })).toBeTruthy();

    fireEvent.click(screen.getByRole("menuitem", { name: "Categorías" }));
    expect(onOpenManagement).toHaveBeenCalledWith("categories");
  });

  it("keeps language and theme controls present on mobile", async () => {
    const client = makeClient();
    getSupabaseClient.mockReturnValue(client);
    isAuthConfigured.mockReturnValue(true);

    renderMobileTopBar();

    await screen.findByRole("button", { name: "Gestión" });
    expect(screen.getByRole("button", { name: "Cambiar a modo oscuro" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Language / Idioma" })).toBeTruthy();
  });

  it("keeps the full-width Gestión text on desktop", async () => {
    const client = makeClient();
    getSupabaseClient.mockReturnValue(client);
    isAuthConfigured.mockReturnValue(true);

    renderTopBar();

    const management = await screen.findByRole("button", { name: "Gestión" });
    expect(management.textContent).toContain("Gestión");
  });
});
