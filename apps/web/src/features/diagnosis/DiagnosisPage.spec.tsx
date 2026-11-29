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

import i18n from "../../i18n";
import { ThemeModeProvider } from "../../theme-mode";
import {
  fetchDiagnosisAnomalies,
  fetchDiagnosisAvoidableExpenses,
  fetchDiagnosisBalance,
  fetchDiagnosisBudgetSummary,
  fetchDiagnosisCashFlowReport,
  fetchDiagnosisExpensesByCategory,
  fetchDiagnosisForecast,
  fetchDiagnosisGoals,
  fetchDiagnosisMonthlyBalanceChange,
  fetchDiagnosisMonthlySavings,
  fetchDiagnosisOptimization,
  fetchDiagnosisRecurringFlows,
  fetchDiagnosisSavingsSummary,
  fetchDiagnosisWeeklyCashFlow,
} from "./api";
import { DiagnosisPage } from "./DiagnosisPage";

// Same shared-chrome stubs as the savings/reports page specs: the
// diagnosis shell wires the same management/movement dialogs.
vi.mock("../ledger/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("../ledger/api")>();
  return {
    ...original,
    listTransactions: vi.fn(async () => []),
    fetchBalance: vi.fn(async () => []),
    listAccounts: vi.fn(async () => []),
    listCategories: vi.fn(async () => []),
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
    listCurrencyCatalog: vi.fn(async () => []),
    getWorkspace: vi.fn(async () => ({
      workspaceId: "ws-1",
      timezone: "UTC",
      defaultCurrency: "PEN",
    })),
    createTransaction: vi.fn(),
    createAccount: vi.fn(),
    reviseAccount: vi.fn(),
    archiveAccount: vi.fn(),
    unarchiveAccount: vi.fn(),
    createCategory: vi.fn(),
    reviseCategory: vi.fn(),
    archiveCategory: vi.fn(),
    addCurrency: vi.fn(),
    reviseCurrency: vi.fn(),
    archiveCurrency: vi.fn(),
    updateWorkspace: vi.fn(),
  };
});

vi.mock("../ledger/offline/create-or-queue", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("../ledger/offline/create-or-queue")>();
  return {
    createTransactionOrQueue: vi.fn(),
    toPendingView: original.toPendingView,
  };
});

// The integration composes the typed endpoint clients added in T2; the
// page spec stubs them at the diagnosis api surface so composition,
// currency scoping and honest states are exercised end to end.
vi.mock("./api", () => ({
  fetchDiagnosisMonthlySavings: vi.fn(),
  fetchDiagnosisExpensesByCategory: vi.fn(),
  fetchDiagnosisCashFlowReport: vi.fn(),
  fetchDiagnosisAvoidableExpenses: vi.fn(),
  fetchDiagnosisBalance: vi.fn(),
  fetchDiagnosisSavingsSummary: vi.fn(),
  fetchDiagnosisGoals: vi.fn(),
  fetchDiagnosisForecast: vi.fn(),
  fetchDiagnosisRecurringFlows: vi.fn(),
  fetchDiagnosisAnomalies: vi.fn(),
  fetchDiagnosisOptimization: vi.fn(),
  fetchDiagnosisWeeklyCashFlow: vi.fn(),
  fetchDiagnosisMonthlyBalanceChange: vi.fn(),
  fetchDiagnosisBudgetSummary: vi.fn(),
}));

const mocked = {
  monthlySavings: vi.mocked(fetchDiagnosisMonthlySavings),
  expensesByCategory: vi.mocked(fetchDiagnosisExpensesByCategory),
  cashFlow: vi.mocked(fetchDiagnosisCashFlowReport),
  avoidableExpenses: vi.mocked(fetchDiagnosisAvoidableExpenses),
  balance: vi.mocked(fetchDiagnosisBalance),
  savingsSummary: vi.mocked(fetchDiagnosisSavingsSummary),
  goals: vi.mocked(fetchDiagnosisGoals),
  forecast: vi.mocked(fetchDiagnosisForecast),
  recurringFlows: vi.mocked(fetchDiagnosisRecurringFlows),
  anomalies: vi.mocked(fetchDiagnosisAnomalies),
  optimization: vi.mocked(fetchDiagnosisOptimization),
  weeklyCashFlow: vi.mocked(fetchDiagnosisWeeklyCashFlow),
  monthlyBalanceChange: vi.mocked(fetchDiagnosisMonthlyBalanceChange),
  budgetSummary: vi.mocked(fetchDiagnosisBudgetSummary),
};

function period(currency: string) {
  return {
    from: "2026-11-01",
    to: "2026-11-30",
    currency,
    periodStatus: "provisional" as const,
  };
}

function weeklyCashFlowFixture(currency: string, zeroFilled = false) {
  const week = (from: string, to: string, isPartial: boolean, income: string, expense: string) => ({
    from,
    to,
    income: zeroFilled ? "0.00" : income,
    expense: zeroFilled ? "0.00" : expense,
    netFlow: "0.00",
    isPartial,
  });
  return {
    period: period(currency),
    weeks: [
      week("2026-11-01", "2026-11-01", true, "300.00", "100.00"),
      week("2026-11-02", "2026-11-08", false, "1200.00", "800.00"),
      week("2026-11-09", "2026-11-15", false, "1300.00", "650.00"),
      week("2026-11-16", "2026-11-22", false, "1300.00", "700.00"),
      week("2026-11-23", "2026-11-29", false, "1250.00", "750.00"),
      week("2026-11-30", "2026-11-30", true, "950.00", "500.00"),
    ],
  };
}

