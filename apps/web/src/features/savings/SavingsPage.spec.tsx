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
import { ThemeModeProvider } from "../../theme-mode";
import { listAccounts } from "../ledger/api";
import { createTransactionOrQueue } from "../ledger/offline/create-or-queue";
import { formatReportAmount } from "../reports/format";
import type { AccountView } from "../ledger/types";
import {
  createGoal,
  deleteGoal,
  distributeSavings,
  fetchGoals,
  fetchSavingsSummary,
  patchSavingsPlan,
  updateGoal,
  type GoalView,
  type SavingsSummaryView,
} from "./api";
import { SavingsPage } from "./SavingsPage";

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
    await importOriginal<
      typeof import("../ledger/offline/create-or-queue")
    >();
  return {
    createTransactionOrQueue: vi.fn(),
    toPendingView: original.toPendingView,
  };
});

vi.mock("./api", () => ({
  fetchSavingsSummary: vi.fn(),
  patchSavingsPlan: vi.fn(async () => ({})),
  distributeSavings: vi.fn(async () => ({ transactions: [] })),
  fetchGoals: vi.fn(async () => []),
  createGoal: vi.fn(),
  updateGoal: vi.fn(),
  deleteGoal: vi.fn(),
}));

const SUMMARY: SavingsSummaryView = {
  currency: "PEN",
  targetPercent: 10,
  excludedAccounts: [],
  recommendation: {
    recommendedPercent: 10,
    recommendedMinor: "50000",
    basis: "reference",
    monthsWithData: 0,
  },
  accounts: [
    {
      accountId: "sav-1",
      name: "Independencia Financiera",
      balanceMinor: "100000",
      percent: 40,
      suggestedThisMonthMinor: "20000",
      transferredThisMonthMinor: "5000",
    },
    {
      accountId: "sav-2",
      name: "Millonaria",
      balanceMinor: "0",
      percent: 30,
      suggestedThisMonthMinor: "15000",
      transferredThisMonthMinor: "0",
    },
    {
      accountId: "sav-3",
      name: "Año Sabático",
      balanceMinor: "0",
      percent: 10,
      suggestedThisMonthMinor: "5000",
      transferredThisMonthMinor: "0",
    },
    {
      accountId: "sav-4",
      name: "Compras Grandes",
      balanceMinor: "0",
      percent: 10,
      suggestedThisMonthMinor: "5000",
      transferredThisMonthMinor: "0",
    },
    {
      accountId: "sav-5",
      name: "Generosidad",
      balanceMinor: "0",
      percent: 5,
      suggestedThisMonthMinor: "2500",
      transferredThisMonthMinor: "0",
    },
    {
      accountId: "sav-6",
      name: "Impuestos",
      balanceMinor: "0",
      percent: 5,
      suggestedThisMonthMinor: "2500",
      transferredThisMonthMinor: "0",
    },
  ],
};

const GOALS: GoalView[] = [
  {
    id: "goal-1",
    name: "Viaje",
    accountId: "sav-3",
    accountName: "Año Sabático",
    currency: "PEN",
    target: "2000.00",
    deadline: "2027-12-31",
    progress: "500.00",
    remaining: "1500.00",
    progressPercent: 25,
    reached: false,
  },
];

const SOURCE_ACCOUNTS: AccountView[] = [
  {
    id: "acc-1",
    workspaceId: "ws-1",
    name: "Cuenta corriente",
    currency: "PEN",
    kind: "bank",
    initialBalance: "0.00",
    archivedAt: null,
  },
  {
    id: "acc-2",
    workspaceId: "ws-1",
    name: "Billetera",
    currency: "PEN",
    kind: "cash",
    initialBalance: "0.00",
    archivedAt: null,
  },
  // Savings accounts must not appear as transfer sources.
  {
    id: "sav-1",
    workspaceId: "ws-1",
    name: "Independencia Financiera",
    currency: "PEN",
    kind: "savings",
    initialBalance: "0.00",
    archivedAt: null,
  },
];

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ThemeModeProvider>
        <SavingsPage />
      </ThemeModeProvider>
    </QueryClientProvider>,
  );
}

