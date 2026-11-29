// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { ThemeProvider } from "@mui/material";
import { useMemo } from "react";

import i18n from "../../i18n";
import { buildAppTheme } from "../../theme";
import { ThemeModeProvider, useThemeMode } from "../../theme-mode";
import type {
  DiagnosisAlert,
  DiagnosisIndicator,
  DiagnosisViewModel,
} from "../diagnosis/model";
import { listCurrencies, listTransactions } from "../ledger/api";
import type { TransactionView } from "../ledger/types";
import { PanelPage } from "./PanelPage";

const useDiagnosisViewModelMock = vi.hoisted(() => vi.fn());

vi.mock("../auth/auth", () => ({
  useAuth: () => ({
    session: { access_token: "tok", user: { id: "u", email: "a@b.c" } },
    isDemoSession: false,
    signOut: vi.fn(),
  }),
}));

vi.mock("../diagnosis/use-diagnosis-view-model", async (importOriginal) => {
  const original = await importOriginal<
    typeof import("../diagnosis/use-diagnosis-view-model")
  >();
  return {
    ...original,
    useDiagnosisViewModel: useDiagnosisViewModelMock,
  };
});

vi.mock("../ledger/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("../ledger/api")>();
  return {
    ...original,
    listTransactions: vi.fn(async () => []),
    listAccounts: vi.fn(async () => [
      {
        id: "acc-bcp",
        workspaceId: "ws-1",
        name: "BCP Soles",
        currency: "PEN",
        kind: "bank",
        initialBalance: "0.00",
        archivedAt: null,
      },
    ]),
    listCategories: vi.fn(async () => [
      {
        id: "cat-food",
        key: "food",
        label: "Alimentación",
        nature: "essential",
        custom: false,
      },
    ]),
    listCurrencies: vi.fn(async () => [
      {
        id: "cur-pen",
        workspaceId: "ws-1",
        code: "PEN",
        nameEn: "Peruvian Sol",
        nameEs: "Sol peruano",
        minorUnitExponent: 2,
        archivedAt: null,
      },
    ]),
    getWorkspace: vi.fn(async () => ({
      workspaceId: "ws-1",
      timezone: "UTC",
      defaultCurrency: "PEN",
    })),
  };
});

// Mirror the real composition in App.tsx: the panel renders inside the
// app theme built from the stored/preferred mode, otherwise useTheme()
// would fall back to MUI defaults instead of the product palette.
function ThemedPanel() {
  const { mode } = useThemeMode();
  const theme = useMemo(() => buildAppTheme(mode), [mode]);
  return (
    <ThemeProvider theme={theme}>
      <PanelPage />
    </ThemeProvider>
  );
}

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ThemeModeProvider>
        <ThemedPanel />
      </ThemeModeProvider>
    </QueryClientProvider>,
  );
}

async function renderPageWithCurrencyScope() {
  const result = renderPage();
  // Wait until the workspace currency query has resolved; otherwise the
  // first paint honestly falls back to raw decimal+currency formatting.
  await screen.findByText(/Todas las cifras están en PEN/);
  return result;
}

function indicator(
  key: DiagnosisIndicator["key"],
  value: string | null,
  unit: DiagnosisIndicator["unit"],
): DiagnosisIndicator {
  return {
    key,
    weight: 10,
    availability: value === null ? "insufficient" : "available",
    score: value === null ? null : 80,
    value,
    unit,
    state: value === null ? "unknown" : "ok",
    reason: null,
    evidence: {},
  };
}

function alert(
  id: string,
  severity: DiagnosisAlert["severity"],
  label: string,
): DiagnosisAlert {
  return {
    id,
    source: "anomaly",
    type: "net_flow_deficit",
    severity,
    label,
    amount: null,
    date: null,
    transactionIds: [],
    evidence: null,
  };
}

const endpointStatuses = {
  monthlySavings: "ready",
  cashFlow: "ready",
  balance: "ready",
  expensesByCategory: "ready",
  forecast: "ready",
  optimization: "ready",
  avoidableExpenses: "ready",
  savingsSummary: "ready",
  goals: "ready",
  recurringFlows: "ready",
  anomalies: "ready",
  weeklyCashFlow: "ready",
  monthlyBalanceChange: "ready",
  budgetSummary: "ready",
} as const;

