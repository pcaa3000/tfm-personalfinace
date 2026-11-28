import { describe, expect, it, vi } from "vitest";

import type { Clock, CurrencyTotals } from "../../ledger/index.js";
import {
  DomainError,
  Money,
  WorkspaceId,
  err,
  ok,
} from "../../shared-kernel/index.js";
import type { Debt } from "../domain/debt.js";
import { Debt as DebtEntity } from "../domain/debt.js";
import type { ElasticityView } from "./elasticity.view.js";
import type { RecurringFlowLine } from "./ports/recurring-flows-query.port.js";
import { EvaluateScenarioUseCase } from "./evaluate-scenario.use-case.js";

const wsResult = WorkspaceId.create("ws-sc-1");
if (!wsResult.ok) throw new Error("setup failed");
const ws = wsResult.value;

const clock = (iso: string): Clock => ({ now: () => new Date(iso) });

let seq = 0;
function line(overrides: Partial<RecurringFlowLine> = {}): RecurringFlowLine {
  seq += 1;
  return {
    transactionId: `tx-sc-${seq}`,
    kind: "expense",
    merchant: "bistro",
    categoryId: "cat-rest",
    categoryLabel: "Restaurantes",
    categoryKey: "restaurants",
    amountMinor: 500n,
    businessDate: "2026-08-01",
    ...overrides,
  };
}

function series(
  kind: "income" | "expense",
  merchant: string,
  dates: readonly string[],
  amountMinor: bigint,
): RecurringFlowLine[] {
  return dates.map((businessDate, index) =>
    line({
      transactionId: `tx-${merchant}-${index}`,
      kind,
      merchant,
      amountMinor,
      businessDate,
    }),
  );
}

// Fixed clock 2026-09-15 UTC: lookback [2025-09-15, 2026-09-15] (366
// days), scenario startMonth "2026-10" (the first complete future
// month).
const FIXED_DATES = [
  "2026-04-15",
  "2026-05-15",
  "2026-06-15",
  "2026-07-15",
  "2026-08-15",
  "2026-09-15",
];

const LINES: RecurringFlowLine[] = [
  // Fixed monthly salary 3000.00 → monthly equivalent 3000.00.
  ...series("income", "acme corp", FIXED_DATES, 300_000n),
  // Fixed monthly rent 900.00 → monthly equivalent 900.00.
  ...series("expense", "inquilino", FIXED_DATES, 90_000n),
  // Variable restaurants spend Σ1400.00 over the 366-day window →
  // expected monthly = 1400.00 × 30/366 ≈ 114.75.
  line({
    transactionId: "tx-bistro-1",
    amountMinor: 20_000n,
    businessDate: "2026-07-01",
  }),
  line({
    transactionId: "tx-bistro-2",
    amountMinor: 30_000n,
    businessDate: "2026-07-20",
  }),
  line({
    transactionId: "tx-bistro-3",
    amountMinor: 40_000n,
    businessDate: "2026-08-05",
  }),
  line({
    transactionId: "tx-bistro-4",
    amountMinor: 50_000n,
    businessDate: "2026-09-10",
  }),
];

const ELASTICITY: ElasticityView = {
  currency: "EUR",
  window: { from: "2025-09-01", to: "2026-08-31" },
  lookbackMonths: 12,
  categories: [
    {
      categoryId: "cat-rest",
      key: "restaurants",
      label: "Restaurantes",
      nature: "discretionary",
      elasticity: "flexible",
      confidence: "full",
      flexibility: "55.00",
      suggestedCutCeiling: "150.00",
      typicalMonth: "400.00",
      minMonth: "250.00",
      maxMonth: "550.00",
      monthsObserved: 12,
      monthsInWindow: 12,
      months: [{ month: "2026-08", total: "400.00" }],
    },
  ],
};

function makeDebt(currency: string, minInstallment: string): Debt {
  const balance = Money.create("1000.00", currency);
  const min = Money.create(minInstallment, currency);
  if (!balance.ok || !min.ok) throw new Error("debt setup failed");
  const created = DebtEntity.create({
    id: `debt-${currency}`,
    workspaceId: ws,
    kind: "personal",
    name: `Debt ${currency}`,
    balance: balance.value,
    annualRatePercentUnits: 0,
    minInstallment: min.value,
  });
  if (!created.ok) throw new Error("debt setup failed");
  return created.value;
}

const TOTALS: CurrencyTotals[] = [
  {
    currency: "EUR",
    initialBalanceMinor: 200_000n,
    incomeMinor: 0n,
    expenseMinor: 0n,
  },
];