/** jsdom cannot measure clipping; inspect the emotion rule generated for the element. */
function generatedCssFor(element: Element): string {
  const cls = [...element.classList].find((item) => item.startsWith("css-"));
  if (!cls) throw new Error("element has no generated style class");
  const allCss = [...document.querySelectorAll("style")]
    .map((style) => style.textContent ?? "")
    .join("\n");
  return [...allCss.matchAll(new RegExp(`\\.${cls}\\{[^}]*\\}`, "g"))]
    .map((match) => match[0])
    .join("\n");
}

function mockMatchMedia(matches: boolean) {
  window.matchMedia = vi.fn().mockImplementation(
    (query: string): MediaQueryList => ({
      matches: query.includes("min-width") ? matches : false,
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

async function selectComboboxOption(
  dialog: HTMLElement,
  comboboxName: string,
  optionName: RegExp,
) {
  fireEvent.mouseDown(
    within(dialog).getByRole("combobox", { name: comboboxName }),
  );
  const listbox = await screen.findByRole("listbox");
  fireEvent.click(
    within(listbox).getByRole("option", { name: optionName }),
  );
}

/** Intl currency output carries NBSP; RTL normalizes it to a space in
 * the DOM, so expectations collapse whitespace the same way. */
function expectedAmount(decimal: string, currency: string): string {
  return formatReportAmount(decimal, currency, "es").replace(/\s+/g, " ");
}

beforeAll(async () => {
  await i18n.changeLanguage("es");
});

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mockMatchMedia(true); // desktop → table layout
  vi.mocked(fetchSavingsSummary).mockResolvedValue(SUMMARY);
  vi.mocked(createTransactionOrQueue).mockResolvedValue({
    id: "tx-1",
  } as never);
  vi.mocked(distributeSavings).mockResolvedValue({} as never);
  vi.mocked(patchSavingsPlan).mockResolvedValue({} as never);
  vi.mocked(listAccounts).mockResolvedValue(SOURCE_ACCOUNTS);
  vi.mocked(fetchGoals).mockResolvedValue(GOALS);
  vi.mocked(createGoal).mockResolvedValue(GOALS[0]!);
  vi.mocked(updateGoal).mockResolvedValue(GOALS[0]!);
  vi.mocked(deleteGoal).mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  window.location.hash = "";
});

describe("SavingsPage grid (savings-plan T5, S5)", () => {
  it("renders the six savings accounts with balance, percent, suggested and transferred columns", async () => {
    renderPage();

    const table = await screen.findByRole("table");
    const headers = within(table)
      .getAllByRole("columnheader")
      .map((cell) => cell.textContent);
    expect(headers).toEqual([
      "Cuenta",
      "Saldo actual",
      "% configurado",
      "Sugerido del mes",
      "Transferido del mes",
      "Acciones",
    ]);

    for (const account of SUMMARY.accounts) {
      const row = within(table).getByRole("row", {
        name: new RegExp(account.name),
      });
      const balance = expectedAmount(
        `${(Number(account.balanceMinor) / 100).toFixed(2)}`,
        SUMMARY.currency,
      );
      expect(
        within(row).getAllByText(balance).length,
      ).toBeGreaterThan(0);
      expect(
        within(row).getByText(`${account.percent}%`),
      ).toBeTruthy();
      const suggested = expectedAmount(
        `${(Number(account.suggestedThisMonthMinor) / 100).toFixed(2)}`,
        SUMMARY.currency,
      );
      expect(within(row).getAllByText(suggested).length).toBeGreaterThan(0);
    }
  });

  it("shows the recommendation block with the basis label", async () => {
    renderPage();

    expect(
      await screen.findByText("Recomendación del mes"),
    ).toBeTruthy();
    expect(screen.getByText(/% objetivo/)).toBeTruthy();
  });
});

describe("SavingsPage actions (savings-plan T5, S6)", () => {
  it("reserves real top headroom inside the config dialog so the target-percent label is not clipped (T8, S8)", async () => {
    renderPage();

    fireEvent.click(
      await screen.findByRole("button", { name: "Configurar" }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByLabelText("% objetivo de ahorro")).toBeTruthy();

    const fields = dialog.querySelector('[data-part="savings-config-dialog-fields"]');
    expect(fields).toBeTruthy();
    expect(generatedCssFor(fields!)).toMatch(/padding-top:[1-9][\d.]*px/);
  });

  it("posts the distribute body on mass transfer confirm", async () => {
    renderPage();

    fireEvent.click(
      await screen.findByRole("button", { name: "Transferencia masiva" }),
    );
    const dialog = await screen.findByRole("dialog");
    await selectComboboxOption(dialog, "Cuenta origen", /Cuenta corriente/);
    fireEvent.change(within(dialog).getByLabelText("Monto"), {
      target: { value: "100" },
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Distribuir" }),
    );

    await waitFor(() => {
      expect(distributeSavings).toHaveBeenCalledWith(
        expect.objectContaining({
          sourceAccountId: "acc-1",
          amountMinor: 10000,
        }),
      );
    });
  });

  it("posts the plan patch with every percentage and the target percent", async () => {
    renderPage();

    fireEvent.click(
      await screen.findByRole("button", { name: "Configurar" }),
    );
    const dialog = await screen.findByRole("dialog");
    const targetInput = within(dialog).getByLabelText(
      "% objetivo de ahorro",
    );
    fireEvent.change(targetInput, { target: { value: "15" } });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Guardar" }),
    );

    await waitFor(() => {
      expect(patchSavingsPlan).toHaveBeenCalledWith({
        targetPercent: 15,
        percentages: SUMMARY.accounts.map((account) => ({
          accountId: account.accountId,
          percent: account.percent,
        })),
      });
    });
  });

  it("blocks the plan patch client-side when the percentages do not sum 100", async () => {
    renderPage();

    fireEvent.click(
      await screen.findByRole("button", { name: "Configurar" }),
    );
    const dialog = await screen.findByRole("dialog");
    const firstPercent = within(dialog).getByLabelText(
      "Independencia Financiera",
    );
    fireEvent.change(firstPercent, { target: { value: "50" } });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Guardar" }),
    );

    expect(
      await within(dialog).findByText(/deben sumar 100%/),
    ).toBeTruthy();
    expect(patchSavingsPlan).not.toHaveBeenCalled();
  });

  it("posts a transfer transaction on individual transfer confirm", async () => {
    renderPage();

    const table = await screen.findByRole("table");
    const row = within(table).getByRole("row", {
      name: /Independencia Financiera/,
    });
    fireEvent.click(
      within(row).getByRole("button", { name: "Transferir" }),
    );
    const dialog = await screen.findByRole("dialog");
    await selectComboboxOption(dialog, "Cuenta origen", /Cuenta corriente/);
    fireEvent.change(within(dialog).getByLabelText("Monto"), {
      target: { value: "50" },
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Transferir" }),
    );

    await waitFor(() => {
      expect(createTransactionOrQueue).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "transfer",
          accountId: "acc-1",
          destinationAccountId: "sav-1",
          amount: "50",
          currency: "PEN",
          categoryId: null,
        }),
      );
    });
  });
});