function viewModel(overrides: Partial<DiagnosisViewModel> = {}): DiagnosisViewModel {
  return {
    currency: "PEN",
    lifecycle: "ready",
    sufficiency: "complete",
    sources: endpointStatuses,
    currencyMismatches: [],
    score: {
      value: 78,
      band: "good",
      availability: "complete",
      coveredWeight: 100,
      missingIndicators: [],
    },
    indicators: {
      netFlow: indicator("netFlow", "2450.00", "currency"),
      liquidity: indicator("liquidity", "1.8", "months"),
      variableExpenses: indicator("variableExpenses", "30", "percent"),
      debt: indicator("debt", "15", "percent"),
      savingsRate: indicator("savingsRate", "22", "percent"),
      budgetDiscipline: indicator("budgetDiscipline", "92", "percent"),
    },
    balance: { availability: "available", amount: "14200.00", source: "balance" },
    monthly: {
      availability: "available",
      income: "8900.00",
      expense: "6450.00",
      netFlow: "2450.00",
      reason: null,
    },
    cashFlowDrivers: {
      availability: "insufficient",
      reason: "missing_forecast",
      income: [],
      expense: [],
    },
    scenarios: {
      availability: "available",
      reason: null,
      items: [
        {
          key: "optimal",
          sourceBand: "p90",
          points: [
            { date: "2026-11-21", balance: "14800.00" },
            { date: "2026-12-02", balance: "16000.00" },
            { date: "2026-12-12", balance: "17400.00" },
          ],
          finalBalance: "17400.00",
          projectedIncome: "9000.00",
          projectedExpense: "6000.00",
          cashFlowProjectionAvailability: "available",
          cashFlowProjectionReason: null,
        },
        {
          key: "medium",
          sourceBand: "p50",
          points: [
            { date: "2026-11-21", balance: "14600.00" },
            { date: "2026-12-02", balance: "15500.00" },
            { date: "2026-12-12", balance: "16550.00" },
          ],
          finalBalance: "16550.00",
          projectedIncome: "8500.00",
          projectedExpense: "6300.00",
          cashFlowProjectionAvailability: "available",
          cashFlowProjectionReason: null,
        },
        {
          key: "bad",
          sourceBand: "p20",
          points: [
            { date: "2026-11-21", balance: "14300.00" },
            { date: "2026-12-02", balance: "14800.00" },
            { date: "2026-12-12", balance: "15300.00" },
          ],
          finalBalance: "15300.00",
          projectedIncome: "8000.00",
          projectedExpense: "6700.00",
          cashFlowProjectionAvailability: "available",
          cashFlowProjectionReason: null,
        },
      ],
    },
    distribution: {
      availability: "available",
      totalExpenses: "6450.00",
      categories: [
        {
          categoryId: "cat-home",
          key: "housing",
          label: "Vivienda",
          nature: "essential",
          total: "2258.00",
          percentOfExpenses: 35,
          transactionCount: 3,
        },
        {
          categoryId: "cat-food",
          key: "food",
          label: "Alimentación",
          nature: "essential",
          total: "1548.00",
          percentOfExpenses: 24,
          transactionCount: 9,
        },
      ],
    },
    savings: {
      availability: "available",
      reason: null,
      targetPercent: 20,
      observedRate: "22.0",
      recommendation: null,
      goals: [],
    },
    recurringFlows: { availability: "available", reason: null, groups: [] },
    alerts: [
      alert("a-critical", "critical", "Flujo neto"),
      alert("a-attention", "attention", "Liquidez"),
      alert("a-opportunity", "opportunity", "Freelance recurrente"),
      alert("a-extra", "attention", "No debe pintarse"),
    ],
    actions: [
      {
        id: "act-1",
        kind: "avoidable_expense",
        horizon: "this_week",
        monthlySavings: "180.00",
        referenceId: "food",
        objectKind: "category",
        objectLabel: "Ocio",
        evidence: {
          type: "avoidable_expense",
          groupKind: "category",
          key: "leisure",
          label: "Ocio",
          detectors: ["growth"],
          operationCount: 4,
          total: "286.00",
          period: { from: "2026-11-01", to: "2026-11-30" },
          basis: "monthly_report_window",
        },
      },
    ],
    ...overrides,
  } as DiagnosisViewModel;
}

