// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const isAuthConfigured = vi.hoisted(() => vi.fn(() => true));
const isAuthBypassed = vi.hoisted(() => vi.fn(() => false));
const useAuth = vi.hoisted(() => vi.fn());
vi.mock("./features/auth/auth", () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => children,
  useAuth,
}));
vi.mock("./features/auth/supabase", () => ({
  isAuthConfigured,
  isAuthBypassed,
}));

// LedgerPage pulls the whole api surface; keep it real but stub network.
vi.mock("./features/ledger/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("./features/ledger/api")>();
  const empty = async () => [];
  return {
    ...original,
    listTransactions: vi.fn(empty),
    fetchBalance: vi.fn(empty),
    listAccounts: vi.fn(empty),
    listCategories: vi.fn(empty),
    listCurrencies: vi.fn(empty),
    listCurrencyCatalog: vi.fn(empty),
    getWorkspace: vi.fn(async () => ({
      workspaceId: "ws-1",
      timezone: "UTC",
      defaultCurrency: "PEN",
    })),
  };
});
vi.mock("./features/ledger/offline/queue", () => ({
  listPendingTransactions: vi.fn(async () => []),
}));
vi.mock("./features/ledger/offline/use-pending-sync", () => ({
  PENDING_QUERY_KEY: ["pending-transactions"],
  usePendingSync: () => {},
}));

// panel-summary T1: route dispatch is pinned against a light panel shell;
// the real PanelPage composition is covered by its own integration spec.
vi.mock("./features/panel/PanelPage", () => ({
  PanelPage: () => <div>Panel de resumen ejecutivo</div>,
}));

// reports-monthly T7: the four report endpoints are stubbed so the
// #/reports route can render without a network.
vi.mock("./features/reports/api", () => {
  const period = {
    from: "2026-11-01",
    to: "2026-11-12",
    currency: "PEN",
    periodStatus: "provisional",
  };
  return {
    fetchCashFlowReport: vi.fn(async () => ({ period, accounts: [] })),
    fetchExpensesByCategory: vi.fn(async () => ({
      period,
      totalExpenses: "0.00",
      natureTotals: {},
      categories: [],
    })),
    fetchAvoidableExpenses: vi.fn(async () => ({
      period,
      totalDiscretionary: "0.00",
      potentialSavings: "0.00",
      groups: [],
    })),
    fetchMonthlySavings: vi.fn(async () => ({
      period,
      income: "0.00",
      expense: "0.00",
      saved: "0.00",
      observedRate: null,
      note: "no_income",
      deficit: null,
    })),
  };
});

// savings-plan T5: the summary endpoint is stubbed so the '#/ahorro'
// route can render without a network.
vi.mock("./features/savings/api", () => ({
  fetchSavingsSummary: vi.fn(async () => ({
    currency: "PEN",
    targetPercent: 10,
    excludedAccounts: [],
    recommendation: {
      recommendedPercent: 10,
      recommendedMinor: "0",
      basis: "reference",
      monthsWithData: 0,
    },
    accounts: [],
  })),
  patchSavingsPlan: vi.fn(),
  distributeSavings: vi.fn(),
  fetchGoals: vi.fn(async () => []),
  createGoal: vi.fn(),
  updateGoal: vi.fn(),
  deleteGoal: vi.fn(),
}));

import { App } from "./App";

afterEach(() => {
  cleanup();
  window.location.hash = "";
});

function authValue(overrides: Record<string, unknown> = {}) {
  return {
    configured: true,
    bypassed: false,
    misconfigured: false,
    loading: false,
    session: null,
    signIn: vi.fn(),
    signUp: vi.fn(),
    signOut: vi.fn(),
    ...overrides,
  };
}

