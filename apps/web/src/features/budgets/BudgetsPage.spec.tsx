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
import { formatReportAmount } from "../reports/format";
import {
  createBudgetEntry,
  deleteBudgetEntry,
  fetchBudgetEntries,
  fetchBudgetSummary,
  updateBudgetEntry,
  type BudgetEntryView,
  type BudgetSummaryView,
} from "./api";
import { BudgetsPage } from "./BudgetsPage";

vi.mock("../ledger/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("../ledger/api")>();
  return {
    ...original,
    listTransactions: vi.fn(async () => []),
    fetchBalance: vi.fn(async () => []),
    listAccounts: vi.fn(async () => []),
    listCategories: vi.fn(async () => [
      {
        id: "cat-1",
        key: "hogar",
        label: "Hogar",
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
      {
        id: "cur-usd",
        workspaceId: "ws-1",
        code: "USD",
        nameEn: "US Dollar",
        nameEs: "Dólar estadounidense",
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
  fetchBudgetEntries: vi.fn(),
  fetchBudgetSummary: vi.fn(),
  fetchBudgetProjection: vi.fn(),
  createBudgetEntry: vi.fn(),
  updateBudgetEntry: vi.fn(),
  deleteBudgetEntry: vi.fn(),
}));

function entry(partial: Partial<BudgetEntryView> & Pick<BudgetEntryView, "id" | "type" | "concept">): BudgetEntryView {
  return {
    categoryId: null,
    frequency: "monthly",
    currency: "PEN",
    amount: "100.00",
    monthlyAmount: "100.00",
    annualAmount: "1200.00",
    notes: null,
    ...partial,
  };
}

const ENTRIES: BudgetEntryView[] = [
  entry({
    id: "e1",
    type: "income",
    concept: "Sueldo",
    frequency: "monthly",
    amount: "5000.00",
    monthlyAmount: "5000.00",
    annualAmount: "60000.00",
  }),
  entry({
    id: "e2",
    type: "income",
    concept: "Bono anual",
    frequency: "annual",
    amount: "6000.00",
    monthlyAmount: "500.00",
    annualAmount: "6000.00",
  }),
  entry({
    id: "e3",
    type: "expense",
    concept: "Alquiler",
    categoryId: "cat-1",
    amount: "1500.00",
    monthlyAmount: "1500.00",
    annualAmount: "18000.00",
    notes: "Incluye mantenimiento",
  }),
  entry({
    id: "e4",
    type: "saving",
    concept: "Fondo de emergencia",
    amount: "500.00",
    monthlyAmount: "500.00",
    annualAmount: "6000.00",
  }),
  entry({
    id: "e5",
    type: "debt",
    concept: "Préstamo auto",
    amount: "800.00",
    monthlyAmount: "800.00",
    annualAmount: "9600.00",
  }),
];

const SUMMARY: BudgetSummaryView = {
  currencies: [
    {
      currency: "PEN",
      totals: {
        income: { monthly: "5500.00", annual: "66000.00" },
        expense: { monthly: "1500.00", annual: "18000.00" },
        saving: { monthly: "500.00", annual: "6000.00" },
        debt: { monthly: "800.00", annual: "9600.00" },
      },
    },
  ],
};

/** Outflow-heavy fixture: expense+saving+debt exceed income (INV-PRB-04). */
const DEFICIT_ENTRIES: BudgetEntryView[] = [
  entry({
    id: "d1",
    type: "income",
    concept: "Sueldo",
    amount: "1000.00",
    monthlyAmount: "1000.00",
    annualAmount: "12000.00",
  }),
  entry({
    id: "d2",
    type: "expense",
    concept: "Alquiler",
    amount: "1500.00",
    monthlyAmount: "1500.00",
    annualAmount: "18000.00",
  }),
];

const DEFICIT_SUMMARY: BudgetSummaryView = {
  currencies: [
    {
      currency: "PEN",
      totals: {
        income: { monthly: "1000.00", annual: "12000.00" },
        expense: { monthly: "1500.00", annual: "18000.00" },
        saving: { monthly: "0.00", annual: "0.00" },
        debt: { monthly: "0.00", annual: "0.00" },
      },
    },
  ],
};

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ThemeModeProvider>
        <BudgetsPage />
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
  vi.mocked(fetchBudgetEntries).mockResolvedValue(ENTRIES);
  vi.mocked(fetchBudgetSummary).mockResolvedValue(SUMMARY);
  vi.mocked(createBudgetEntry).mockResolvedValue(ENTRIES[0]!);
  vi.mocked(updateBudgetEntry).mockResolvedValue(ENTRIES[0]!);
  vi.mocked(deleteBudgetEntry).mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  window.location.hash = "";
});

describe("BudgetsPage sections (annual-budget T6, S2)", () => {
  it("renders the four type sections grouping their entries", async () => {
    renderPage();

    const income = await screen.findByRole("region", { name: "Ingresos" });
    expect(within(income).getByText("Sueldo")).toBeTruthy();
    expect(within(income).getByText("Bono anual")).toBeTruthy();
    expect(within(income).queryByText("Alquiler")).toBeNull();

    const expense = screen.getByRole("region", { name: "Gastos" });
    expect(within(expense).getByText("Alquiler")).toBeTruthy();
    // The category label resolves through the ledger catalog.
    expect(within(expense).getByText("Hogar")).toBeTruthy();
    expect(within(expense).getByText("Incluye mantenimiento")).toBeTruthy();

    const saving = screen.getByRole("region", { name: "Ahorro" });
    expect(within(saving).getByText("Fondo de emergencia")).toBeTruthy();

    const debt = screen.getByRole("region", { name: "Deuda" });
    expect(within(debt).getByText("Préstamo auto")).toBeTruthy();
  });

  it("shows per-currency monthly and annual subtotals inside each section", async () => {
    renderPage();

    const income = await screen.findByRole("region", { name: "Ingresos" });
    expect(within(income).getByText(/Subtotal PEN/)).toBeTruthy();
    // 5000 monthly + 500 normalized monthly of the annual bonus.
    expect(
      within(income).getAllByText(expectedAmount("5500.00", "PEN")).length,
    ).toBeGreaterThan(0);
    expect(
      within(income).getAllByText(expectedAmount("66000.00", "PEN")).length,
    ).toBeGreaterThan(0);
  });

  it("hides the saving and debt sections when they have no entries (INV-PRB-03)", async () => {
    vi.mocked(fetchBudgetEntries).mockResolvedValue(
      ENTRIES.filter((e) => e.type === "income" || e.type === "expense"),
    );
    renderPage();

    await screen.findByRole("region", { name: "Ingresos" });
    expect(screen.queryByRole("region", { name: "Ahorro" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Deuda" })).toBeNull();
  });

  it("shows the saving and debt sections when entries of those types exist", async () => {
    renderPage();

    expect(
      await screen.findByRole("region", { name: "Ahorro" }),
    ).toBeTruthy();
    expect(screen.getByRole("region", { name: "Deuda" })).toBeTruthy();
  });

  it("always renders the income and expense sections, with an empty state when they have no entries", async () => {
    vi.mocked(fetchBudgetEntries).mockResolvedValue([]);
    vi.mocked(fetchBudgetSummary).mockResolvedValue({ currencies: [] });
    renderPage();

    const income = await screen.findByRole("region", { name: "Ingresos" });
    expect(
      within(income).getByText("Sin partidas de este tipo todavía."),
    ).toBeTruthy();
    const expense = screen.getByRole("region", { name: "Gastos" });
    expect(
      within(expense).getByText("Sin partidas de este tipo todavía."),
    ).toBeTruthy();
  });
});

describe("BudgetsPage summary (annual-budget T6, S3)", () => {
  it("shows monthly and annual normalized totals per currency", async () => {
    renderPage();

    const summary = await screen.findByRole("region", {
      name: "Resumen ejecutivo",
    });
    const incomeRow = within(summary).getByRole("row", { name: /Ingresos/ });
    expect(
      within(incomeRow).getByText(expectedAmount("5500.00", "PEN")),
    ).toBeTruthy();
    expect(
      within(incomeRow).getByText(expectedAmount("66000.00", "PEN")),
    ).toBeTruthy();
  });

  it("shows the net flow row as income minus expense, saving and debt", async () => {
    renderPage();

    const summary = await screen.findByRole("region", {
      name: "Resumen ejecutivo",
    });
    const netRow = within(summary).getByRole("row", { name: /Flujo neto/ });
    // 5500 − 1500 − 500 − 800 = 2700 monthly; 66000 − 18000 − 6000 − 9600 = 32400 annual.
    expect(
      within(netRow).getByText(expectedAmount("2700.00", "PEN")),
    ).toBeTruthy();
    expect(
      within(netRow).getByText(expectedAmount("32400.00", "PEN")),
    ).toBeTruthy();
  });

  it("hides the saving and debt summary rows when those types have no entries, keeping income and expense", async () => {
    vi.mocked(fetchBudgetEntries).mockResolvedValue(
      ENTRIES.filter((e) => e.type === "income" || e.type === "expense"),
    );
    renderPage();

    const summary = await screen.findByRole("region", {
      name: "Resumen ejecutivo",
    });
    expect(
      within(summary).getByRole("row", { name: /Ingresos/ }),
    ).toBeTruthy();
    expect(
      within(summary).getByRole("row", { name: /Gastos/ }),
    ).toBeTruthy();
    expect(within(summary).queryByRole("row", { name: /Ahorro/ })).toBeNull();
    expect(within(summary).queryByRole("row", { name: /Deuda/ })).toBeNull();
  });

  it("never mixes currencies: each currency renders its own summary group", async () => {
    vi.mocked(fetchBudgetEntries).mockResolvedValue([
      ...ENTRIES,
      entry({
        id: "e6",
        type: "income",
        concept: "Freelance USD",
        currency: "USD",
        amount: "400.00",
        monthlyAmount: "400.00",
        annualAmount: "4800.00",
      }),
    ]);
    vi.mocked(fetchBudgetSummary).mockResolvedValue({
      currencies: [
        SUMMARY.currencies[0]!,
        {
          currency: "USD",
          totals: {
            income: { monthly: "400.00", annual: "4800.00" },
            expense: { monthly: "0.00", annual: "0.00" },
            saving: { monthly: "0.00", annual: "0.00" },
            debt: { monthly: "0.00", annual: "0.00" },
          },
        },
      ],
    });
    renderPage();

    const summary = await screen.findByRole("region", {
      name: "Resumen ejecutivo",
    });
    const usdGroup = within(summary).getByRole("group", { name: "USD" });
    const usdRow = within(usdGroup).getByRole("row", { name: /Ingresos/ });
    expect(
      within(usdRow).getByText(expectedAmount("400.00", "USD")),
    ).toBeTruthy();
    // The PEN income row keeps its own totals — never consolidated.
    const penGroup = within(summary).getByRole("group", { name: "PEN" });
    const penRow = within(penGroup).getByRole("row", { name: /Ingresos/ });
    expect(
      within(penRow).getByText(expectedAmount("5500.00", "PEN")),
    ).toBeTruthy();
  });

  it("shows a non-blocking informational warning when outflow exceeds income (INV-PRB-04)", async () => {
    vi.mocked(fetchBudgetEntries).mockResolvedValue(DEFICIT_ENTRIES);
    vi.mocked(fetchBudgetSummary).mockResolvedValue(DEFICIT_SUMMARY);
    renderPage();

    const summary = await screen.findByRole("region", {
      name: "Resumen ejecutivo",
    });
    expect(
      await within(summary).findByRole("alert"),
    ).toBeTruthy();
    expect(
      within(summary).getByText(/superan los ingresos/),
    ).toBeTruthy();
  });

  it("shows no warning when income covers the planned outflow", async () => {
    renderPage();

    const summary = await screen.findByRole("region", {
      name: "Resumen ejecutivo",
    });
    await within(summary).findByRole("row", { name: /Ingresos/ });
    expect(within(summary).queryByRole("alert")).toBeNull();
  });
});

describe("BudgetsPage CRUD (annual-budget T6, S1)", () => {
  it("reserves real top headroom inside the entry dialog so the Tipo label is not clipped (T8, S7)", async () => {
    renderPage();

    fireEvent.click(
      await screen.findByRole("button", { name: "Nueva partida" }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("combobox", { name: "Tipo" })).toBeTruthy();

    const fields = dialog.querySelector('[data-part="budget-entry-dialog-fields"]');
    expect(fields).toBeTruthy();
    expect(generatedCssFor(fields!)).toMatch(/padding-top:[1-9][\d.]*px/);
  });

  it("creates an entry through the dialog", async () => {
    renderPage();

    fireEvent.click(
      await screen.findByRole("button", { name: "Nueva partida" }),
    );
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Concepto"), {
      target: { value: "Freelance" },
    });
    fireEvent.change(within(dialog).getByLabelText("Monto"), {
      target: { value: "300" },
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Guardar" }),
    );

    await waitFor(() => {
      expect(createBudgetEntry).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "income",
          concept: "Freelance",
          frequency: "monthly",
          currency: "PEN",
          amount: "300",
          categoryId: null,
          notes: null,
        }),
      );
    });
  });

  it("creates a saving entry with category, annual frequency and notes", async () => {
    renderPage();

    fireEvent.click(
      await screen.findByRole("button", { name: "Nueva partida" }),
    );
    const dialog = await screen.findByRole("dialog");
    await selectComboboxOption(dialog, "Tipo", /^Ahorro$/);
    await selectComboboxOption(dialog, "Categoría", /Hogar/);
    await selectComboboxOption(dialog, "Frecuencia", /^Anual$/);
    fireEvent.change(within(dialog).getByLabelText("Concepto"), {
      target: { value: "Vacaciones" },
    });
    fireEvent.change(within(dialog).getByLabelText("Monto"), {
      target: { value: "1200.50" },
    });
    fireEvent.change(within(dialog).getByLabelText(/^Observaciones/), {
      target: { value: "Verano" },
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Guardar" }),
    );

    await waitFor(() => {
      expect(createBudgetEntry).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "saving",
          categoryId: "cat-1",
          concept: "Vacaciones",
          frequency: "annual",
          amount: "1200.50",
          notes: "Verano",
        }),
      );
    });
  });

  it("edits an entry through the edit dialog", async () => {
    renderPage();

    fireEvent.click(
      await screen.findByRole("button", { name: /Editar partida Sueldo/ }),
    );
    const dialog = await screen.findByRole("dialog");
    const concept = within(dialog).getByLabelText("Concepto");
    expect((concept as HTMLInputElement).value).toBe("Sueldo");
    fireEvent.change(concept, { target: { value: "Sueldo nuevo" } });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Guardar" }),
    );

    await waitFor(() => {
      expect(updateBudgetEntry).toHaveBeenCalledWith(
        "e1",
        expect.objectContaining({ concept: "Sueldo nuevo" }),
      );
    });
  });

  it("deletes an entry after confirmation", async () => {
    renderPage();

    fireEvent.click(
      await screen.findByRole("button", { name: /Eliminar partida Sueldo/ }),
    );
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Eliminar" }),
    );

    await waitFor(() => {
      expect(deleteBudgetEntry).toHaveBeenCalledWith("e1", expect.anything());
    });
  });

  it("does not delete when the confirmation is cancelled", async () => {
    renderPage();

    fireEvent.click(
      await screen.findByRole("button", { name: /Eliminar partida Sueldo/ }),
    );
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Cancelar" }),
    );

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(deleteBudgetEntry).not.toHaveBeenCalled();
  });
});