function transaction(
  id: string,
  type: TransactionView["type"],
  amount: string,
  concept: string,
): TransactionView {
  return {
    id,
    workspaceId: "ws-1",
    type,
    amount,
    currency: "PEN",
    businessDate: "2026-11-20",
    timezone: "UTC",
    concept,
    accountId: "acc-bcp",
    destinationAccountId: null,
    categoryId: "cat-food",
    status: "confirmed",
    origin: "manual",
    confirmedAt: "2026-11-20T12:00:00Z",
    revisionCount: 0,
    splits: [],
  };
}

function workspaceCurrency(code: string, nameEs = code) {
  return {
    id: `cur-${code.toLowerCase()}`,
    workspaceId: "ws-1",
    code,
    nameEn: code,
    nameEs,
    minorUnitExponent: 2,
    archivedAt: null,
  };
}

beforeAll(async () => {
  await i18n.changeLanguage("es");
});

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  useDiagnosisViewModelMock.mockReturnValue({
    viewModel: viewModel(),
    heroFacts: { income: "8900.00", essential: "3050.00", variable: "1200.00" },
  });
  vi.mocked(listTransactions).mockResolvedValue([
    transaction("tx-1", "expense", "38.20", "Farmacia Inkafarma"),
    transaction("tx-2", "income", "4500.00", "Sueldo mensual"),
  ]);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.location.hash = "";
});