/** Positive fixtures parameterized by currency: composition never mixes. */
function mockPositiveEndpoints() {
  mocked.monthlySavings.mockImplementation(async (query) => ({
    period: period(query.currency),
    income: "5000.00",
    expense: "3600.00",
    saved: "1400.00",
    observedRate: "28.00",
    note: null,
    deficit: null,
  }));
  mocked.expensesByCategory.mockImplementation(async (query) => ({
    period: period(query.currency),
    totalExpenses: "3600.00",
    natureTotals: {
      essential: "2500.00",
      discretionary: "900.00",
      obligation: "200.00",
    },
    categories: [
      {
        categoryId: "cat-home",
        key: "home",
        label: "Hogar",
        nature: "essential",
        total: "1800.00",
        percentOfExpenses: 50,
        transactionCount: 4,
      },
      {
        categoryId: "cat-fun",
        key: "leisure",
        label: "Ocio",
        nature: "discretionary",
        total: "900.00",
        percentOfExpenses: 25,
        transactionCount: 6,
      },
    ],
  }));
  mocked.cashFlow.mockImplementation(async (query) => ({
    period: period(query.currency),
    accounts: [
      {
        accountId: "acc-1",
        name: "BCP",
        kind: "bank",
        income: "5000.00",
        expense: "3600.00",
        transfersIn: "0.00",
        transfersOut: "0.00",
        netFlow: "1400.00",
        closingBalance: "2400.00",
      },
    ],
  }));
  mocked.avoidableExpenses.mockImplementation(async (query) => ({
    period: period(query.currency),
    totalDiscretionary: "900.00",
    potentialSavings: "250.00",
    groups: [
      {
        detectors: ["ant" as const],
        groupKind: "merchant" as const,
        key: "cafe",
        label: "Café",
        operationCount: 8,
        total: "250.00",
        average: "31.25",
        percentOfDiscretionary: 27.78,
        confidence: "high" as const,
        transactionIds: ["tx-1"],
      },
    ],
  }));
  mocked.balance.mockImplementation(async () => [
    {
      currency: "PEN",
      initialBalance: "1000.00",
      income: "9000.00",
      expenses: "5800.00",
      net: "3200.00",
      balance: "4200.00",
    },
    {
      currency: "USD",
      initialBalance: "500.00",
      income: "1000.00",
      expenses: "400.00",
      net: "600.00",
      balance: "1100.00",
    },
  ]);
  mocked.savingsSummary.mockImplementation(async () => ({
    currency: "PEN",
    targetPercent: 20,
    accounts: [],
    excludedAccounts: [],
    recommendation: {
      recommendedPercent: 20,
      recommendedMinor: "100000",
      basis: "reference" as const,
      monthsWithData: 4,
    },
  }));
  mocked.goals.mockImplementation(async () => []);
  mocked.forecast.mockImplementation(async (query) => ({
    cached: false,
    forecast: {
      currency: query.currency,
      snapshotDate: "2026-11-15",
      horizonDays: 30,
      seed: 7,
      trajectories: 1000,
      lastTxHash: "hash",
      window: { from: "2026-11-16", to: "2026-12-15" },
      lookbackMonths: 12,
      startBalance: "4200.00",
      groups: [],
      fixedProjections: [],
      variableGroups: [],
      days: [
        {
          date: "2026-11-16",
          p20: "4100.00",
          p50: "4200.00",
          p90: "4300.00",
          income: { p20: "90.00", p50: "120.00", p90: "150.00" },
          expense: { p20: "40.00", p50: "60.00", p90: "80.00" },
        },
        {
          date: "2026-11-30",
          p20: "3950.00",
          p50: "4100.00",
          p90: "4400.00",
          income: { p20: "1900.00", p50: "2300.00", p90: "2700.00" },
          expense: { p20: "1400.00", p50: "1700.00", p90: "2000.00" },
        },
        {
          date: "2026-12-15",
          p20: "3800.00",
          p50: "4100.00",
          p90: "4500.00",
          income: { p20: "4000.00", p50: "4800.00", p90: "5600.00" },
          expense: { p20: "3000.00", p50: "3600.00", p90: "4200.00" },
        },
      ],
      negativeTrajectories: 100,
      probabilityBelowZero: "0.1000",
      zeroCrossing: null,
    },
  }));
  // financial-diagnosis T21 (S27): the real budgets summary — PEN
  // budgets 4000.00/month of expenses against the 3600.00 real expense
  // of the period (exactly 90.00% consumed).
  mocked.budgetSummary.mockImplementation(async () => ({
    currencies: [
      {
        currency: "PEN",
        totals: {
          income: { monthly: "5200.00", annual: "62400.00" },
          expense: { monthly: "4000.00", annual: "48000.00" },
          saving: { monthly: "500.00", annual: "6000.00" },
          debt: { monthly: "1100.00", annual: "13200.00" },
        },
      },
    ],
  }));
  mocked.recurringFlows.mockImplementation(async (query) => ({
    currency: query.currency,
    window: { from: "2025-12-01", to: "2026-11-30" },
    lookbackMonths: 12,
    groups: [],
  }));
  mocked.anomalies.mockImplementation(async (query) => ({
    currency: query.currency,
    window: { from: "2025-12-01", to: "2026-11-30" },
    lookbackMonths: 12,
    anomalies: [
      {
        type: "duplicate_charge" as const,
        groupKind: "merchant" as const,
        key: "cafe",
        label: "Café",
        severity: "high" as const,
        amount: "25.00",
        occurrences: 2,
        firstTransactionId: "tx-1",
        firstDate: "2026-11-03",
        secondTransactionId: "tx-2",
        secondDate: "2026-11-03",
        lastTransactionId: "tx-2",
        lastDate: "2026-11-03",
        daysApart: 0,
        categoryId: "cat-food",
        categoryLabel: "Alimentación",
        transactionIds: ["tx-1", "tx-2"],
      },
    ],
  }));
  mocked.optimization.mockImplementation(async (query) => ({
    currency: query.currency,
    state: "optimized" as const,
    inputs: {
      recoverableAmount: "250.00",
      period: period(query.currency),
      emergencyFloor: {
        target: "1500.00",
        savingsBalance: "2700.00",
        need: "0.00",
      },
      debts: [
        {
          id: "debt-1",
          name: "Préstamo",
          kind: "personal",
          currency: query.currency,
          balance: "5000.00",
          annualRatePercent: "24.00",
          minInstallment: "1100.00",
          headroom: "3900.00",
        },
      ],
      goals: [],
    },
    reserve: { amount: "0.00" },
    debtAllocations: [
      {
        debtId: "debt-1",
        name: "Préstamo",
        amount: "200.00",
        annualRatePercent: "24.00",
        remainingBalance: "4800.00",
        monthlyInterestAvoided: "4.00",
      },
    ],
    goalAllocations: [],
    unallocated: "50.00",
    monthlyInterestAvoided: "4.00",
  }));
  mocked.weeklyCashFlow.mockImplementation(async (query) =>
    weeklyCashFlowFixture(query.currency),
  );
  mocked.monthlyBalanceChange.mockImplementation(async (query) => ({
    period: {
      from: "2026-10-01",
      to: "2026-10-31",
      currency: query.currency,
      periodStatus: "closed" as const,
    },
    openingBalance: "3000.00",
    closingBalance: "3200.00",
    difference: "200.00",
  }));
}

/** Honest empty workspace: endpoints resolve but carry no usable data. */
function mockEmptyEndpoints() {
  mocked.monthlySavings.mockImplementation(async (query) => ({
    period: period(query.currency),
    income: "0.00",
    expense: "0.00",
    saved: "0.00",
    observedRate: null,
    note: null,
    deficit: null,
  }));
  mocked.expensesByCategory.mockImplementation(async (query) => ({
    period: period(query.currency),
    totalExpenses: "0.00",
    natureTotals: {},
    categories: [],
  }));
  mocked.cashFlow.mockImplementation(async (query) => ({
    period: period(query.currency),
    accounts: [],
  }));
  mocked.avoidableExpenses.mockImplementation(async (query) => ({
    period: period(query.currency),
    totalDiscretionary: "0.00",
    potentialSavings: "0.00",
    groups: [],
  }));
  mocked.balance.mockImplementation(async () => []);
  mocked.savingsSummary.mockImplementation(async () => {
    throw new Error("no savings plan");
  });
  mocked.goals.mockImplementation(async () => []);
  mocked.forecast.mockImplementation(async (query) => ({
    cached: false,
    forecast: {
      currency: query.currency,
      snapshotDate: "2026-11-15",
      horizonDays: 30,
      seed: 7,
      trajectories: 1000,
      lastTxHash: "hash",
      window: { from: "2026-11-16", to: "2026-12-15" },
      lookbackMonths: 12,
      startBalance: "0.00",
      groups: [],
      fixedProjections: [],
      variableGroups: [],
      days: [],
      negativeTrajectories: 0,
      probabilityBelowZero: "0.0000",
      zeroCrossing: null,
    },
  }));
  mocked.recurringFlows.mockImplementation(async (query) => ({
    currency: query.currency,
    window: { from: "2025-12-01", to: "2026-11-30" },
    lookbackMonths: 12,
    groups: [],
  }));
  mocked.anomalies.mockImplementation(async (query) => ({
    currency: query.currency,
    window: { from: "2025-12-01", to: "2026-11-30" },
    lookbackMonths: 12,
    anomalies: [],
  }));
  mocked.optimization.mockImplementation(async (query) => ({
    currency: query.currency,
    state: "nothing_to_optimize" as const,
    inputs: {
      recoverableAmount: "0.00",
      period: period(query.currency),
      emergencyFloor: {
        target: "0.00",
        savingsBalance: "0.00",
        need: "0.00",
      },
      debts: [],
      goals: [],
    },
    reserve: { amount: "0.00" },
    debtAllocations: [],
    goalAllocations: [],
    unallocated: "0.00",
    monthlyInterestAvoided: "0.00",
  }));
  mocked.weeklyCashFlow.mockImplementation(async (query) =>
    weeklyCashFlowFixture(query.currency, true),
  );
  mocked.monthlyBalanceChange.mockImplementation(async (query) => ({
    period: {
      from: "2026-10-01",
      to: "2026-10-31",
      currency: query.currency,
      periodStatus: "closed" as const,
    },
    openingBalance: "0.00",
    closingBalance: "0.00",
    difference: "0.00",
  }));
  // No budgets exist in the empty workspace — the budget-discipline
  // indicator stays honestly insufficient, never fabricated.
  mocked.budgetSummary.mockImplementation(async () => ({ currencies: [] }));
}

/**
 * Deficit month (T10): confirmed expenses exceed income, so the model
 * derives the critical `net_flow_deficit` indicator alert. Everything
 * else stays on the positive fixtures.
 */
function mockDeficitEndpoints() {
  mockPositiveEndpoints();
  mocked.monthlySavings.mockImplementation(async (query) => ({
    period: period(query.currency),
    income: "3000.00",
    expense: "3600.00",
    saved: "-600.00",
    observedRate: null,
    note: "deficit" as const,
    deficit: "600.00",
  }));
}

function mockPendingEndpoints() {
  for (const fn of Object.values(mocked)) {
    fn.mockImplementation(() => new Promise(() => {}) as never);
  }
}

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ThemeModeProvider>
        <DiagnosisPage />
      </ThemeModeProvider>
    </QueryClientProvider>,
  );
}

function mockMatchMedia(matches: boolean) {
  window.matchMedia = vi.fn().mockImplementation(
    (query: string): MediaQueryList => ({
      // Wide-viewport model: the auto-mini rail band carries a
      // max-width clause, so it never matches here — the sidebar
      // stays expanded and its labels render.
      matches: query.includes("max-width")
        ? false
        : query.includes("min-width")
          ? matches
          : false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }),
  );
}

async function mockWorkspaceCurrencies(codes: readonly string[]) {
  const { listCurrencies } = await import("../ledger/api");
  vi.mocked(listCurrencies).mockImplementation(async () =>
    codes.map((code) => ({
      id: `cur-${code.toLowerCase()}`,
      workspaceId: "ws-1",
      code,
      nameEn: code,
      nameEs: code,
      minorUnitExponent: 2,
      archivedAt: null,
    })),
  );
}

beforeAll(async () => {
  await i18n.changeLanguage("es");
});

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mockPositiveEndpoints();
});

afterEach(() => {
  cleanup();
  window.location.hash = "";
});