describe("App auth gate (T6-web)", () => {
  // landing-page T2 (S1): '#/' is now the PUBLIC landing for an
  // unauthenticated visitor — the login form only lives at '#/login'.
  it("renders the public landing at '#/' when auth is configured and there is no session", async () => {
    isAuthConfigured.mockReturnValue(true);
    useAuth.mockReturnValue(authValue());

    window.location.hash = "#/";
    render(<App />);

    expect(
      await screen.findByRole("button", { name: "Entrar a la app" }),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Iniciar sesión" })).toBeNull();
    expect(screen.queryByText("Movimientos")).toBeNull();
  });

  // landing-page T2 (S2): the landing CTA routes the visitor to the
  // existing authentication entry at '#/login'.
  it("reaches the LoginPage from the landing CTA", async () => {
    isAuthConfigured.mockReturnValue(true);
    useAuth.mockReturnValue(authValue());

    window.location.hash = "#/";
    render(<App />);

    fireEvent.click(
      await screen.findByRole("button", { name: "Entrar a la app" }),
    );

    expect(window.location.hash).toBe("#/login");
    expect(
      await screen.findByRole("button", { name: "Iniciar sesión" }),
    ).toBeTruthy();
  });

  // landing-page T2 (S2): '#/login' is the public authentication entry.
  it("renders LoginPage at '#/login' when there is no session", async () => {
    isAuthConfigured.mockReturnValue(true);
    useAuth.mockReturnValue(authValue());

    window.location.hash = "#/login";
    render(<App />);

    expect(
      await screen.findByRole("button", { name: "Iniciar sesión" }),
    ).toBeTruthy();
    expect(screen.queryByText("Movimientos")).toBeNull();
  });

  // landing-page T2 (S2): private app routes stay protected — no
  // session at '#/movimientos' still presents the login, never the app.
  it("keeps private routes protected: '#/movimientos' without session renders LoginPage", async () => {
    isAuthConfigured.mockReturnValue(true);
    useAuth.mockReturnValue(authValue());

    window.location.hash = "#/movimientos";
    render(<App />);

    expect(
      await screen.findByRole("button", { name: "Iniciar sesión" }),
    ).toBeTruthy();
    expect(screen.queryByText("Movimientos")).toBeNull();
  });

  // landing-page T2 (S2): a signed-in user at '#/login' never sees
  // the login form again — they land in the app.
  it("renders the app, not the login form, for a signed-in session at '#/login'", async () => {
    isAuthConfigured.mockReturnValue(true);
    useAuth.mockReturnValue(
      authValue({
        session: {
          access_token: "tok",
          user: { id: "u", email: "a@b.c" },
        },
      }),
    );

    window.location.hash = "#/login";
    render(<App />);

    expect(await screen.findByText("Panel de resumen ejecutivo")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Iniciar sesión" })).toBeNull();
  });

  it("renders LedgerPage when a session exists", async () => {
    isAuthConfigured.mockReturnValue(true);
    useAuth.mockReturnValue(
      authValue({
        session: {
          access_token: "tok",
          user: { id: "u", email: "a@b.c" },
        },
      }),
    );

    window.location.hash = "#/movimientos";
    render(<App />);

    expect(
      await screen.findAllByText("Movimientos"),
    ).not.toHaveLength(0);
    expect(screen.queryByRole("button", { name: "Iniciar sesión" })).toBeNull();
  });

  // demo-maria-session T8: a demo sign-in is a real Supabase
  // session — the gate needs no demo-specific branch.
  it("renders LedgerPage for a demo sign-in, which is a normal Supabase session", async () => {
    isAuthConfigured.mockReturnValue(true);
    useAuth.mockReturnValue(
      authValue({
        session: {
          access_token: "demo-tok",
          user: { id: "demo-1", email: "mariademo@example.com" },
        },
      }),
    );

    window.location.hash = "#/movimientos";
    render(<App />);

    await waitFor(() => {
      expect(screen.getAllByText("Movimientos").length).toBeGreaterThan(0);
    });
    expect(screen.queryByRole("button", { name: "Iniciar sesión" })).toBeNull();
  });

  it("renders LedgerPage without login when auth is bypassed (dev passthrough)", async () => {
    isAuthConfigured.mockReturnValue(false);
    useAuth.mockReturnValue(
      authValue({ configured: false, misconfigured: false, bypassed: true }),
    );

    window.location.hash = "#/movimientos";
    render(<App />);

    await waitFor(() => {
      expect(screen.getAllByText("Movimientos").length).toBeGreaterThan(0);
    });
    expect(screen.queryByRole("button", { name: "Iniciar sesión" })).toBeNull();
  });

  it("fails closed with the misconfiguration screen when auth is neither configured nor bypassed", async () => {
    isAuthConfigured.mockReturnValue(false);
    useAuth.mockReturnValue(
      authValue({ configured: false, misconfigured: true }),
    );

    render(<App />);

    expect(
      await screen.findByText("Autenticación mal configurada"),
    ).toBeTruthy();
    expect(screen.getByText(/VITE_AUTH_BYPASS/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Iniciar sesión" })).toBeNull();
    expect(screen.queryByText("Movimientos")).toBeNull();
  });

  // panel-summary T1 (S11): '#/' is the executive panel while the
  // operational ledger remains fully available at '#/movimientos'.
  it("renders PanelPage on '#/' and LedgerPage on '#/movimientos' for a signed-in session", async () => {
    isAuthConfigured.mockReturnValue(true);
    useAuth.mockReturnValue(
      authValue({
        session: {
          access_token: "tok",
          user: { id: "u", email: "a@b.c" },
        },
      }),
    );

    window.location.hash = "#/";
    const root = render(<App />);
    expect(await screen.findByText("Panel de resumen ejecutivo")).toBeTruthy();
    root.unmount();

    window.location.hash = "#/movimientos";
    render(<App />);
    expect((await screen.findAllByText("Movimientos")).length).toBeGreaterThan(0);
  });

  // reports-monthly T7 (S7): "#/reports" renders the reports page;
  // since panel-summary T1, "#/" is the executive panel instead.
  it("renders ReportsPage on the '#/reports' hash for a signed-in session", async () => {
    window.location.hash = "#/reports";
    isAuthConfigured.mockReturnValue(true);
    useAuth.mockReturnValue(
      authValue({
        session: {
          access_token: "tok",
          user: { id: "u", email: "a@b.c" },
        },
      }),
    );

    render(<App />);

    expect(await screen.findByText("Gastos evitables")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Iniciar sesión" })).toBeNull();
  });

  // savings-plan T5 (S5+S6): "#/ahorro" renders the savings page.
  it("renders SavingsPage on the '#/ahorro' hash for a signed-in session", async () => {
    window.location.hash = "#/ahorro";
    isAuthConfigured.mockReturnValue(true);
    useAuth.mockReturnValue(
      authValue({
        session: {
          access_token: "tok",
          user: { id: "u", email: "a@b.c" },
        },
      }),
    );

    render(<App />);

    expect(
      await screen.findByText(
        "Distribución del ahorro en las seis cuentas",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Iniciar sesión" })).toBeNull();
  });

  // financial-diagnosis T1 (S12): "#/salud" renders the diagnosis
  // shell through the same RoutedPage dispatch.
  it("renders DiagnosisPage on the '#/salud' hash for a signed-in session", async () => {
    window.location.hash = "#/salud";
    isAuthConfigured.mockReturnValue(true);
    useAuth.mockReturnValue(
      authValue({
        session: {
          access_token: "tok",
          user: { id: "u", email: "a@b.c" },
        },
      }),
    );

    render(<App />);

    expect(
      await screen.findByRole("heading", { name: "Salud financiera" }),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Iniciar sesión" })).toBeNull();
  });

  it("keeps PanelPage on the default hash", async () => {
    window.location.hash = "#/";
    isAuthConfigured.mockReturnValue(true);
    useAuth.mockReturnValue(
      authValue({
        session: {
          access_token: "tok",
          user: { id: "u", email: "a@b.c" },
        },
      }),
    );

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText("Panel de resumen ejecutivo")).toBeTruthy();
    });
    expect(screen.queryByText("Gastos evitables")).toBeNull();
  });
});