describe("PanelPage executive summary (panel-summary)", () => {
  it("renders the executive hero with score, net flow, liquidity and active-alert count", async () => {
    renderPage();

    expect(
      await screen.findByRole("heading", { name: "Tu mes en una mirada" }),
    ).toBeTruthy();
    const hero = screen.getByRole("region", { name: "Tu mes en una mirada" });
    expect(within(hero).getByText("Salud financiera")).toBeTruthy();
    expect(within(hero).getByText("78")).toBeTruthy();
    expect(within(hero).getByText("Flujo neto del mes")).toBeTruthy();
    expect(within(hero).getByText(/2450/)).toBeTruthy();
    expect(within(hero).getByText("Liquidez")).toBeTruthy();
    expect(within(hero).getByText(/1\.8/)).toBeTruthy();
    expect(within(hero).getByText("Alertas activas")).toBeTruthy();
    expect(screen.getByText("4")).toBeTruthy();
    expect(screen.queryByText(/Datos de demostración/)).toBeNull();
  });

  it("prioritizes at most three alerts with text severity and a real action target", async () => {
    renderPage();

    const panel = await screen.findByRole("region", { name: "Zona de atención" });
    expect(within(panel).getByText("Crítica")).toBeTruthy();
    expect(within(panel).getByText("Atención")).toBeTruthy();
    expect(within(panel).getByText("Oportunidad")).toBeTruthy();
    expect(within(panel).getAllByText("Flujo neto").length).toBeGreaterThan(0);
    expect(within(panel).queryByText("No debe pintarse")).toBeNull();
    expect(
      within(panel).getAllByRole("link", { name: "Revisar en Salud" })[0]!.getAttribute("href"),
    ).toBe("#/salud");
  });

  it("renders the three statistical scenarios with their p-bands and honest disclaimer", async () => {
    await renderPageWithCurrencyScope();

    const panel = await screen.findByRole("region", { name: "Saldo y escenarios" });
    // The SVG description intentionally repeats the scenario names for
    // assistive technology; the visible legend is covered separately.
    expect(within(panel).getAllByText(/Óptimo p90/).length).toBeGreaterThan(0);
    expect(within(panel).getAllByText(/Medio p50/).length).toBeGreaterThan(0);
    expect(within(panel).getAllByText(/Malo p20/).length).toBeGreaterThan(0);
    expect(within(panel).getAllByText(/Bandas estadísticas, no certezas/).length).toBeGreaterThan(0);
    expect(within(panel).getAllByText(/17[.,]400/).length).toBeGreaterThan(0);
    expect(within(panel).getAllByText(/16[.,]550/).length).toBeGreaterThan(0);
    expect(within(panel).getAllByText(/15[.,]300/).length).toBeGreaterThan(0);
  });

  it("preserves the exact optimal/medium/bad scenario order and semantic series colors", async () => {
    renderPage();

    const panel = await screen.findByRole("region", { name: "Saldo y escenarios" });
    const series = Array.from(panel.querySelectorAll("svg path"));
    expect(series).toHaveLength(3);
    expect(series.map((path) => path.getAttribute("stroke"))).toEqual([
      "#0d7a4c",
      "#ed6c02",
      "#b3261e",
    ]);
    expect(panel.textContent).toContain("Óptimo p90");
    expect(panel.textContent).toContain("Medio p50");
    expect(panel.textContent).toContain("Malo p20");
  });

  it("anchors the mini chart to a labeled current balance and a differentiated projection region", async () => {
    await renderPageWithCurrencyScope();

    const panel = await screen.findByRole("region", { name: "Saldo y escenarios" });
    const chart = within(panel).getByRole("img", { name: "Saldo y escenarios" });
    const anchor = chart.querySelector('[data-part="current-balance-anchor"]');
    const region = chart.querySelector('[data-part="projection-region"]');
    const currentLabel = chart.querySelector('[data-part="current-balance-label"]');

    expect(anchor).toBeTruthy();
    expect(region).toBeTruthy();
    expect(Number(region!.getAttribute("x"))).toBeGreaterThan(Number(anchor!.getAttribute("cx")));
    expect(currentLabel?.textContent).toContain("Saldo real");
    expect(currentLabel?.textContent).toMatch(/14[.,]200/);
  });

  it("starts every scenario at the current anchor and marks endpoints with nearby final-balance labels", async () => {
    await renderPageWithCurrencyScope();

    const panel = await screen.findByRole("region", { name: "Saldo y escenarios" });
    const chart = within(panel).getByRole("img", { name: "Saldo y escenarios" });
    const anchor = chart.querySelector('[data-part="current-balance-anchor"]');
    const series = Array.from(chart.querySelectorAll('[data-part="scenario-series"]'));

    expect(series.map((path) => path.getAttribute("data-scenario-series"))).toEqual([
      "optimal",
      "medium",
      "bad",
    ]);
    for (const path of series) {
      const start = /^M([\d.]+) ([\d.]+)/.exec(path.getAttribute("d") ?? "");
      expect(start).toBeTruthy();
      expect(Number(start![1])).toBeCloseTo(Number(anchor!.getAttribute("cx")), 1);
      expect(Number(start![2])).toBeCloseTo(Number(anchor!.getAttribute("cy")), 1);
    }

    const endpoints = Array.from(chart.querySelectorAll('[data-part="scenario-endpoint"]'));
    expect(endpoints).toHaveLength(3);
    const expectedLabels: Readonly<Record<string, RegExp>> = {
      optimal: /17[.,]4\s*mil/,
      medium: /16[.,]6\s*mil/,
      bad: /15[.,]3\s*mil/,
    };
    for (const key of ["optimal", "medium", "bad"]) {
      const endpoint = chart.querySelector(`[data-scenario-endpoint="${key}"]`);
      const label = chart.querySelector(`[data-scenario-final-label="${key}"]`);
      expect(endpoint).toBeTruthy();
      expect(label).toBeTruthy();
      expect(label!.textContent).toMatch(expectedLabels[key]!);
      expect(
        Math.abs(Number(label!.getAttribute("y")) - Number(endpoint!.getAttribute("cy"))),
      ).toBeLessThanOrEqual(10);
    }
  });

  it("uses sparse date cues, an accessible description and a compact legend without diagnosis-only detail blocks", async () => {
    renderPage();

    const panel = await screen.findByRole("region", { name: "Saldo y escenarios" });
    const chart = within(panel).getByRole("img", { name: "Saldo y escenarios" });
    const cues = Array.from(chart.querySelectorAll('[data-part="scenario-date-cue"]'));
    expect(cues).toHaveLength(3);
    expect(cues.map((cue) => cue.textContent)).toEqual([
      "21/11/2026",
      "02/12/2026",
      "12/12/2026",
    ]);
    expect(chart.getAttribute("aria-describedby")).toBeTruthy();

    const legend = panel.querySelector('[data-part="scenario-legend"]');
    expect(legend).toBeTruthy();
    expect(legend!.textContent).toContain("Saldo real");
    expect(legend!.textContent).toContain("Óptimo p90");
    expect(legend!.textContent).toContain("Medio p50");
    expect(legend!.textContent).toContain("Malo p20");
    expect(panel.querySelector('[data-part="scenario-strip"]')).toBeNull();
    expect(panel.querySelectorAll('[data-part="driver-bar"]')).toHaveLength(0);
  });

  it("uses horizontal bars for distribution and keeps the total visible", async () => {
    renderPage();

    const panel = await screen.findByRole("region", { name: "Distribución del gasto" });
    expect(
      within(panel).getByRole("list", {
        name: "Distribución del gasto en barras horizontales",
      }),
    ).toBeTruthy();
    expect(within(panel).getByText(/6450/)).toBeTruthy();
    expect(within(panel).getByText("Vivienda")).toBeTruthy();
    expect(panel.querySelector("svg circle")).toBeNull();
  });

  it("renders at most five recent movements and links to the operational register", async () => {
    renderPage();

    const panel = await screen.findByRole("region", { name: "Últimos movimientos" });
    expect(await within(panel).findByText("Farmacia Inkafarma")).toBeTruthy();
    expect(within(panel).getByText("Sueldo mensual")).toBeTruthy();
    expect(
      within(panel).getAllByText((_, element) => element?.textContent?.includes("BCP Soles") ?? false).length,
    ).toBeGreaterThan(0);
    expect(
      within(panel).getAllByText((_, element) => element?.textContent?.includes("Alimentación") ?? false).length,
    ).toBeGreaterThan(0);
    expect(
      within(panel).getByRole("link", { name: "Ver todos los movimientos" }).getAttribute("href"),
    ).toBe("#/movimientos");
    expect(vi.mocked(listTransactions)).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 5, currency: "PEN" }),
    );
  });

  it("omits voided transactions from the executive movements preview (S5, S13)", async () => {
    vi.mocked(listTransactions).mockResolvedValue([
      { ...transaction("tx-void", "expense", "99.00", "Cargo anulado"), status: "voided" },
      transaction("tx-ok", "expense", "12.00", "Cargo confirmado"),
    ]);

    renderPage();

    const panel = await screen.findByRole("region", { name: "Últimos movimientos" });
    expect(await within(panel).findByText("Cargo confirmado")).toBeTruthy();
    expect(within(panel).queryByText("Cargo anulado")).toBeNull();
  });

  it("renders the suggested plan and the diagnosis CTA", async () => {
    renderPage();

    expect(await screen.findByRole("region", { name: "Plan sugerido" })).toBeTruthy();
    expect(screen.getAllByText(/Ocio/).length).toBeGreaterThan(0);
    expect(
      screen.getByRole("link", { name: "Ver diagnóstico completo" }).getAttribute("href"),
    ).toBe("#/salud");
  });

  it("shows a non-interactive visible scope when only one currency is active", async () => {
    renderPage();

    const hero = await screen.findByRole("region", { name: "Tu mes en una mirada" });
    expect(await within(hero).findByText(/Todas las cifras están en PEN/)).toBeTruthy();
    expect(within(hero).queryByRole("group", { name: "Moneda del panel" })).toBeNull();
    expect(within(hero).queryByRole("combobox", { name: "Moneda del panel" })).toBeNull();
    expect(within(hero).queryByRole("button", { name: "PEN" })).toBeNull();
  });

  it("uses segmented control for two currencies and scopes panel data to the selection", async () => {
    vi.mocked(listCurrencies).mockResolvedValue([
      workspaceCurrency("PEN", "Sol peruano"),
      workspaceCurrency("USD", "Dólar estadounidense"),
    ]);
    renderPage();

    const hero = await screen.findByRole("region", { name: "Tu mes en una mirada" });
    expect(await within(hero).findByRole("group", { name: "Moneda del panel" })).toBeTruthy();
    fireEvent.click(within(hero).getByRole("button", { name: "USD" }));

    await waitFor(() => {
      expect(useDiagnosisViewModelMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ currency: "USD" }),
      );
    });
    await waitFor(() => {
      expect(vi.mocked(listTransactions)).toHaveBeenCalledWith(
        expect.objectContaining({ currency: "USD", limit: 5 }),
      );
    });
    expect(sessionStorage.getItem("tfm.panel.currency")).toBe("USD");
  });

  it("restores a valid session currency as the initial panel scope", async () => {
    sessionStorage.setItem("tfm.panel.currency", "USD");
    vi.mocked(listCurrencies).mockResolvedValue([
      workspaceCurrency("PEN", "Sol peruano"),
      workspaceCurrency("USD", "Dólar estadounidense"),
    ]);
    renderPage();

    const hero = await screen.findByRole("region", { name: "Tu mes en una mirada" });
    await within(hero).findByRole("group", { name: "Moneda del panel" });
    expect(within(hero).getByRole("button", { name: "USD" }).getAttribute("aria-pressed")).toBe("true");
    await waitFor(() => {
      expect(useDiagnosisViewModelMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ currency: "USD" }),
      );
    });
  });

  it("uses a combobox when more than two currencies are active", async () => {
    vi.mocked(listCurrencies).mockResolvedValue([
      workspaceCurrency("PEN", "Sol peruano"),
      workspaceCurrency("USD", "Dólar estadounidense"),
      workspaceCurrency("EUR", "Euro"),
    ]);
    renderPage();

    const hero = await screen.findByRole("region", { name: "Tu mes en una mirada" });
    expect(await within(hero).findByRole("combobox", { name: "Moneda del panel" })).toBeTruthy();
    expect(within(hero).queryByRole("button", { name: "USD" })).toBeNull();
  });

  it("falls back to the workspace default when the currencies catalog fails", async () => {
    vi.mocked(listCurrencies).mockRejectedValue(new Error("boom"));
    renderPage();

    await screen.findByRole("region", { name: "Tu mes en una mirada" });
    await waitFor(() => {
      expect(useDiagnosisViewModelMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ currency: "PEN" }),
      );
    });
    expect(useDiagnosisViewModelMock).not.toHaveBeenLastCalledWith(
      expect.objectContaining({ currency: "" }),
    );
  });

  it("falls back to the workspace default when the currencies catalog is empty", async () => {
    vi.mocked(listCurrencies).mockResolvedValue([]);
    renderPage();

    await screen.findByRole("region", { name: "Tu mes en una mirada" });
    await waitFor(() => {
      expect(useDiagnosisViewModelMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ currency: "PEN" }),
      );
    });
    expect(useDiagnosisViewModelMock).not.toHaveBeenLastCalledWith(
      expect.objectContaining({ currency: "" }),
    );
  });

  it("does not select an archived workspace default currency", async () => {
    vi.mocked(listCurrencies).mockResolvedValue([
      { ...workspaceCurrency("PEN", "Sol peruano"), archivedAt: "2026-01-01T00:00:00.000Z" },
      workspaceCurrency("USD", "Dólar estadounidense"),
    ]);
    renderPage();

    await screen.findByRole("region", { name: "Tu mes en una mirada" });
    await waitFor(() => {
      expect(useDiagnosisViewModelMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ currency: "USD" }),
      );
    });
    expect(useDiagnosisViewModelMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ currency: "PEN" }),
    );
  });

  it("ignores a stored currency that is no longer active instead of silently using it", async () => {
    sessionStorage.setItem("tfm.panel.currency", "EUR");
    vi.mocked(listCurrencies).mockResolvedValue([
      workspaceCurrency("PEN", "Sol peruano"),
      workspaceCurrency("USD", "Dólar estadounidense"),
    ]);
    renderPage();

    await screen.findByRole("region", { name: "Tu mes en una mirada" });
    expect(useDiagnosisViewModelMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ currency: "EUR" }),
    );
    await waitFor(() => {
      expect(useDiagnosisViewModelMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ currency: "PEN" }),
      );
    });
  });

  it("shows honest insufficient states instead of fabricated figures", async () => {
    useDiagnosisViewModelMock.mockReturnValue({
      viewModel: viewModel({
        lifecycle: "empty",
        score: {
          value: null,
          band: null,
          availability: "insufficient",
          coveredWeight: 0,
          missingIndicators: ["netFlow"],
        },
        scenarios: {
          availability: "insufficient",
          reason: "missing_forecast",
          items: [],
        },
        distribution: {
          availability: "insufficient",
          reason: "empty",
          totalExpenses: null,
          categories: [],
        },
        alerts: [],
        actions: [],
      }),
      heroFacts: { income: null, essential: null, variable: null },
    });
    vi.mocked(listTransactions).mockResolvedValue([]);

    renderPage();

    expect(await screen.findByText(/No hay datos suficientes/)).toBeTruthy();
    expect(screen.getByText(/Proyección no disponible/)).toBeTruthy();
    expect(screen.getByText(/Sin alertas activas/)).toBeTruthy();
    expect(screen.queryByText("78")).toBeNull();
  });

  it("preserves account and preference chrome without operational actions", async () => {
    renderPage();

    expect(await screen.findByRole("button", { name: "Menú de cuenta" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cambiar a modo oscuro" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Nuevo movimiento" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Gestión" })).toBeNull();
  });

  it("exposes skip-link, main landmark and active panel navigation", async () => {
    renderPage();

    expect(
      (await screen.findByRole("link", { name: "Saltar al panel" })).getAttribute("href"),
    ).toBe("#panel-content");
    expect(screen.getByRole("main", { name: "Panel de resumen" })).toBeTruthy();
    expect(
      screen.getAllByRole("button", { name: "Panel" })[0]!.getAttribute("aria-current"),
    ).toBe("page");
  });
});

describe("PanelPage dark-mode color correction (panel-summary T8, S16/S17)", () => {
  function renderDark() {
    localStorage.setItem("tfm-theme-mode", "dark");
    return renderPage();
  }

  it("uses mode-aware palette tokens for the score ring in dark mode", async () => {
    renderDark();

    const hero = await screen.findByRole("region", { name: "Tu mes en una mirada" });
    const ring = within(hero).getByRole("img", { name: "Salud financiera" });
    const circles = ring.querySelectorAll("circle");
    // dark theme tokens: divider #372e52 track, primary.main #a78bfa arc,
    // text.secondary #a79dbf for the secondary label (S16).
    expect(circles[0]!.getAttribute("stroke")).toBe("#372e52");
    expect(circles[1]!.getAttribute("stroke")).toBe("#a78bfa");
    const caption = ring.querySelectorAll("text")[1];
    expect(caption!.getAttribute("fill")).toBe("#a79dbf");
    expect(circles[0]!.getAttribute("stroke")).not.toBe("#e6e1f4");
    expect(circles[1]!.getAttribute("stroke")).not.toBe("#7c3aed");
  });

  it("uses dark-mode palette tokens for scenario paths instead of light-only hexes", async () => {
    renderDark();

    const panel = await screen.findByRole("region", { name: "Saldo y escenarios" });
    const strokes = Array.from(panel.querySelectorAll("svg path")).map((path) =>
      path.getAttribute("stroke"),
    );
    // optimal=success, medium=warning, bad=error in the active dark palette (S16).
    expect(strokes).toHaveLength(3);
    expect(strokes).toContain("#4cc38a");
    expect(strokes).toContain("#ffa726");
    expect(strokes).toContain("#ff8a80");
    expect(strokes).not.toContain("#0d7a4c");
    expect(strokes).not.toContain("#f0ab45");
    expect(strokes).not.toContain("#b3261e");
  });

  it("keeps light-mode scenario and score-ring colors on the light theme (S17)", async () => {
    renderPage();

    const panel = await screen.findByRole("region", { name: "Saldo y escenarios" });
    const strokes = Array.from(panel.querySelectorAll("svg path")).map((path) =>
      path.getAttribute("stroke"),
    );
    expect(strokes).toHaveLength(3);
    expect(strokes).toContain("#0d7a4c");
    expect(strokes).toContain("#ed6c02");
    expect(strokes).toContain("#b3261e");

    const hero = screen.getByRole("region", { name: "Tu mes en una mirada" });
    const ring = within(hero).getByRole("img", { name: "Salud financiera" });
    const circles = ring.querySelectorAll("circle");
    expect(circles[1]!.getAttribute("stroke")).toBe("#7c3aed");
    const caption = ring.querySelectorAll("text")[1];
    expect(caption!.getAttribute("fill")).toBe("#5d6472");
  });
});