describe("DiagnosisPage shell (financial-diagnosis T1, S12)", () => {
  it("renders the Salud financiera heading without the scaffolding placeholder", async () => {
    mockMatchMedia(true); // desktop
    renderPage();

    expect(
      await screen.findByRole("heading", { name: "Salud financiera" }),
    ).toBeTruthy();
    // The T1 placeholder is gone: the real composition replaced it.
    await waitFor(() => {
      expect(screen.queryByText(/en construcción/i)).toBeNull();
    });
  });

  it("integrates the desktop Sidebar with the Salud item current", async () => {
    mockMatchMedia(true);
    renderPage();

    await screen.findByRole("heading", { name: "Salud financiera" });
    const nav = screen.getByRole("navigation", { name: "Navegación principal" });
    const health = within(nav).getByRole("button", { name: "Salud" });
    expect(health.getAttribute("aria-current")).toBe("page");
    // The existing items survive the addition.
    for (const label of ["Panel", "Movimientos", "Reportes", "Ahorro"]) {
      expect(within(nav).getByRole("button", { name: label })).toBeTruthy();
    }
    // Management group stays available on this page's chrome.
    expect(within(nav).getByRole("button", { name: "Cuentas" })).toBeTruthy();
  });

  it("integrates the mobile MobileNav with the Salud item current", async () => {
    mockMatchMedia(false); // mobile
    renderPage();

    await screen.findByRole("heading", { name: "Salud financiera" });
    const nav = screen.getByRole("navigation", { name: "Navegación principal" });
    const health = within(nav).getByRole("button", { name: "Salud" });
    expect(health.getAttribute("aria-current")).toBe("page");
  });
});

describe("DiagnosisPage composition (financial-diagnosis T3-T7 integration)", () => {
  it("renders every major section exactly once with the six indicators", async () => {
    mockMatchMedia(true);
    renderPage();

    // Hero editorial (S1).
    expect(
      await screen.findAllByText("Índice de salud financiera"),
    ).not.toHaveLength(0);

    // The hero narrative is diagnosis-aware (remediation, S1/S15):
    // with a computable score the hero h1 is exactly one of the honest
    // band narratives — never the insufficient one, never the
    // static artboard example. (The page chrome brand is another h1,
    // so the hero narrative is matched by exact content.)
    await waitFor(() => {
      const headlines = screen
        .getAllByRole("heading", { level: 1 })
        .map((heading) => heading.textContent);
      expect(
        [
          "Tu salud financiera está en riesgo y pide acción inmediata",
          "Tu salud financiera es frágil: hay una base, pero también brechas",
          "Tu salud financiera es buena, con margen para seguir mejorando",
          "Tu salud financiera es sólida",
        ].some((narrative) => headlines.includes(narrative)),
      ).toBe(true);
    });

    // Exactly the six pinned indicator titles (S3).
    for (const title of [
      "Flujo neto",
      "Liquidez",
      "Gastos variables",
      "Endeudamiento",
      "Tasa de ahorro",
      "Presupuesto cumplido",
    ]) {
      expect(
        screen.getByRole("heading", { name: title }),
        `missing indicator ${title}`,
      ).toBeTruthy();
    }

    // Main projection area (S4/S5), distribution + alerts rail (S8/S9)
    // and the full-width action plan (S10).
    expect(
      screen.getByRole("heading", {
        name: "Ingresos, gastos y saldo proyectado",
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Distribución del gasto" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Alertas que explican el score" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Plan de acción secuenciado" }),
    ).toBeTruthy();
  });

  it("keeps the exact pinned Spanish artboard strings", async () => {
    mockMatchMedia(true);
    renderPage();
    await screen.findAllByText("Índice de salud financiera");

    // S2 currency note.
    expect(screen.getByText("Diagnóstico por moneda:")).toBeTruthy();
    expect(
      screen.getByText(/esta vista no consolida soles ni dólares/),
    ).toBeTruthy();
    // S4 projection hint and legend.
    expect(
      screen.getByText(
        "Barras: ingresos vs. gastos semanales · líneas y tarjetas: saldo, ingresos y gastos proyectados",
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "El flujo neto permanece en las cards; las proyecciones son ilustrativas.",
      ),
    ).toBeTruthy();
    // S9 alerts hint.
    expect(
      screen.getByText(
        "Cada alerta indica severidad con texto y color; despliega para ver el detalle",
      ),
    ).toBeTruthy();
    // S10 action-plan hint.
    expect(
      screen.getByText("Ordenado por mayor ahorro mensual estimado"),
    ).toBeTruthy();
  });

  it("exposes a skip link targeting the accessible main anchor (S11)", async () => {
    mockMatchMedia(true);
    renderPage();
    await screen.findAllByText("Índice de salud financiera");

    const skip = screen.getByRole("link", { name: "Saltar al diagnóstico" });
    expect(skip.getAttribute("href")).toBe("#diagnosis-content");
    const main = screen.getByRole("main", { name: "Salud financiera" });
    expect(main.id).toBe("diagnosis-content");
  });

  it("maps evidence-backed plan actions to existing real routes only", async () => {
    mockMatchMedia(true);
    renderPage();
    await screen.findAllByText("Índice de salud financiera");

    await waitFor(() => {
      expect(
        screen.getByRole("link", { name: "Revisar gastos" }),
      ).toBeTruthy();
    });
    const hrefs = [
      screen.getByRole("link", { name: "Revisar deuda" }),
      screen.getByRole("link", { name: "Revisar gastos" }),
    ].map((link) => link.getAttribute("href"));
    // Every action lands on an existing hash route — never a mutation.
    for (const href of hrefs) {
      expect(["#/ahorro", "#/movimientos", "#/reports"]).toContain(href);
    }
    expect(
      screen.getByRole("link", { name: "Revisar deuda" }).getAttribute("href"),
    ).toBe("#/movimientos");
    expect(
      screen.getByRole("link", { name: "Revisar gastos" }).getAttribute("href"),
    ).toBe("#/reports");
    // T18/S25: the composed plan is object-specific and monthly-money
    // backed; none of the retired generic catalog actions may reappear.
    expect(screen.getByText(/Reducir gasto en Café/)).toBeTruthy();
    expect(screen.getByText(/Adelantar .* a Préstamo/)).toBeTruthy();
    expect(screen.queryByText(/Proteger liquidez/)).toBeNull();
    expect(screen.queryByText(/Aumentar la tasa de ahorro/)).toBeNull();
  });

  it("shows the honest loading state while core data is pending", async () => {
    mockPendingEndpoints();
    mockMatchMedia(true);
    renderPage();

    expect(
      await screen.findByRole("status", { name: "Cargando diagnóstico…" }),
    ).toBeTruthy();
    // While loading, no indicator value or score is fabricated.
    expect(screen.queryByText("Índice de salud financiera")).toBeNull();
  });

  it("renders honest empty/insufficient states without fabricated numbers", async () => {
    mockEmptyEndpoints();
    mockMatchMedia(true);
    renderPage();

    // Score honestly insufficient (S15) — the svg description and
    // the visible caption both carry the same honest sentence.
    expect(
      await screen.findAllByText("Datos insuficientes para calcular el índice."),
    ).not.toHaveLength(0);
    // The hero narrative is honestly neutral too: never the static
    // positive artboard example contradicting the insufficient state.
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Todavía no hay datos suficientes para diagnosticar tu salud financiera",
      }),
    ).toBeTruthy();
    expect(screen.queryByText(/freelance/i)).toBeNull();
    // Distribution empty state.
    expect(
      screen.getByText("Sin gastos registrados en el período."),
    ).toBeTruthy();
    // Scenarios honestly unavailable.
    expect(
      screen.getByText(/Proyección de saldo no disponible/),
    ).toBeTruthy();
    // The plan does not invent recommendations.
    expect(
      screen.getByText("Sin plan de acción disponible."),
    ).toBeTruthy();
    // Alerts honestly empty.
    expect(screen.getByText("Sin alertas en este período.")).toBeTruthy();
    // Never the artboard demo badge.
    expect(screen.queryByText(/Datos de demostración/)).toBeNull();
  });
});

describe("DiagnosisPage distribution horizontal bars (T11, S8)", () => {
  it("renders the expense distribution as horizontal bars without any donut at desktop", async () => {
    mockMatchMedia(true); // desktop
    const { container } = renderPage();
    await screen.findAllByText("Índice de salud financiera");

    await waitFor(() => {
      expect(
        screen.getByRole("list", { name: /barras horizontales/i }),
      ).toBeTruthy();
    });
    // T11: no donut/pie/ring visualization remains in the composed page.
    expect(
      container.querySelector('[data-part="distribution-donut"]'),
    ).toBeNull();
    expect(
      container.querySelectorAll('[data-part="donut-slice"]'),
    ).toHaveLength(0);
    // Exact category/%/amount data arrives in the bars.
    const bars = screen.getByRole("list", { name: /barras horizontales/i });
    const items = within(bars).getAllByRole("listitem");
    expect(items[0]!.textContent).toContain("Hogar");
    expect(items[0]!.textContent).toContain("50%");
    // The total summary stays visible without depending on a donut.
    const total = container.querySelector('[data-part="distribution-total"]');
    expect(total).toBeTruthy();
    expect(total?.textContent).toMatch(/gasto total/i);
  });
});