function makeUseCase(options: {
  lines?: RecurringFlowLine[];
  totals?: CurrencyTotals[];
  elasticity?: ElasticityView;
  elasticityError?: DomainError;
  debts?: Debt[];
  now?: string;
}) {
  const flowsQuery = {
    confirmedFlowLines: vi.fn(async () => options.lines ?? []),
  };
  const elasticity = {
    execute: vi.fn(async () =>
      options.elasticityError
        ? err(options.elasticityError)
        : ok(options.elasticity ?? ELASTICITY),
    ),
  };
  const balanceQuery = {
    sumByCurrency: vi.fn(async () => options.totals ?? TOTALS),
  };
  const debts = {
    list: vi.fn(async () => options.debts ?? [makeDebt("EUR", "50.00")]),
    save: vi.fn(),
    findById: vi.fn(),
    remove: vi.fn(),
  };
  const useCase = new EvaluateScenarioUseCase(
    flowsQuery,
    elasticity,
    balanceQuery,
    debts,
    clock(options.now ?? "2026-09-15T12:00:00Z"),
  );
  return { useCase, flowsQuery, elasticity, balanceQuery, debts };
}

const baseCommand = { workspaceId: ws, currency: "EUR", timezone: "UTC" };

describe("EvaluateScenarioUseCase (analytics-insights T8, S8)", () => {
  it("evaluates an empty scenario as the deterministic baseline over 6 months by default", async () => {
    const { useCase } = makeUseCase({ lines: LINES });

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const view = result.value;
    expect(view.currency).toBe("EUR");
    expect(view.startMonth).toBe("2026-10");
    expect(view.horizonMonths).toBe(6);
    expect(view.months.map((month) => month.month)).toEqual([
      "2026-10",
      "2026-11",
      "2026-12",
      "2027-01",
      "2027-02",
      "2027-03",
    ]);
    // Baseline: +2000.00 −(900.00 + 114.75) −50.00 = +1935.25/month.
    expect(view.baseline).toEqual({
      startBalance: "2000.00",
      monthlyIncome: "3000.00",
      monthlyExpense: "1014.75",
      monthlyDebtMinimum: "50.00",
      floorTarget: "900.00",
      window: { from: "2025-09-15", to: "2026-09-15" },
      lookbackMonths: 12,
    });
    expect(view.months[0]?.balance).toBe("3935.25");
    expect(view.months[0]?.baselineBalance).toBe("3935.25");
    expect(view.months[0]?.delta).toBe("0.00");
    expect(view.months[0]?.attributions).toEqual([]);
    expect(view.viable).toBe(true);
    expect(view.firstBreachedMonth).toBeNull();
  });

  it("projects an installment plan plus a ceiling-clamped cut with per-month attribution", async () => {
    const { useCase } = makeUseCase({ lines: LINES });

    const result = await useCase.execute({
      ...baseCommand,
      horizonMonths: 3,
      installments: [
        {
          label: "laptop",
          amount: "1200.00",
          installments: 12,
          startMonth: "2026-11",
        },
      ],
      cuts: [
        { category: "restaurants", percent: 50, durationMonths: 2 },
      ],
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const view = result.value;

    const resolvedPlan = view.plans[0];
    expect(resolvedPlan).toMatchObject({
      label: "laptop",
      amount: "1200.00",
      installments: 12,
      installmentAmount: "100.00",
      startMonth: "2026-11",
    });
    // Nov–Oct'27 scheduled; only Nov/Jan inside the 3-month horizon.
    expect(
      resolvedPlan?.payments.filter((payment) => payment.inHorizon),
    ).toHaveLength(2);

    const resolvedCut = view.cuts[0];
    expect(resolvedCut).toMatchObject({
      category: "restaurants",
      label: "Restaurantes",
      elasticity: "flexible",
      requestedPercent: 50,
      durationMonths: 2,
      clamped: true,
      appliedCut: "150.00",
      cutCeiling: "150.00",
    });
    // 150.00/400.00 → 37.50% effective.
    expect(resolvedCut?.appliedPercent).toBe(37.5);

    // Oct: the cut is active from the first projection month —
    // 3935.25 + 150.00 = 4085.25, before the plan starts.
    expect(view.months[0]?.balance).toBe("4085.25");
    expect(view.months[0]?.attributions).toEqual([
      {
        source: "cut",
        key: "restaurants",
        label: "Restaurantes",
        delta: "150.00",
      },
    ]);
    // Nov: 5870.50 −100.00 (first installment) +300.00 (two cut
    // months, cumulative) = 6070.50.
    const november = view.months[1];
    expect(november?.balance).toBe("6070.50");
    expect(november?.delta).toBe("200.00");
    expect(november?.attributions).toEqual([
      {
        source: "installment",
        key: "laptop",
        label: "laptop",
        delta: "-100.00",
      },
      {
        source: "cut",
        key: "restaurants",
        label: "Restaurantes",
        delta: "300.00",
      },
    ]);
    // Dec: 7805.75 −200.00 (two installments) +300.00 (the expired
    // cut's relief persists — saved money stays saved) = 7905.75.
    expect(view.months[2]?.balance).toBe("7905.75");
  });

  it("rejects a cut on a category absent from the elasticity surface", async () => {
    const { useCase } = makeUseCase({ lines: LINES });

    const result = await useCase.execute({
      ...baseCommand,
      cuts: [{ category: "crypto", percent: 25, durationMonths: 2 }],
    });

    expect(result).toEqual({
      ok: false,
      error: expect.objectContaining({
        code: "SCENARIO_CATEGORY_UNKNOWN",
      }),
    });
  });

  it.each([[0], [13], [2.5]])(
    "rejects horizonMonths %i as SCENARIO_HORIZON_INVALID",
    async (horizonMonths) => {
      const { useCase } = makeUseCase({ lines: LINES });

      const result = await useCase.execute({ ...baseCommand, horizonMonths });

      expect(result).toEqual({
        ok: false,
        error: expect.objectContaining({
          code: "SCENARIO_HORIZON_INVALID",
        }),
      });
    },
  );

  it("validates every installment-plan field", async () => {
    const { useCase } = makeUseCase({ lines: LINES });
    const plan = {
      label: "x",
      amount: "100.00",
      installments: 6,
      startMonth: "2026-11",
    };

    const zeroAmount = await useCase.execute({
      ...baseCommand,
      installments: [{ ...plan, amount: "0.00" }],
    });
    expect(zeroAmount).toEqual({
      ok: false,
      error: expect.objectContaining({
        code: "SCENARIO_AMOUNT_NOT_POSITIVE",
      }),
    });

    const badAmount = await useCase.execute({
      ...baseCommand,
      installments: [{ ...plan, amount: "abc" }],
    });
    expect(badAmount).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "MONEY_INVALID_AMOUNT" }),
    });

    const zeroInstallments = await useCase.execute({
      ...baseCommand,
      installments: [{ ...plan, installments: 0 }],
    });
    expect(zeroInstallments).toEqual({
      ok: false,
      error: expect.objectContaining({
        code: "SCENARIO_INSTALLMENTS_INVALID",
      }),
    });

    const badMonth = await useCase.execute({
      ...baseCommand,
      installments: [{ ...plan, startMonth: "2026-13" }],
    });
    expect(badMonth).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "SCENARIO_MONTH_INVALID" }),
    });

    const emptyLabel = await useCase.execute({
      ...baseCommand,
      installments: [{ ...plan, label: "   " }],
    });
    expect(emptyLabel).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "SCENARIO_LABEL_INVALID" }),
    });
  });

  it("validates every cut field", async () => {
    const { useCase } = makeUseCase({ lines: LINES });

    const zeroPercent = await useCase.execute({
      ...baseCommand,
      cuts: [{ category: "restaurants", percent: 0, durationMonths: 1 }],
    });
    expect(zeroPercent).toEqual({
      ok: false,
      error: expect.objectContaining({
        code: "SCENARIO_PERCENT_INVALID",
      }),
    });

    // Shared percent validator: more than 2 decimals is rejected.
    const noisyPercent = await useCase.execute({
      ...baseCommand,
      cuts: [
        { category: "restaurants", percent: 33.333, durationMonths: 1 },
      ],
    });
    expect(noisyPercent).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "SAVINGS_PERCENT_INVALID" }),
    });

    const zeroDuration = await useCase.execute({
      ...baseCommand,
      cuts: [
        { category: "restaurants", percent: 25, durationMonths: 0 },
      ],
    });
    expect(zeroDuration).toEqual({
      ok: false,
      error: expect.objectContaining({
        code: "SCENARIO_DURATION_INVALID",
      }),
    });
  });

  it("rejects an invalid currency before touching any port", async () => {
    const { useCase, flowsQuery } = makeUseCase({ lines: LINES });

    const result = await useCase.execute({
      ...baseCommand,
      currency: "EU",
    });

    expect(result).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "CURRENCY_INVALID_CODE" }),
    });
    expect(flowsQuery.confirmedFlowLines).not.toHaveBeenCalled();
  });

  it("keeps the scenario per-currency: foreign-currency debts never enter the monthly minimums", async () => {
    const { useCase } = makeUseCase({
      lines: LINES,
      debts: [makeDebt("EUR", "50.00"), makeDebt("USD", "999.00")],
    });

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Only the EUR debt's 50.00 minimum counts (INV-DIN-06).
    expect(result.value.baseline.monthlyDebtMinimum).toBe("50.00");
  });

  it("propagates an elasticity failure untouched", async () => {
    const { useCase } = makeUseCase({
      lines: LINES,
      elasticityError: new DomainError("TIMEZONE_INVALID", "bad tz"),
    });

    const result = await useCase.execute(baseCommand);

    expect(result).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "TIMEZONE_INVALID" }),
    });
  });

  it("defaults an empty baseline honestly when the currency has no balance row", async () => {
    const { useCase } = makeUseCase({ lines: LINES, totals: [] });

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.baseline.startBalance).toBe("0.00");
  });
});
