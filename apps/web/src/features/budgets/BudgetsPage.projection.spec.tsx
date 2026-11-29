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
import {
  createBudgetEntry,
  deleteBudgetEntry,
  fetchBudgetEntries,
  fetchBudgetProjection,
  fetchBudgetSummary,
  updateBudgetEntry,
  type BudgetEntryView,
  type BudgetProjectionView,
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

function entry(
  partial: Partial<BudgetEntryView> &
    Pick<BudgetEntryView, "id" | "type" | "concept">,
): BudgetEntryView {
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

/** Existing manual entries: "Sueldo" income and "Alquiler" expense
 * overlap with the proposed projection lines. */
const ENTRIES: BudgetEntryView[] = [
  entry({ id: "e1", type: "income", concept: "Sueldo" }),
  entry({ id: "e3", type: "expense", concept: "Alquiler", categoryId: "cat-1" }),
];

const SUMMARY: BudgetSummaryView = { currencies: [] };

const PROJECTION: BudgetProjectionView = {
  currency: "PEN",
  windowMonths: 6,
  window: { from: "2025-01-01", to: "2025-06-30" },
  insufficientData: false,
  uncategorizedRatioPercent: 0,
  warnings: ["savings_debt_not_projected"],
  entries: [
    {
      type: "income",
      categoryId: null,
      concept: "Sueldo",
      frequency: "monthly",
      currency: "PEN",
      amount: "5000.00",
      source: "recurring",
      confidence: "high",
      sampleSize: 6,
    },
    {
      type: "expense",
      categoryId: "cat-1",
      concept: "Alquiler",
      frequency: "monthly",
      currency: "PEN",
      amount: "1500.00",
      source: "recurring",
      confidence: "medium",
      sampleSize: 4,
    },
    {
      type: "expense",
      categoryId: "cat-1",
      concept: "Hogar variable",
      frequency: "monthly",
      currency: "PEN",
      amount: "320.00",
      source: "category_average",
      confidence: "low",
      sampleSize: 6,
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

async function openReviewDialog(): Promise<HTMLElement> {
  fireEvent.click(
    await screen.findByRole("button", { name: "Generar proyección" }),
  );
  return await screen.findByRole("dialog");
}

beforeAll(async () => {
  await i18n.changeLanguage("es");
});

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mockMatchMedia(true);
  vi.mocked(fetchBudgetEntries).mockResolvedValue(ENTRIES);
  vi.mocked(fetchBudgetSummary).mockResolvedValue(SUMMARY);
  vi.mocked(fetchBudgetProjection).mockResolvedValue(PROJECTION);
  vi.mocked(createBudgetEntry).mockResolvedValue(ENTRIES[0]!);
  vi.mocked(updateBudgetEntry).mockResolvedValue(ENTRIES[0]!);
  vi.mocked(deleteBudgetEntry).mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  window.location.hash = "";
});

describe("BudgetsPage projection review (projected-budget T4, S8)", () => {
  it("fetches the projection for the default currency and renders entries grouped by type", async () => {
    renderPage();

    const dialog = await openReviewDialog();

    expect(fetchBudgetProjection).toHaveBeenCalledWith(
      expect.objectContaining({ currency: "PEN" }),
    );
    const incomeGroup = await within(dialog).findByRole("group", {
      name: /Ingresos propuestos/,
    });
    expect(within(incomeGroup).getByText("Sueldo")).toBeTruthy();
    expect(within(incomeGroup).queryByText("Alquiler")).toBeNull();

    const expenseGroup = within(dialog).getByRole("group", {
      name: /Gastos propuestos/,
    });
    expect(within(expenseGroup).getByText("Alquiler")).toBeTruthy();
    expect(within(expenseGroup).getByText("Hogar variable")).toBeTruthy();
  });

  it("shows confidence badges, source and sample size per line", async () => {
    renderPage();

    const dialog = await openReviewDialog();
    await within(dialog).findByText("Sueldo");

    expect(within(dialog).getByText("Confianza alta")).toBeTruthy();
    expect(within(dialog).getByText("Confianza media")).toBeTruthy();
    expect(within(dialog).getByText("Confianza baja")).toBeTruthy();
    expect(within(dialog).getAllByText("Flujo recurrente").length).toBe(2);
    expect(within(dialog).getByText("Promedio por categoría")).toBeTruthy();
    expect(within(dialog).getAllByText("6 muestras").length).toBe(2);
    expect(within(dialog).getByText("4 muestras")).toBeTruthy();
  });

  it("declares that saving and debt are not projected (INV-PRB-09)", async () => {
    renderPage();

    const dialog = await openReviewDialog();
    expect(
      await within(dialog).findByText(/ahorro y la deuda no se proyectan/),
    ).toBeTruthy();
  });

  it("warns non-blockingly on lines overlapping an existing manual entry", async () => {
    renderPage();

    const dialog = await openReviewDialog();
    const incomeGroup = await within(dialog).findByRole("group", {
      name: /Ingresos propuestos/,
    });
    // "Sueldo" already exists as a manual income entry.
    expect(
      within(incomeGroup).getByText(/Ya existe una partida con este concepto/),
    ).toBeTruthy();
    // "Hogar variable" does not overlap anything.
    const expenseGroup = within(dialog).getByRole("group", {
      name: /Gastos propuestos/,
    });
    const overlapWarnings = within(expenseGroup).getAllByText(
      /Ya existe una partida con este concepto/,
    );
    // Only "Alquiler" overlaps inside the expense group.
    expect(overlapWarnings.length).toBe(1);
    // The warning never blocks: the apply action stays available.
    expect(
      within(dialog).getByRole("button", { name: "Aplicar selección" }),
    ).toBeTruthy();
  });

  it("applies only the accepted entries through the entries endpoint", async () => {
    renderPage();

    const dialog = await openReviewDialog();
    await within(dialog).findByText("Hogar variable");
    fireEvent.click(
      within(dialog).getByRole("checkbox", {
        name: /Incluir partida Hogar variable/,
      }),
    );
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Aplicar selección" }),
    );

    await waitFor(() => {
      expect(createBudgetEntry).toHaveBeenCalledTimes(2);
    });
    expect(createBudgetEntry).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "income",
        concept: "Sueldo",
        frequency: "monthly",
        currency: "PEN",
        amount: "5000.00",
        categoryId: null,
      }),
    );
    expect(createBudgetEntry).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "expense",
        concept: "Alquiler",
        categoryId: "cat-1",
        amount: "1500.00",
      }),
    );
    expect(createBudgetEntry).not.toHaveBeenCalledWith(
      expect.objectContaining({ concept: "Hogar variable" }),
    );
  });

  it("applies the edited amount instead of the proposed one", async () => {
    renderPage();

    const dialog = await openReviewDialog();
    const amountInput = await within(dialog).findByLabelText(
      /Monto de Sueldo/,
    );
    fireEvent.change(amountInput, { target: { value: "5100" } });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Aplicar selección" }),
    );

    await waitFor(() => {
      expect(createBudgetEntry).toHaveBeenCalledWith(
        expect.objectContaining({ concept: "Sueldo", amount: "5100" }),
      );
    });
  });

  it("closes the review and refreshes the budget queries after applying", async () => {
    renderPage();

    const dialog = await openReviewDialog();
    await within(dialog).findByText("Sueldo");
    vi.mocked(fetchBudgetEntries).mockClear();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Aplicar selección" }),
    );

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    await waitFor(() => {
      expect(fetchBudgetEntries).toHaveBeenCalled();
    });
  });

  it("shows the insufficient-data state without inventing numbers", async () => {
    vi.mocked(fetchBudgetProjection).mockResolvedValue({
      ...PROJECTION,
      insufficientData: true,
      entries: [],
      warnings: ["insufficient_data", "savings_debt_not_projected"],
    });
    renderPage();

    const dialog = await openReviewDialog();
    expect(
      await within(dialog).findByText(/no hay datos suficientes/),
    ).toBeTruthy();
    expect(
      within(dialog).queryByRole("button", { name: "Aplicar selección" }),
    ).toBeNull();
    // No invented figures: no line amount inputs at all.
    expect(within(dialog).queryAllByRole("textbox").length).toBe(0);
  });

  it("shows the uncategorized-ratio warning when the API reports it", async () => {
    vi.mocked(fetchBudgetProjection).mockResolvedValue({
      ...PROJECTION,
      uncategorizedRatioPercent: 45,
      warnings: [
        "high_uncategorized_ratio",
        "savings_debt_not_projected",
      ],
    });
    renderPage();

    const dialog = await openReviewDialog();
    expect(
      await within(dialog).findByText(/45%/),
    ).toBeTruthy();
    expect(
      within(dialog).getByText(/sin categoría/),
    ).toBeTruthy();
  });

  it("declares low confidence when the history window is short", async () => {
    vi.mocked(fetchBudgetProjection).mockResolvedValue({
      ...PROJECTION,
      warnings: ["short_history", "savings_debt_not_projected"],
    });
    renderPage();

    const dialog = await openReviewDialog();
    expect(
      await within(dialog).findByText(/ventana de datos es corta/),
    ).toBeTruthy();
  });

  it("does not apply anything when the review is cancelled", async () => {
    renderPage();

    const dialog = await openReviewDialog();
    await within(dialog).findByText("Sueldo");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Cancelar" }),
    );

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(createBudgetEntry).not.toHaveBeenCalled();
  });
});