describe("DiagnosisPage weekly cash-flow bars (financial-diagnosis T12, S4/S19)", () => {
  it("renders real paired weekly income/expense bars from the endpoint instead of the insufficient state", async () => {
    mockMatchMedia(true);
    const { container } = renderPage();
    await screen.findAllByText("Índice de salud financiera");

    await waitFor(() => {
      expect(mocked.weeklyCashFlow).toHaveBeenCalledWith(
        expect.objectContaining({ currency: "PEN" }),
      );
    });
    await waitFor(() => {
      // Six Monday-Sunday buckets × income+expense bars.
      expect(
        container.querySelectorAll('[data-part="driver-bar"]').length,
      ).toBe(12);
    });
    expect(
      screen.queryByText(/serie semanal de ingresos y gastos no disponible/i),
    ).toBeNull();
    // Partial boundary weeks are honestly marked — visually AND in
    // the localized accessible text, never by opacity alone.
    expect(
      container.querySelectorAll('[data-part="driver-bar"][data-partial="true"]'),
    ).toHaveLength(4);
    const partialBar = container.querySelector(
      '[data-part="driver-bar"][data-partial="true"]',
    );
    expect(partialBar?.getAttribute("aria-label")).toContain("semana parcial");
  });

  it("re-fetches the weekly series scoped to the newly selected currency", async () => {
    await mockWorkspaceCurrencies(["PEN", "USD"]);
    mockMatchMedia(true);
    renderPage();

    const control = await screen.findByRole("group", {
      name: "Seleccionar moneda del diagnóstico",
    });
    await waitFor(() => {
      expect(mocked.weeklyCashFlow).toHaveBeenCalledWith(
        expect.objectContaining({ currency: "PEN" }),
      );
    });
    mocked.weeklyCashFlow.mockClear();

    fireEvent.click(within(control).getByRole("button", { name: "USD" }));

    await waitFor(() => {
      expect(mocked.weeklyCashFlow).toHaveBeenCalledWith(
        expect.objectContaining({ currency: "USD" }),
      );
    });
    for (const call of mocked.weeklyCashFlow.mock.calls) {
      const query = call[0] as { readonly currency: string };
      expect(query.currency).toBe("USD");
    }
  });

  it("keeps the honest insufficient-drivers state when the weekly endpoint fails", async () => {
    mocked.weeklyCashFlow.mockImplementation(async () => {
      throw new Error("weekly endpoint down");
    });
    mockMatchMedia(true);
    const { container } = renderPage();
    await screen.findAllByText("Índice de salud financiera");

    await waitFor(() => {
      expect(
        screen.getByText(/serie semanal de ingresos y gastos no disponible/i),
      ).toBeTruthy();
    });
    expect(container.querySelectorAll('[data-part="driver-bar"]')).toHaveLength(0);
  });
});

describe("DiagnosisPage data-driven budget compliance and scenario projections (financial-diagnosis T21, S27/S28)", () => {
  function moneyEs(decimal: string): string {
    return new Intl.NumberFormat("es", {
      style: "currency",
      currency: "PEN",
    }).format(Number(decimal));
  }

  it("renders the real percent of budget consumed in the budget-compliance indicator instead of the retired unavailable state", async () => {
    mockMatchMedia(true);
    renderPage();
    await screen.findAllByText("Índice de salud financiera");

    // S27: the indicator value is the percent of the budget consumed —
    // 3600.00 real expense vs 4000.00 budgeted is exactly 90%, scored
    // 100 (at or under budget) with the meter evidence.
    const card = await screen.findByRole("article", {
      name: "Presupuesto cumplido",
    });
    await waitFor(() => {
      expect(card.textContent).toContain("90%");
    });
    const meter = within(card).getByRole("progressbar", {
      name: "Presupuesto cumplido: 90%",
    });
    expect(meter.getAttribute("aria-valuenow")).toBe("100");
  });

  it("renders the real 30-day projected income, expense and net flow per scenario instead of the retired permanent No disponible", async () => {
    mockMatchMedia(true);
    renderPage();
    await screen.findAllByText("Índice de salud financiera");

    // S28: optimal = income p90 / expense p20, medium = p50/p50,
    // bad = income p20 / expense p90 at the final sliced 30-day point;
    // net flow = income − expense with exact decimal arithmetic.
    const optimal = await screen.findByRole("article", { name: /óptimo/i });
    await waitFor(() => {
      expect(optimal.textContent).toContain(
        `Ingresos proyectados: ${moneyEs("5600.00")}`,
      );
    });
    expect(optimal.textContent).toContain(
      `Gastos proyectados: ${moneyEs("3000.00")}`,
    );
    expect(optimal.textContent).toContain(`Flujo: +${moneyEs("2600.00")}`);

    const medium = screen.getByRole("article", { name: /medio/i });
    expect(medium.textContent).toContain(
      `Ingresos proyectados: ${moneyEs("4800.00")}`,
    );
    expect(medium.textContent).toContain(
      `Gastos proyectados: ${moneyEs("3600.00")}`,
    );
    expect(medium.textContent).toContain(`Flujo: +${moneyEs("1200.00")}`);

    const bad = screen.getByRole("article", { name: /malo/i });
    expect(bad.textContent).toContain(
      `Ingresos proyectados: ${moneyEs("4000.00")}`,
    );
    expect(bad.textContent).toContain(
      `Gastos proyectados: ${moneyEs("4200.00")}`,
    );
    // Negative net flow renders signed and honest — never a fabricated
    // positive or a hidden zero.
    expect(bad.textContent).toContain(`Flujo: ${moneyEs("-200.00")}`);

    // The honest statistical-projection labeling (S16) stays intact.
    for (const card of [optimal, medium, bad]) {
      expect(card.textContent).not.toContain("No disponible");
    }
  });
});

describe("DiagnosisPage English localization (integration copy)", () => {
  it("renders the composed dashboard fully in English without raw i18n keys", async () => {
    await i18n.changeLanguage("en");
    try {
      mockMatchMedia(true);
      renderPage();

      expect(
        await screen.findAllByText("Financial health score"),
      ).not.toHaveLength(0);
      expect(
        screen.getByRole("heading", { name: "Sequenced action plan" }),
      ).toBeTruthy();
      expect(
        screen.getByRole("heading", {
          name: "Income, expenses and projected balance",
        }),
      ).toBeTruthy();
      // T18/S25: action copy is localized and object-specific in English.
      expect(await screen.findByText(/Reduce spending on Café/)).toBeTruthy();
      expect(screen.getByText(/Advance .* toward Préstamo/)).toBeTruthy();
      expect(screen.getByText(/Estimated savings ·/)).toBeTruthy();
      expect(screen.queryByText(/Reducir gasto en/)).toBeNull();
      // No untranslated key ever leaks into the rendered copy.
      expect(document.body.textContent).not.toMatch(/diagnosis\.[a-z]+\./i);
    } finally {
      await i18n.changeLanguage("es");
    }
  });
});

describe("DiagnosisPage currency switching (S2, INV-DIN-06)", () => {
  it("offers the segmented control for 1-2 currencies and re-fetches only the selected currency", async () => {
    await mockWorkspaceCurrencies(["PEN", "USD"]);
    mockMatchMedia(true);

    renderPage();

    const control = await screen.findByRole("group", {
      name: "Seleccionar moneda del diagnóstico",
    });
    within(control).getByRole("button", { name: "PEN" });
    const usd = within(control).getByRole("button", { name: "USD" });

    await waitFor(() => {
      expect(mocked.monthlySavings).toHaveBeenCalledWith(
        expect.objectContaining({ currency: "PEN" }),
      );
    });
    mocked.monthlySavings.mockClear();

    fireEvent.click(usd);

    await waitFor(() => {
      expect(mocked.monthlySavings).toHaveBeenCalledWith(
        expect.objectContaining({ currency: "USD" }),
      );
    });
    // Every call carries exactly one currency — never a combined scope.
    for (const call of mocked.monthlySavings.mock.calls) {
      const query = call[0] as { readonly currency: string };
      expect(query.currency).toBe("USD");
    }
  });

  it("uses a combobox when three or more currencies exist", async () => {
    await mockWorkspaceCurrencies(["PEN", "USD", "EUR"]);
    mockMatchMedia(true);
    renderPage();

    await screen.findAllByText("Índice de salud financiera");
    await waitFor(() => {
      expect(
        screen.getByRole("combobox", {
          name: "Seleccionar moneda del diagnóstico",
        }),
      ).toBeTruthy();
    });
    expect(
      screen.queryByRole("group", {
        name: "Seleccionar moneda del diagnóstico",
      }),
    ).toBeNull();
  });
});

describe("DiagnosisPage indicator alert localization (T10, S9)", () => {
  it("renders the deficit indicator alert label localized in Spanish", async () => {
    mockDeficitEndpoints();
    mockMatchMedia(true);
    renderPage();

    await screen.findAllByText("Índice de salud financiera");
    expect(
      await screen.findByRole("button", { name: /crítica\s*flujo neto/i }),
    ).toBeTruthy();
  });

  it("renders the deficit indicator alert label localized in English, never the hardcoded Spanish model label", async () => {
    await i18n.changeLanguage("en");
    try {
      mockDeficitEndpoints();
      mockMatchMedia(true);
      renderPage();

      await screen.findAllByText("Financial health score");
      expect(
        await screen.findByRole("button", { name: /critical\s*net flow/i }),
      ).toBeTruthy();
      // The hardcoded Spanish model label must never leak into the
      // English UI for indicator alerts.
      expect(
        screen.queryByRole("button", { name: /flujo neto/i }),
      ).toBeNull();
      // Backend anomaly labels are user data: they stay raw in English.
      expect(
        screen.getByRole("button", { name: /café/i }),
      ).toBeTruthy();
    } finally {
      await i18n.changeLanguage("es");
    }
  });
});