describe("SavingsPage goals (analytics-insights T9, S6)", () => {
  it("renders each goal with its account, target and progress", async () => {
    renderPage();

    expect(await screen.findByText("Metas de ahorro")).toBeTruthy();
    expect(await screen.findByText("Viaje")).toBeTruthy();
    expect(screen.getAllByText(/Año Sabático/).length).toBeGreaterThan(0);
    const expectedTarget = expectedAmount("2000.00", "PEN");
    const expectedProgress = expectedAmount("500.00", "PEN");
    expect(
      screen.getByText(`${expectedProgress} / ${expectedTarget}`),
    ).toBeTruthy();
    expect(screen.getByText("25%")).toBeTruthy();
  });

  it("posts the create-goal payload from the dialog", async () => {
    renderPage();

    fireEvent.click(
      await screen.findByRole("button", { name: "Nueva meta" }),
    );
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Nombre"), {
      target: { value: "Independizarme" },
    });
    await selectComboboxOption(
      dialog,
      "Cuenta de ahorro",
      /Año Sabático/,
    );
    fireEvent.change(within(dialog).getByLabelText("Monto objetivo"), {
      target: { value: "3000.50" },
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Guardar" }),
    );

    await waitFor(() => {
      expect(createGoal).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Independizarme",
          accountId: "sav-3",
          target: "3000.50",
        }),
      );
    });
  });

  it("deletes a goal through its delete action", async () => {
    renderPage();

    fireEvent.click(
      await screen.findByRole("button", { name: /Eliminar meta Viaje/ }),
    );

    await waitFor(() => {
      expect(deleteGoal).toHaveBeenCalledWith("goal-1", expect.anything());
    });
  });
});