describe("diagnosis i18n structural parity (T10)", () => {
  function flattenKeys(
    node: unknown,
    prefix: string,
    out: Map<string, string>,
  ): Map<string, string> {
    if (typeof node === "string") {
      out.set(prefix, node);
      return out;
    }
    if (node !== null && typeof node === "object") {
      for (const [key, value] of Object.entries(
        node as Record<string, unknown>,
      )) {
        flattenKeys(value, prefix === "" ? key : `${prefix}.${key}`, out);
      }
    }
    return out;
  }

  function placeholders(text: string): readonly string[] {
    return [...text.matchAll(/\{\{(\w+)\}\}/g)].map((match) => match[1]!).sort();
  }

  it("keeps every diagnosis key in parity between es and en, with identical interpolation placeholders", async () => {
    const { es } = await import("../../i18n/es");
    const { en } = await import("../../i18n/en");
    const esKeys = flattenKeys(es.diagnosis, "", new Map());
    const enKeys = flattenKeys(en.diagnosis, "", new Map());

    const missingInEn = [...esKeys.keys()].filter((key) => !enKeys.has(key));
    const missingInEs = [...enKeys.keys()].filter((key) => !esKeys.has(key));
    expect(missingInEn).toEqual([]);
    expect(missingInEs).toEqual([]);

    for (const [key, value] of esKeys) {
      expect(placeholders(enKeys.get(key) ?? "")).toEqual(placeholders(value));
    }
  });

  it("carries localized indicator alert labels in both locales and no dead scaffold keys", async () => {
    const { es } = await import("../../i18n/es");
    const { en } = await import("../../i18n/en");
    const esKeys = flattenKeys(es.diagnosis, "", new Map());
    const enKeys = flattenKeys(en.diagnosis, "", new Map());

    expect(esKeys.get("alerts.indicatorLabels.net_flow_deficit")).toBe(
      "Flujo neto",
    );
    expect(enKeys.get("alerts.indicatorLabels.net_flow_deficit")).toBe(
      "Net flow",
    );
    expect(
      esKeys.get("alerts.indicatorLabels.liquidity_below_safe_floor"),
    ).toBe("Liquidez");
    expect(
      enKeys.get("alerts.indicatorLabels.liquidity_below_safe_floor"),
    ).toBe("Liquidity");

    // The scaffolding placeholder keys were removed with the real
    // dashboard — no dead keys may remain in either locale.
    expect(esKeys.has("scaffoldTitle")).toBe(false);
    expect(esKeys.has("scaffoldBody")).toBe(false);
    expect(enKeys.has("scaffoldTitle")).toBe(false);
    expect(enKeys.has("scaffoldBody")).toBe(false);
  });

  it("carries no dead donut distribution keys in either locale while keeping bar, total, empty and insufficient copy", async () => {
    const { es } = await import("../../i18n/es");
    const { en } = await import("../../i18n/en");
    const esKeys = flattenKeys(es.diagnosis, "", new Map());
    const enKeys = flattenKeys(en.diagnosis, "", new Map());

    // T11 cleanup: the donut was replaced by horizontal bars in every
    // viewport — its copy keys must not survive in either locale.
    for (const keys of [esKeys, enKeys]) {
      expect(keys.has("distribution.donutChartLabel")).toBe(false);
      expect(keys.has("distribution.legendAriaLabel")).toBe(false);
      expect(keys.has("distribution.donutSlice")).toBe(false);
      expect(keys.has("distribution.donutDescription")).toBe(false);
      // Bar, total, empty and insufficient copy stays exactly in place.
      expect(typeof keys.get("distribution.barsAriaLabel")).toBe("string");
      expect(typeof keys.get("distribution.totalCaption")).toBe("string");
      expect(typeof keys.get("distribution.emptyTitle")).toBe("string");
      expect(typeof keys.get("distribution.insufficientTitle")).toBe("string");
    }
  });

  it("carries data-driven action-plan copy in both locales and no retired fixed-catalog keys (T18, S25)", async () => {
    const { es } = await import("../../i18n/es");
    const { en } = await import("../../i18n/en");

    for (const resource of [es, en]) {
      const keys = flattenKeys(resource.diagnosis, "", new Map());
      for (const key of [
        "plan.impact.monthlySavings",
        "plan.impact.debtInterest",
        "plan.cadence.weekly",
        "plan.cadence.biweekly",
        "plan.cadence.monthly",
        "plan.cadence.quarterly",
        "plan.steps.debtInterest.title",
        "plan.steps.debtInterest.explanation",
        "plan.steps.avoidableExpense.title",
        "plan.steps.avoidableExpense.explanation_one",
        "plan.steps.avoidableExpense.explanation_other",
        "plan.steps.recurringFixedCharge.title",
        "plan.steps.recurringFixedCharge.explanation",
        "plan.steps.restaurantDeliveryRatio.title",
        "plan.steps.restaurantDeliveryRatio.explanation_one",
        "plan.steps.restaurantDeliveryRatio.explanation_other",
      ]) {
        expect(typeof keys.get(key), key).toBe("string");
      }
      for (const retired of [
        "plan.impact.high",
        "plan.impact.medium",
        "plan.impact.low",
        "plan.impactWithAmount",
        "plan.steps.protectLiquidity.titleWithAmount",
        "plan.steps.reduceDebt.titleWithAmount",
        "plan.steps.increaseSavings.title",
        "plan.steps.reviewAvoidableExpenses.titleWithAmount",
      ]) {
        expect(keys.has(retired), retired).toBe(false);
      }
    }
  });

  it("localizes the partial-week bar marking in both locales through the centralized copy (T12, S19)", async () => {
    const { buildDiagnosisCopy } = await import("./copy");

    try {
      await i18n.changeLanguage("es");
      let copy = buildDiagnosisCopy(i18n.t);
      const esPartial = copy.projection.driverBarLabel({
        weekLabel: "1 nov",
        kindLabel: "Ingresos",
        amount: "S/ 300.00",
        isPartial: true,
      });
      expect(esPartial).toContain("semana parcial");
      expect(esPartial).toContain("1 nov");
      expect(esPartial).toContain("S/ 300.00");
      const esFull = copy.projection.driverBarLabel({
        weekLabel: "2–8 nov",
        kindLabel: "Ingresos",
        amount: "S/ 2100.00",
        isPartial: false,
      });
      expect(esFull).not.toContain("semana parcial");
      expect(esFull).toContain("2–8 nov");

      await i18n.changeLanguage("en");
      copy = buildDiagnosisCopy(i18n.t);
      const enPartial = copy.projection.driverBarLabel({
        weekLabel: "Nov 1",
        kindLabel: "Income",
        amount: "S/ 300.00",
        isPartial: true,
      });
      expect(enPartial).toContain("partial week");
      expect(enPartial).toContain("Nov 1");
      const enFull = copy.projection.driverBarLabel({
        weekLabel: "Nov 2–8",
        kindLabel: "Income",
        amount: "S/ 2100.00",
        isPartial: false,
      });
      expect(enFull).not.toContain("partial week");
    } finally {
      await i18n.changeLanguage("es");
    }
  });

  it("builds the centralized distribution copy without dead donut keys", async () => {
    const { buildDiagnosisCopy } = await import("./copy");

    const copy = buildDiagnosisCopy(i18n.t);

    expect("donutChartLabel" in copy.distribution).toBe(false);
    expect("legendAriaLabel" in copy.distribution).toBe(false);
    expect("donutDescription" in copy.distribution).toBe(false);
    expect(typeof copy.distribution.barsAriaLabel).toBe("string");
    expect(copy.distribution.barsAriaLabel.length).toBeGreaterThan(0);
    expect(typeof copy.distribution.totalCaption).toBe("string");
    expect(copy.distribution.totalCaption.length).toBeGreaterThan(0);
  });
});

describe("DiagnosisPage critical alert highlight and priority ordering (financial-diagnosis T14, S9/S20)", () => {
  /**
   * Deficit month with a scrambled anomaly list: one opportunity, one
   * low-impact critical and one high-impact critical. The model must
   * surface three critical alerts (spike 900.00, deficit -600.00,
   * duplicate 25.00) ahead of the opportunity.
   */
  function mockMultiCriticalEndpoints() {
    mockDeficitEndpoints();
    mocked.anomalies.mockImplementation(async (query) => ({
      currency: query.currency,
      window: { from: "2025-12-01", to: "2026-11-30" },
      lookbackMonths: 12,
      anomalies: [
        {
          type: "subscription_price_increase" as const,
          groupKind: "merchant" as const,
          key: "netflix",
          label: "Suscripción sube de precio",
          severity: "low" as const,
          classification: "subscription" as const,
          categoryId: "cat-leisure",
          categoryLabel: "Ocio",
          baselineMedian: "30.00",
          baselineOccurrences: 4,
          latestAmount: "45.90",
          latestDate: "2026-11-03",
          latestTransactionId: "tx-sub",
          deltaPercent: "50.00",
          transactionIds: ["tx-sub"],
        },
        {
          type: "duplicate_charge" as const,
          groupKind: "merchant" as const,
          key: "cafe",
          label: "Café",
          severity: "high" as const,
          amount: "25.00",
          occurrences: 2,
          firstTransactionId: "tx-1",
          firstDate: "2026-11-03",
          secondTransactionId: "tx-2",
          secondDate: "2026-11-03",
          lastTransactionId: "tx-2",
          lastDate: "2026-11-03",
          daysApart: 0,
          categoryId: null,
          categoryLabel: null,
          transactionIds: ["tx-1", "tx-2"],
        },
        {
          type: "spending_spike" as const,
          groupKind: "merchant" as const,
          key: "ocio",
          label: "Gasto inusual en ocio",
          severity: "high" as const,
          categoryId: "cat-leisure",
          categoryLabel: "Ocio",
          amount: "900.00",
          date: "2026-11-12",
          transactionId: "tx-spike",
          baselineMedian: "40.00",
          q1: "30.00",
          q3: "50.00",
          iqr: "20.00",
          upperFence: "80.00",
          occurrences: 6,
          transactionIds: ["tx-spike"],
        },
      ],
    }));
  }

  it("renders the localized critical highlight after the hero and before the indicators", async () => {
    mockMultiCriticalEndpoints();
    mockMatchMedia(true);
    renderPage();
    await screen.findAllByText("Índice de salud financiera");

    const banner = await screen.findByRole("alert", {
      name: "Alerta crítica prioritaria",
    });
    // Severity as text, principal critical label, count and CTA — the
    // principal is the highest-impact critical (spike 900.00).
    expect(banner.textContent).toContain("Crítica");
    expect(banner.textContent).toContain("Gasto inusual en ocio");
    expect(banner.textContent).toContain("3 alertas críticas");
    expect(
      within(banner).getByRole("button", { name: "Revisar alertas" }),
    ).toBeTruthy();

    // Placement: after the hero region, before the indicator grid.
    const heroSection = screen
      .getAllByRole("heading", { level: 1 })
      .map((heading) => heading.closest("section"))
      .find((section) => section !== null);
    const indicators = screen.getByRole("region", {
      name: "Seis indicadores de salud financiera",
    });
    expect(heroSection).toBeTruthy();
    expect(
      banner.compareDocumentPosition(indicators) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      (heroSection as HTMLElement).compareDocumentPosition(banner) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("sorts the detailed alerts panel by severity, absolute impact and recency", async () => {
    mockMultiCriticalEndpoints();
    mockMatchMedia(true);
    const { container } = renderPage();
    await screen.findAllByText("Índice de salud financiera");

    await waitFor(() => {
      expect(
        container.querySelectorAll("[data-severity]").length,
      ).toBeGreaterThan(0);
    });
    const items = [...container.querySelectorAll("[data-severity]")];
    // Highest absolute impact critical first: spike 900.00 beats the
    // deficit -600.00, which beats the duplicate 25.00; the opportunity
    // subscription closes the list.
    expect(items.map((item) => item.getAttribute("data-severity"))).toEqual([
      "critical",
      "critical",
      "critical",
      "opportunity",
    ]);
    expect(items[0]!.textContent).toContain("Gasto inusual en ocio");
    expect(items[1]!.textContent).toMatch(/flujo neto/i);
    expect(items[2]!.textContent).toContain("Café");
    expect(items[3]!.textContent).toContain("Suscripción sube de precio");
  });

  it("scrolls and focuses the full alerts panel from the highlight action without hiding the detailed alerts", async () => {
    const scrollIntoView = vi.fn();
    const original = window.HTMLElement.prototype.scrollIntoView;
    window.HTMLElement.prototype.scrollIntoView = scrollIntoView;
    try {
      mockMultiCriticalEndpoints();
      mockMatchMedia(true);
      renderPage();
      const banner = await screen.findByRole("alert", {
        name: "Alerta crítica prioritaria",
      });

      fireEvent.click(
        within(banner).getByRole("button", { name: "Revisar alertas" }),
      );

      expect(scrollIntoView).toHaveBeenCalled();
      // No hash navigation: the app already uses hash routing.
      expect(window.location.hash).toBe("");
      // Focus lands on the full alerts panel itself.
      const alertsHeading = screen.getByRole("heading", {
        name: "Alertas que explican el score",
      });
      const panel = alertsHeading.closest("section");
      expect(panel).toBeTruthy();
      expect(document.activeElement).toBe(panel);
      // The complete critical alerts stay in the detailed panel: the
      // highlight is a summary/escalation, never a replacement.
      expect(
        within(panel as HTMLElement).getByRole("button", {
          name: /gasto inusual en ocio/i,
        }),
      ).toBeTruthy();
      expect(
        within(panel as HTMLElement).getByRole("button", {
          name: /crítica\s*flujo neto/i,
        }),
      ).toBeTruthy();
    } finally {
      window.HTMLElement.prototype.scrollIntoView = original;
    }
  });

  it("renders no critical highlight at all when no critical alert exists", async () => {
    mockPositiveEndpoints();
    mocked.anomalies.mockImplementation(async (query) => ({
      currency: query.currency,
      window: { from: "2025-12-01", to: "2026-11-30" },
      lookbackMonths: 12,
      anomalies: [
        {
          type: "spending_spike" as const,
          groupKind: "merchant" as const,
          key: "ocio",
          label: "Ocio supera el ritmo previsto",
          severity: "medium" as const,
          categoryId: null,
          categoryLabel: null,
          amount: "286.00",
          date: "2026-11-12",
          transactionId: "tx-spike",
          baselineMedian: "40.00",
          q1: "30.00",
          q3: "50.00",
          iqr: "20.00",
          upperFence: "80.00",
          occurrences: 6,
          transactionIds: ["tx-spike"],
        },
      ],
    }));
    mockMatchMedia(true);
    renderPage();
    await screen.findAllByText("Índice de salud financiera");

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /ocio supera el ritmo previsto/i }),
      ).toBeTruthy();
    });
    // No empty banner, no critical CTA: nothing is rendered at the top.
    expect(screen.queryByRole("alert")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Revisar alertas" }),
    ).toBeNull();
    expect(document.querySelector('[data-part="critical-alert-highlight"]')).toBeNull();
  });

  it("localizes the critical highlight in English through the centralized copy", async () => {
    await i18n.changeLanguage("en");
    try {
      mockMultiCriticalEndpoints();
      mockMatchMedia(true);
      renderPage();
      await screen.findAllByText("Financial health score");

      const banner = await screen.findByRole("alert", {
        name: "Priority critical alert",
      });
      expect(banner.textContent).toContain("Critical");
      expect(banner.textContent).toContain("3 critical alerts");
      expect(
        within(banner).getByRole("button", { name: "Review alerts" }),
      ).toBeTruthy();
      // No Spanish leakage in the banner copy.
      expect(banner.textContent).not.toContain("Crítica");
      expect(banner.textContent).not.toContain("Revisar alertas");
    } finally {
      await i18n.changeLanguage("es");
    }
  });
});

describe("DiagnosisPage evidence-rich alert copy (financial-diagnosis T15, S21/S22)", () => {
  function mockRecurringChargeEndpoints() {
    mockPositiveEndpoints();
    mocked.anomalies.mockImplementation(async (query) => ({
      currency: query.currency,
      window: { from: "2025-12-01", to: "2026-11-30" },
      lookbackMonths: 12,
      anomalies: [
        {
          type: "subscription_price_increase" as const,
          groupKind: "merchant" as const,
          key: "rideapp",
          label: "RideApp",
          severity: "medium" as const,
          classification: "recurring_charge" as const,
          categoryId: "cat-transport",
          categoryLabel: "Transporte",
          baselineMedian: "30.00",
          baselineOccurrences: 4,
          latestAmount: "45.90",
          latestDate: "2026-11-03",
          latestTransactionId: "tx-ride",
          deltaPercent: "53.00",
          transactionIds: ["tx-ride"],
        },
      ],
    }));
  }

  it("never presents a category-grouped or plain recurring charge increase as a subscription in the composed page", async () => {
    mockRecurringChargeEndpoints();
    mockMatchMedia(true);
    renderPage();
    await screen.findAllByText("Índice de salud financiera");

    const detail = await waitFor(() => {
      const node = document.querySelector('[data-part="alert-detail"]');
      expect(node?.textContent ?? "").toMatch(/cargo recurrente/i);
      return node!;
    });
    expect(detail.textContent).not.toMatch(/suscripción/i);
    expect(detail.textContent).toContain("RideApp");
    // Baseline vs latest evidence: both amounts and the percent delta.
    expect(detail.textContent).toContain("45,90");
    expect(detail.textContent).toContain("30,00");
    expect(detail.textContent).toContain("53%");
  });

  it("shows the duplicate cluster count, dates and category in the composed page detail", async () => {
    mockPositiveEndpoints();
    mocked.anomalies.mockImplementation(async (query) => ({
      currency: query.currency,
      window: { from: "2025-12-01", to: "2026-11-30" },
      lookbackMonths: 12,
      anomalies: [
        {
          type: "duplicate_charge" as const,
          groupKind: "merchant" as const,
          key: "taxi",
          label: "Taxi",
          severity: "high" as const,
          amount: "18.00",
          occurrences: 3,
          firstTransactionId: "tx-dup-1",
          firstDate: "2026-11-03",
          secondTransactionId: "tx-dup-2",
          secondDate: "2026-11-04",
          lastTransactionId: "tx-dup-3",
          lastDate: "2026-11-06",
          daysApart: 1,
          categoryId: "cat-transport",
          categoryLabel: "Transporte",
          transactionIds: ["tx-dup-1", "tx-dup-2", "tx-dup-3"],
        },
      ],
    }));
    mockMatchMedia(true);
    renderPage();
    await screen.findAllByText("Índice de salud financiera");

    const detail = await waitFor(() => {
      const node = document.querySelector('[data-part="alert-detail"]');
      expect(node?.textContent ?? "").toContain("3 cargos");
      return node!;
    });
    expect(detail.textContent).toContain("Taxi");
    expect(detail.textContent).toMatch(/categoría: transporte/i);
    expect(detail.textContent).toMatch(/03\/11\/2026/);
    expect(detail.textContent).toMatch(/06\/11\/2026/);
  });

  it("localizes the rich evidence detail in English without Spanish leakage", async () => {
    await i18n.changeLanguage("en");
    try {
      mockRecurringChargeEndpoints();
      mockMatchMedia(true);
      renderPage();
      await screen.findAllByText("Financial health score");

      const detail = await waitFor(() => {
        const node = document.querySelector('[data-part="alert-detail"]');
        expect(node?.textContent ?? "").toMatch(/recurring charge/i);
        return node!;
      });
      expect(detail.textContent).not.toMatch(/subscription/i);
      expect(detail.textContent).not.toMatch(/cargo recurrente/i);
      expect(detail.textContent).toContain("RideApp");
      // Backend category labels are user data: they stay raw in English.
      expect(detail.textContent).toMatch(/category: transporte/i);
    } finally {
      await i18n.changeLanguage("es");
    }
  });
});

describe("DiagnosisPage income-ratio burden alerts (financial-diagnosis T16, S20/S23, L61)", () => {
  function burdenAnomalies() {
    return [
      {
        type: "restaurant_delivery_income_ratio" as const,
        key: "restaurants+delivery",
        label: "Restaurantes + Delivery",
        severity: "medium" as const,
        currency: "PEN",
        period: { from: "2025-12-01", to: "2026-11-30" },
        thresholdPercent: "10.00",
        income: "60000.00",
        restaurantTotal: "5200.00",
        deliveryTotal: "1800.00",
        combinedTotal: "7000.00",
        ratioPercent: "11.67",
        categories: [
          {
            key: "restaurants",
            categoryId: "cat-restaurants",
            categoryLabel: "Restaurantes",
            total: "5200.00",
            occurrences: 26,
            transactionIds: ["tx-r-1", "tx-r-2"],
          },
          {
            key: "delivery",
            categoryId: "cat-delivery",
            categoryLabel: "Delivery",
            total: "1800.00",
            occurrences: 12,
            transactionIds: ["tx-d-1"],
          },
        ],
        transactionIds: ["tx-r-1", "tx-d-1", "tx-r-2"],
      },
      {
        type: "vehicle_installment_income_ratio" as const,
        key: "debt-auto-1",
        label: "Crédito vehicular",
        severity: "high" as const,
        debtId: "debt-auto-1",
        debtName: "Crédito vehicular",
        currency: "PEN",
        period: { from: "2025-12-01", to: "2026-11-30" },
        installment: "950.00",
        income: "60000.00",
        lookbackMonths: 12,
        ratioPercent: "22.00",
        attentionThresholdPercent: "15.00",
        highThresholdPercent: "20.00",
      },
    ];
  }

  function mockBurdenEndpoints() {
    mockPositiveEndpoints();
    mocked.anomalies.mockImplementation(async (query) => ({
      currency: query.currency,
      window: { from: "2025-12-01", to: "2026-11-30" },
      lookbackMonths: 12,
      anomalies: burdenAnomalies(),
    }));
  }

  it("renders the restaurant/delivery burden detail with ratio, income, period and honest category breakdown in the composed page", async () => {
    mockBurdenEndpoints();
    mockMatchMedia(true);
    renderPage();
    await screen.findAllByText("Índice de salud financiera");

    const detail = await waitFor(() => {
      const node = [
        ...document.querySelectorAll('[data-part="alert-detail"]'),
      ].find((candidate) => (candidate.textContent ?? "").includes("11,67%"));
      expect(node).toBeDefined();
      return node!;
    });
    expect(detail.textContent).toContain("60.000,00");
    expect(detail.textContent).toContain("10%");
    expect(detail.textContent).toMatch(/01\/12\/2025/);
    // Per-category breakdown: both halves honestly named with real totals.
    expect(detail.textContent).toContain("Restaurantes");
    expect(detail.textContent).toContain("Delivery");
    expect(detail.textContent).toContain("26");
    expect(detail.textContent).toContain("12");
    // Never generic advice: no vague fallback sentence.
    expect(detail.textContent).not.toMatch(/revisa este movimiento/i);
  });

  it("escalates the high vehicle burden into the critical highlight with the debt detail", async () => {
    mockBurdenEndpoints();
    mockMatchMedia(true);
    renderPage();
    await screen.findAllByText("Índice de salud financiera");

    const banner = await screen.findByRole("alert", {
      name: "Alerta crítica prioritaria",
    });
    // The high vehicle burden (severity high → critical) reaches the
    // highlight with its financially specific detail — the backend
    // duplicate café alert is also critical, so both may surface; the
    // vehicle debt detail must be present in the detailed panel.
    expect(banner).toBeTruthy();
    const details = await waitFor(() => {
      const nodes = [
        ...document.querySelectorAll('[data-part="alert-detail"]'),
      ];
      const vehicle = nodes.find((candidate) =>
        (candidate.textContent ?? "").includes("Crédito vehicular"),
      );
      expect(vehicle).toBeDefined();
      return vehicle!;
    });
    expect(details.textContent).toContain("950,00");
    expect(details.textContent).toContain("22%");
    expect(details.textContent).toContain("20%");
  });

  it("localizes the burden alert details in English without Spanish leakage", async () => {
    await i18n.changeLanguage("en");
    try {
      mockBurdenEndpoints();
      mockMatchMedia(true);
      renderPage();
      await screen.findAllByText("Financial health score");

      const detail = await waitFor(() => {
        const node = [
          ...document.querySelectorAll('[data-part="alert-detail"]'),
        ].find((candidate) => (candidate.textContent ?? "").includes("11.67%"));
        expect(node).toBeDefined();
        return node!;
      });
      // Localized template, raw user data labels.
      expect(detail.textContent).not.toMatch(/gasto en/i);
      expect(detail.textContent).toMatch(/spending|income/i);
      expect(detail.textContent).toContain("Restaurantes");
      const vehicle = [
        ...document.querySelectorAll('[data-part="alert-detail"]'),
      ].find((candidate) =>
        (candidate.textContent ?? "").includes("Crédito vehicular"),
      );
      expect(vehicle).toBeDefined();
      expect(vehicle!.textContent).toMatch(/installment|income/i);
      expect(vehicle!.textContent).not.toMatch(/cuota mensual/i);
    } finally {
      await i18n.changeLanguage("es");
    }
  });
});

describe("DiagnosisPage balance alerts (financial-diagnosis T17, S20/S24, L61)", () => {
  function mockMonthClosedWorse() {
    mockPositiveEndpoints();
    mocked.monthlyBalanceChange.mockImplementation(async (query) => ({
      period: {
        from: "2026-10-01",
        to: "2026-10-31",
        currency: query.currency,
        periodStatus: "closed" as const,
      },
      openingBalance: "3000.00",
      closingBalance: "2650.00",
      difference: "-350.00",
    }));
  }

  function mockNearZeroCrossing(daysAhead = 10) {
    mockPositiveEndpoints();
    mocked.anomalies.mockImplementation(async (query) => ({
      currency: query.currency,
      window: { from: "2025-12-01", to: "2026-11-30" },
      lookbackMonths: 12,
      anomalies: [],
    }));
    mocked.forecast.mockImplementation(async (query) => ({
      cached: false,
      forecast: {
        currency: query.currency,
        snapshotDate: "2026-11-15",
        horizonDays: 90,
        seed: 7,
        trajectories: 1000,
        lastTxHash: "hash",
        window: { from: "2026-11-16", to: "2027-02-13" },
        lookbackMonths: 12,
        startBalance: "4200.00",
        groups: [],
        fixedProjections: [],
        variableGroups: [],
        days: [
          {
            date: "2026-11-16",
            p20: "4100.00",
            p50: "4200.00",
            p90: "4300.00",
            income: { p20: "90.00", p50: "120.00", p90: "150.00" },
            expense: { p20: "40.00", p50: "60.00", p90: "80.00" },
          },
          {
            date: "2026-11-30",
            p20: "3950.00",
            p50: "4100.00",
            p90: "4400.00",
            income: { p20: "1900.00", p50: "2300.00", p90: "2700.00" },
            expense: { p20: "1400.00", p50: "1700.00", p90: "2000.00" },
          },
          {
            date: "2026-12-15",
            p20: "3800.00",
            p50: "4100.00",
            p90: "4500.00",
            income: { p20: "4000.00", p50: "4800.00", p90: "5600.00" },
            expense: { p20: "3000.00", p50: "3600.00", p90: "4200.00" },
          },
        ],
        negativeTrajectories: 100,
        probabilityBelowZero: "0.1000",
        zeroCrossing: {
          band: "p50" as const,
          currency: query.currency,
          date: "2026-11-25",
          daysAhead,
        },
      },
    }));
  }

  it("renders the month-closed-worse alert with the previous-complete-month distinction in the composed page", async () => {
    mockMonthClosedWorse();
    mockMatchMedia(true);
    renderPage();
    await screen.findAllByText("Índice de salud financiera");

    const detail = await waitFor(() => {
      const node = [
        ...document.querySelectorAll('[data-part="alert-detail"]'),
      ].find((candidate) =>
        /mes completo anterior/i.test(candidate.textContent ?? ""),
      );
      expect(node).toBeDefined();
      return node!;
    });
    expect(detail.textContent).toMatch(/01\/10\/2026/);
    expect(detail.textContent).toMatch(/31\/10\/2026/);
    expect(detail.textContent).toContain("3000,00");
    expect(detail.textContent).toContain("2650,00");
    expect(detail.textContent).toMatch(/flujo neto del mes en curso/i);
    // The localized indicator label is visible as the alert title.
    expect(
      screen.getByText("El mes cerró peor de lo que empezó"),
    ).toBeTruthy();
  });

  it("escalates the near zero-crossing projection into the critical highlight with the p50 detail", async () => {
    mockNearZeroCrossing(10);
    mockMatchMedia(true);
    renderPage();
    await screen.findAllByText("Índice de salud financiera");

    const banner = await screen.findByRole("alert", {
      name: "Alerta crítica prioritaria",
    });
    expect(banner).toBeTruthy();
    expect(banner.textContent).toContain("Saldo proyectado hacia cero");
    const detail = banner.querySelector('[data-part="critical-alert-detail"]');
    expect(detail?.textContent).toContain("p50");
    expect(detail?.textContent).toMatch(/25\/11\/2026/);
    expect(detail?.textContent).toContain("10 días");
  });

  it("derives no balance alerts when the month closed better and the projection stays positive", async () => {
    mockPositiveEndpoints();
    mockMatchMedia(true);
    renderPage();
    await screen.findAllByText("Índice de salud financiera");

    await waitFor(() => {
      expect(
        document.querySelectorAll('[data-part="alert-detail"]').length,
      ).toBeGreaterThan(0);
    });
    expect(
      screen.queryByText("El mes cerró peor de lo que empezó"),
    ).toBeNull();
    expect(screen.queryByText("Saldo proyectado hacia cero")).toBeNull();
  });

  it("localizes the balance alert details in English without Spanish leakage", async () => {
    await i18n.changeLanguage("en");
    try {
      mockMonthClosedWorse();
      mockMatchMedia(true);
      renderPage();
      await screen.findAllByText("Financial health score");

      const detail = await waitFor(() => {
        const node = [
          ...document.querySelectorAll('[data-part="alert-detail"]'),
        ].find((candidate) =>
          /previous complete month/i.test(candidate.textContent ?? ""),
        );
        expect(node).toBeDefined();
        return node!;
      });
      expect(detail.textContent).not.toMatch(/mes completo anterior/i);
      expect(detail.textContent).toMatch(/net flow/i);
      expect(
        screen.getByText("The month closed worse than it started"),
      ).toBeTruthy();
    } finally {
      await i18n.changeLanguage("es");
    }
  });
});

describe("DiagnosisPage duplicate charge consolidation by concept (financial-diagnosis T19, S9/S20/S21/S26)", () => {
  function combiWireCluster(args: {
    readonly amount: string;
    readonly occurrences: number;
    readonly firstDate: string;
    readonly lastDate: string;
    readonly severity: "low" | "medium" | "high";
    readonly idPrefix: string;
  }) {
    const ids = Array.from(
      { length: args.occurrences },
      (_, index) => `${args.idPrefix}-${index + 1}`,
    );
    return {
      type: "duplicate_charge" as const,
      groupKind: "merchant" as const,
      key: "combi",
      label: "Combi",
      severity: args.severity,
      amount: args.amount,
      occurrences: args.occurrences,
      firstTransactionId: ids[0]!,
      firstDate: args.firstDate,
      secondTransactionId: ids[1] ?? ids[0]!,
      secondDate: args.firstDate,
      lastTransactionId: ids[ids.length - 1]!,
      lastDate: args.lastDate,
      daysApart: 1,
      categoryId: "cat-transport",
      categoryLabel: "Transporte",
      transactionIds: ids,
    };
  }

  /** The reproduced L79 defect: three combi clusters on the wire. */
  function mockCombiThreeClusterEndpoints() {
    mockPositiveEndpoints();
    mocked.anomalies.mockImplementation(async (query) => ({
      currency: query.currency,
      window: { from: "2025-12-01", to: "2026-11-30" },
      lookbackMonths: 12,
      anomalies: [
        combiWireCluster({
          amount: "5.00",
          occurrences: 2,
          firstDate: "2026-10-02",
          lastDate: "2026-10-05",
          severity: "low",
          idPrefix: "tx-c5",
        }),
        combiWireCluster({
          amount: "19.00",
          occurrences: 3,
          firstDate: "2026-11-01",
          lastDate: "2026-11-10",
          severity: "high",
          idPrefix: "tx-c19",
        }),
        combiWireCluster({
          amount: "16.50",
          occurrences: 2,
          firstDate: "2026-09-14",
          lastDate: "2026-09-16",
          severity: "medium",
          idPrefix: "tx-c16",
        }),
      ],
    }));
  }

  it("renders exactly one visible duplicate alert for combi with the per-cluster breakdown in the detail", async () => {
    mockCombiThreeClusterEndpoints();
    mockMatchMedia(true);
    const { container } = renderPage();
    await screen.findAllByText("Índice de salud financiera");

    await waitFor(() => {
      expect(
        container.querySelectorAll("[data-severity]").length,
      ).toBeGreaterThan(0);
    });
    const items = [...container.querySelectorAll("[data-severity]")];
    // One visible alert total — never three combi cards.
    expect(items).toHaveLength(1);
    const combiItems = items.filter((item) =>
      (item.textContent ?? "").includes("Combi"),
    );
    expect(combiItems).toHaveLength(1);
    // The consolidated cluster is critical because one underlying
    // cluster was high — it opens by default exposing the breakdown.
    expect(combiItems[0]!.getAttribute("data-severity")).toBe("critical");

    const detail = await waitFor(() => {
      const node = document.querySelector('[data-part="alert-detail"]');
      expect(node?.textContent ?? "").toMatch(/3 patrones/);
      return node!;
    });
    expect(detail.textContent).toContain("Combi");
    // Per-cluster amounts in es-PEN formatting — evidence preserved.
    expect(detail.textContent).toContain("5,00");
    expect(detail.textContent).toContain("19,00");
    expect(detail.textContent).toContain("16,50");
    expect(detail.textContent).toMatch(/categoría: transporte/i);
  });

  it("shows one concept-level combi alert in the critical highlight without repetition", async () => {
    mockCombiThreeClusterEndpoints();
    mockMatchMedia(true);
    renderPage();
    await screen.findAllByText("Índice de salud financiera");

    const banner = await screen.findByRole("alert", {
      name: "Alerta crítica prioritaria",
    });
    // Exactly one critical alert exists — the consolidated combi — so
    // no multi-count text and no repeated combi entries.
    expect(banner.textContent).not.toMatch(/\d+ alertas críticas/);
    const combiMentions = banner.textContent?.match(/Combi/g) ?? [];
    expect(combiMentions.length).toBeGreaterThanOrEqual(1);
    const detail = banner.querySelector('[data-part="critical-alert-detail"]');
    expect(detail?.textContent).toMatch(/3 patrones/);
  });

  it("localizes the consolidated duplicate detail in English without Spanish leakage", async () => {
    await i18n.changeLanguage("en");
    try {
      mockCombiThreeClusterEndpoints();
      mockMatchMedia(true);
      renderPage();
      await screen.findAllByText("Financial health score");

      const detail = await waitFor(() => {
        const node = document.querySelector('[data-part="alert-detail"]');
        expect(node?.textContent ?? "").toMatch(/3 patterns/);
        return node!;
      });
      expect(detail.textContent).not.toMatch(/patrones/);
      expect(detail.textContent).not.toMatch(/cargos repetidos/i);
      expect(detail.textContent).toContain("Combi");
      // Backend merchant/category labels are user data: raw in English.
      expect(detail.textContent).toMatch(/category: transporte/i);
    } finally {
      await i18n.changeLanguage("es");
    }
  });
});
