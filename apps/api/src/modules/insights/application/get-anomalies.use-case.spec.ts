import { describe, expect, it, vi } from "vitest";

import { Money, WorkspaceId } from "../../shared-kernel/index.js";
import { Debt } from "../domain/debt.js";
import type { DebtRepositoryPort } from "./ports/debt-repository.port.js";
import type { RecurringFlowLine } from "./ports/recurring-flows-query.port.js";
import { GetAnomaliesUseCase } from "./get-anomalies.use-case.js";

const wsResult = WorkspaceId.create("ws-an-1");
if (!wsResult.ok) throw new Error("setup failed");
const ws = wsResult.value;

const clock = (iso: string) => ({ now: () => new Date(iso) });

let seq = 0;
function line(overrides: Partial<RecurringFlowLine> = {}): RecurringFlowLine {
  seq += 1;
  return {
    transactionId: `tx-an-${seq}`,
    kind: "expense",
    merchant: "cafe central",
    categoryId: "cat-cafe",
    categoryLabel: "Café",
    categoryKey: "cafe",
    amountMinor: 500n,
    businessDate: "2026-08-01",
    ...overrides,
  };
}

const baseCommand = {
  workspaceId: ws,
  currency: "EUR",
  timezone: "UTC",
};

function useCaseWith(lines: RecurringFlowLine[]) {
  const query = {
    confirmedFlowLines: vi.fn(async () => lines),
  };
  const useCase = new GetAnomaliesUseCase(
    query,
    clock("2026-09-15T12:00:00Z"),
  );
  return { useCase, query };
}

function autoDebt(
  id: string,
  installmentMinor: bigint,
  overrides: { kind?: string; currency?: string; name?: string } = {},
): Debt {
  const currency = overrides.currency ?? "EUR";
  const balance = Money.fromMinorUnits(installmentMinor * 10n, currency);
  const installment = Money.fromMinorUnits(installmentMinor, currency);
  if (!balance.ok || !installment.ok) throw new Error("setup failed");
  const debt = Debt.create({
    id,
    workspaceId: ws,
    kind: overrides.kind ?? "auto",
    name: overrides.name ?? `Debt ${id}`,
    balance: balance.value,
    annualRatePercentUnits: 1200,
    minInstallment: installment.value,
  });
  if (!debt.ok) throw new Error("setup failed");
  return debt.value;
}

function useCaseWithDebts(lines: RecurringFlowLine[], debts: Debt[]) {
  const query = {
    confirmedFlowLines: vi.fn(async () => lines),
  };
  const debtRepository: DebtRepositoryPort = {
    save: vi.fn(async () => {}),
    list: vi.fn(async () => debts),
    findById: vi.fn(async () => null),
    remove: vi.fn(async () => {}),
  };
  const useCase = new GetAnomaliesUseCase(
    query,
    clock("2026-09-15T12:00:00Z"),
    debtRepository,
  );
  return { useCase, query, debtRepository };
}

function incomeLine(
  amountMinor: bigint,
  businessDate: string,
): RecurringFlowLine {
  return line({
    kind: "income",
    merchant: "empleador sa",
    categoryId: "cat-salary",
    categoryLabel: "Sueldo",
    categoryKey: "salary",
    amountMinor,
    businessDate,
  });
}

// Window for the fixed clock (2026-09-15 UTC): the default 12-month
// lookback resolves to [2025-09-15, 2026-09-15].
const DEFAULT_FROM = "2025-09-15";
const TO = "2026-09-15";

function everyDays(
  start: string,
  stepDays: number,
  count: number,
): string[] {
  const base = Date.parse(`${start}T00:00:00Z`);
  return Array.from({ length: count }, (_, index) =>
    new Date(base + index * stepDays * 86_400_000)
      .toISOString()
      .slice(0, 10),
  );
}

function series(
  dates: readonly string[],
  overrides: Partial<RecurringFlowLine> = {},
): RecurringFlowLine[] {
  return dates.map((businessDate, index) =>
    line({
      transactionId: `tx-${overrides.merchant ?? "m"}-${index}`,
      businessDate,
      ...overrides,
    }),
  );
}

describe("GetAnomaliesUseCase", () => {
  it("echoes currency, the resolved window and lookbackMonths with an empty anomaly list", async () => {
    const { useCase, query } = useCaseWith([]);

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toEqual({
      currency: "EUR",
      window: { from: DEFAULT_FROM, to: TO },
      lookbackMonths: 12,
      anomalies: [],
    });
    expect(query.confirmedFlowLines).toHaveBeenCalledWith(
      ws,
      "EUR",
      DEFAULT_FROM,
      TO,
    );
  });

  describe("subscription_price_increase", () => {
    it("flags a monthly recurring charge whose latest amount exceeds the prior median by more than 10%", async () => {
      const { useCase } = useCaseWith([
        ...series(everyDays("2026-05-15", 31, 4), {
          merchant: "streaming plus",
          amountMinor: 10_000n,
        }),
        line({
          transactionId: "tx-sub-latest",
          merchant: "streaming plus",
          amountMinor: 11_100n,
          businessDate: "2026-09-14",
        }),
      ]);

      const result = await useCase.execute(baseCommand);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.anomalies).toEqual([
        {
          type: "subscription_price_increase",
          groupKind: "merchant",
          key: "streaming plus",
          label: "streaming plus",
          severity: "low",
          classification: "subscription",
          categoryId: "cat-cafe",
          categoryLabel: "Café",
          baselineMedian: "100.00",
          baselineOccurrences: 4,
          latestAmount: "111.00",
          latestDate: "2026-09-14",
          latestTransactionId: "tx-sub-latest",
          deltaPercent: "11.00",
          transactionIds: [
            "tx-streaming plus-0",
            "tx-streaming plus-1",
            "tx-streaming plus-2",
            "tx-streaming plus-3",
            "tx-sub-latest",
          ],
        },
      ]);
    });

    it("does not flag the latest charge at exactly +10% over the prior median", async () => {
      const { useCase } = useCaseWith([
        ...series(everyDays("2026-05-15", 31, 3), {
          merchant: "edge sub",
          amountMinor: 10_000n,
        }),
        line({
          transactionId: "tx-edge-latest",
          merchant: "edge sub",
          amountMinor: 11_000n,
          businessDate: "2026-09-14",
        }),
      ]);

      const result = await useCase.execute(baseCommand);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.anomalies).toEqual([]);
    });

    it("does not flag a latest charge below the prior median", async () => {
      const { useCase } = useCaseWith([
        ...series(everyDays("2026-05-15", 31, 3), {
          merchant: "descuento sub",
          amountMinor: 10_000n,
        }),
        line({
          transactionId: "tx-cheaper",
          merchant: "descuento sub",
          amountMinor: 9_000n,
          businessDate: "2026-09-14",
        }),
      ]);

      const result = await useCase.execute(baseCommand);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.anomalies).toEqual([]);
    });

    it("maps severity by delta size — medium at +30%, high at +60%", async () => {
      const { useCase } = useCaseWith([
        ...series(everyDays("2026-05-15", 31, 3), {
          merchant: "medium sub",
          amountMinor: 10_000n,
        }),
        line({
          transactionId: "tx-medium-latest",
          merchant: "medium sub",
          amountMinor: 13_000n,
          businessDate: "2026-09-14",
        }),
        ...series(everyDays("2026-05-15", 31, 3), {
          merchant: "high sub",
          amountMinor: 10_000n,
        }),
        line({
          transactionId: "tx-high-latest",
          merchant: "high sub",
          amountMinor: 16_000n,
          businessDate: "2026-09-14",
        }),
      ]);

      const result = await useCase.execute(baseCommand);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      const byKey = new Map(
        result.value.anomalies.map((a) => [a.key, a]),
      );
      expect(byKey.get("medium sub")).toEqual(
        expect.objectContaining({
          type: "subscription_price_increase",
          severity: "medium",
          deltaPercent: "30.00",
        }),
      );
      expect(byKey.get("high sub")).toEqual(
        expect.objectContaining({
          type: "subscription_price_increase",
          severity: "high",
          deltaPercent: "60.00",
        }),
      );
    });

    it("never flags a group with fewer than three occurrences", async () => {
      const { useCase } = useCaseWith([
        line({
          transactionId: "tx-two-1",
          merchant: "nuevo sub",
          amountMinor: 10_000n,
          businessDate: "2026-08-15",
        }),
        line({
          transactionId: "tx-two-2",
          merchant: "nuevo sub",
          amountMinor: 15_000n,
          businessDate: "2026-09-14",
        }),
      ]);

      const result = await useCase.execute(baseCommand);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.anomalies).toEqual([]);
    });

    it("classifies a weekly-cadence stable merchant as recurring_charge, never a subscription", async () => {
      // Weekly stable amounts are habitual-consumption shaped (transport,
      // food): cadence evidence keeps them out of the subscription class
      // even though the amounts repeat exactly.
      const { useCase } = useCaseWith([
        ...series(everyDays("2026-07-20", 7, 4), {
          merchant: "pasaje semanal",
          amountMinor: 10_000n,
        }),
        line({
          transactionId: "tx-weekly-latest",
          merchant: "pasaje semanal",
          amountMinor: 12_000n,
          businessDate: "2026-08-17",
        }),
      ]);

      const result = await useCase.execute(baseCommand);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.anomalies).toEqual([
        expect.objectContaining({
          type: "subscription_price_increase",
          key: "pasaje semanal",
          classification: "recurring_charge",
        }),
      ]);
    });

    it("classifies a monthly merchant with unstable baseline amounts as recurring_charge", async () => {
      // Baseline amounts vary beyond the 1.30 stability tolerance — a
      // variable recurring spend, not a contracted periodic fee.
      const dates = everyDays("2026-05-15", 31, 3);
      const amounts = [10_000n, 14_000n, 10_000n];
      const { useCase } = useCaseWith([
        ...dates.map((businessDate, index) =>
          line({
            transactionId: `tx-unstable-${index}`,
            merchant: "mercado central",
            amountMinor: amounts[index] ?? 0n,
            businessDate,
          }),
        ),
        line({
          transactionId: "tx-unstable-latest",
          merchant: "mercado central",
          amountMinor: 12_000n,
          businessDate: "2026-09-14",
        }),
      ]);

      const result = await useCase.execute(baseCommand);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.anomalies).toEqual([
        expect.objectContaining({
          type: "subscription_price_increase",
          key: "mercado central",
          classification: "recurring_charge",
        }),
      ]);
    });

    it("never classifies category-fallback groups as subscriptions — recurring_category_spend with category evidence", async () => {
      const { useCase } = useCaseWith([
        ...series(everyDays("2026-05-15", 31, 3), {
          merchant: null,
          categoryId: "cat-transporte",
          categoryLabel: "Transporte",
          amountMinor: 10_000n,
        }),
        line({
          transactionId: "tx-catinc-latest",
          merchant: null,
          categoryId: "cat-transporte",
          categoryLabel: "Transporte",
          amountMinor: 11_500n,
          businessDate: "2026-09-14",
        }),
      ]);

      const result = await useCase.execute(baseCommand);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      // The public type is preserved for consumers; the machine-readable
      // classification is what forbids subscription copy.
      expect(result.value.anomalies).toEqual([
        expect.objectContaining({
          type: "subscription_price_increase",
          groupKind: "category",
          classification: "recurring_category_spend",
          categoryId: "cat-transporte",
          categoryLabel: "Transporte",
        }),
      ]);
    });

    it("never flags an irregular-cadence group as a price increase", async () => {
      const { useCase } = useCaseWith(
        series(["2026-01-10", "2026-04-22", "2026-09-14"], {
          merchant: "capricho sub",
          amountMinor: 10_000n,
        }).map((l, index) => ({
          ...l,
          amountMinor: index === 2 ? 12_000n : 10_000n,
        })),
      );

      const result = await useCase.execute(baseCommand);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      // 3 occurrences, irregular gaps and below the spike minimum —
      // nothing may surface.
      expect(result.value.anomalies).toEqual([]);
    });
  });

  describe("duplicate_charge", () => {
    it("flags two charges of the same merchant and amount within 3 days", async () => {
      const { useCase } = useCaseWith([
        line({
          transactionId: "tx-dup-a",
          merchant: "farmacia sol",
          amountMinor: 4_500n,
          businessDate: "2026-09-10",
        }),
        line({
          transactionId: "tx-dup-b",
          merchant: "farmacia sol",
          amountMinor: 4_500n,
          businessDate: "2026-09-12",
        }),
      ]);

      const result = await useCase.execute(baseCommand);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.anomalies).toEqual([
        {
          type: "duplicate_charge",
          groupKind: "merchant",
          key: "farmacia sol",
          label: "farmacia sol",
          severity: "high",
          amount: "45.00",
          occurrences: 2,
          firstTransactionId: "tx-dup-a",
          firstDate: "2026-09-10",
          secondTransactionId: "tx-dup-b",
          secondDate: "2026-09-12",
          lastTransactionId: "tx-dup-b",
          lastDate: "2026-09-12",
          daysApart: 2,
          categoryId: "cat-cafe",
          categoryLabel: "Café",
          transactionIds: ["tx-dup-a", "tx-dup-b"],
        },
      ]);
    });

    it("flags charges exactly 3 days apart — the boundary is inclusive", async () => {
      const { useCase } = useCaseWith([
        line({
          transactionId: "tx-b3-a",
          merchant: "taxi urbano",
          amountMinor: 2_000n,
          businessDate: "2026-09-01",
        }),
        line({
          transactionId: "tx-b3-b",
          merchant: "taxi urbano",
          amountMinor: 2_000n,
          businessDate: "2026-09-04",
        }),
      ]);

      const result = await useCase.execute(baseCommand);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.anomalies).toEqual([
        expect.objectContaining({
          type: "duplicate_charge",
          daysApart: 3,
        }),
      ]);
    });

    it("does not flag charges 4 days apart", async () => {
      const { useCase } = useCaseWith([
        line({
          transactionId: "tx-b4-a",
          merchant: "taxi urbano",
          amountMinor: 2_000n,
          businessDate: "2026-09-01",
        }),
        line({
          transactionId: "tx-b4-b",
          merchant: "taxi urbano",
          amountMinor: 2_000n,
          businessDate: "2026-09-05",
        }),
      ]);

      const result = await useCase.execute(baseCommand);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.anomalies).toEqual([]);
    });

    it("does not flag different amounts of the same merchant one day apart", async () => {
      const { useCase } = useCaseWith([
        line({
          transactionId: "tx-diff-a",
          merchant: "farmacia sol",
          amountMinor: 4_500n,
          businessDate: "2026-09-10",
        }),
        line({
          transactionId: "tx-diff-b",
          merchant: "farmacia sol",
          amountMinor: 4_600n,
          businessDate: "2026-09-11",
        }),
      ]);

      const result = await useCase.execute(baseCommand);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.anomalies).toEqual([]);
    });

    it("does not flag the same amount at different merchants on the same day", async () => {
      const { useCase } = useCaseWith([
        line({
          transactionId: "tx-m-a",
          merchant: "tienda uno",
          categoryId: "cat-uno",
          amountMinor: 4_500n,
          businessDate: "2026-09-10",
        }),
        line({
          transactionId: "tx-m-b",
          merchant: "tienda dos",
          categoryId: "cat-dos",
          amountMinor: 4_500n,
          businessDate: "2026-09-10",
        }),
      ]);

      const result = await useCase.execute(baseCommand);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.anomalies).toEqual([]);
    });

    it("flags duplicates inside a category-fallback group when merchant is NULL", async () => {
      const { useCase } = useCaseWith([
        line({
          transactionId: "tx-cat-a",
          merchant: null,
          categoryId: "cat-misc",
          categoryLabel: "Varios",
          amountMinor: 1_200n,
          businessDate: "2026-09-10",
        }),
        line({
          transactionId: "tx-cat-b",
          merchant: null,
          categoryId: "cat-misc",
          categoryLabel: "Varios",
          amountMinor: 1_200n,
          businessDate: "2026-09-11",
        }),
      ]);

      const result = await useCase.execute(baseCommand);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.anomalies).toEqual([
        expect.objectContaining({
          type: "duplicate_charge",
          groupKind: "category",
          key: "cat-misc",
          label: "Varios",
          categoryId: "cat-misc",
          categoryLabel: "Varios",
        }),
      ]);
    });

    it("collapses combi-like repeated same-amount pairs into one clustered alert", async () => {
      // Six consecutive daily identical fares chain pair-by-pair — one
      // financial pattern, one alert, never five pair alerts.
      const dates = [
        "2026-09-01",
        "2026-09-02",
        "2026-09-03",
        "2026-09-04",
        "2026-09-05",
        "2026-09-06",
      ];
      const { useCase } = useCaseWith(
        dates.map((businessDate, index) =>
          line({
            transactionId: `tx-combi-${index}`,
            merchant: "combi 22",
            categoryId: "cat-transport",
            categoryLabel: "Transporte",
            amountMinor: 250n,
            businessDate,
          }),
        ),
      );

      const result = await useCase.execute(baseCommand);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.anomalies).toEqual([
        {
          type: "duplicate_charge",
          groupKind: "merchant",
          key: "combi 22",
          label: "combi 22",
          severity: "high",
          amount: "2.50",
          occurrences: 6,
          firstTransactionId: "tx-combi-0",
          firstDate: "2026-09-01",
          secondTransactionId: "tx-combi-1",
          secondDate: "2026-09-02",
          lastTransactionId: "tx-combi-5",
          lastDate: "2026-09-06",
          daysApart: 1,
          categoryId: "cat-transport",
          categoryLabel: "Transporte",
          transactionIds: [
            "tx-combi-0",
            "tx-combi-1",
            "tx-combi-2",
            "tx-combi-3",
            "tx-combi-4",
            "tx-combi-5",
          ],
        },
      ]);
    });

    it("chains through transitive pairs even when the cluster span exceeds 3 days", async () => {
      // 09-01 → 09-03 → 09-05: each consecutive pair is 2 days apart,
      // so all three form one cluster although first–last span 4 days.
      const { useCase } = useCaseWith(
        ["2026-09-01", "2026-09-03", "2026-09-05"].map(
          (businessDate, index) =>
            line({
              transactionId: `tx-chain-${index}`,
              merchant: "kiosco sol",
              amountMinor: 800n,
              businessDate,
            }),
        ),
      );

      const result = await useCase.execute(baseCommand);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.anomalies).toEqual([
        expect.objectContaining({
          type: "duplicate_charge",
          occurrences: 3,
          firstDate: "2026-09-01",
          lastDate: "2026-09-05",
          transactionIds: ["tx-chain-0", "tx-chain-1", "tx-chain-2"],
        }),
      ]);
    });

    it("keeps clusters separated by a gap over 3 days as distinct alerts", async () => {
      const dates = ["2026-09-01", "2026-09-02", "2026-09-10", "2026-09-11"];
      const { useCase } = useCaseWith(
        dates.map((businessDate, index) =>
          line({
            transactionId: `tx-gap-${index}`,
            merchant: "grifo norte",
            amountMinor: 5_000n,
            businessDate,
          }),
        ),
      );

      const result = await useCase.execute(baseCommand);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.anomalies).toHaveLength(2);
      const [first, second] = result.value.anomalies;
      expect(first).toEqual(
        expect.objectContaining({
          type: "duplicate_charge",
          occurrences: 2,
          firstDate: "2026-09-01",
          lastDate: "2026-09-02",
          transactionIds: ["tx-gap-0", "tx-gap-1"],
        }),
      );
      expect(second).toEqual(
        expect.objectContaining({
          type: "duplicate_charge",
          occurrences: 2,
          firstDate: "2026-09-10",
          lastDate: "2026-09-11",
          transactionIds: ["tx-gap-2", "tx-gap-3"],
        }),
      );
    });

    it("keeps different amounts of the same merchant as separate clusters", async () => {
      const { useCase } = useCaseWith([
        line({
          transactionId: "tx-amt-a1",
          merchant: "grifo norte",
          amountMinor: 250n,
          businessDate: "2026-09-01",
        }),
        line({
          transactionId: "tx-amt-a2",
          merchant: "grifo norte",
          amountMinor: 250n,
          businessDate: "2026-09-02",
        }),
        line({
          transactionId: "tx-amt-b1",
          merchant: "grifo norte",
          amountMinor: 500n,
          businessDate: "2026-09-01",
        }),
        line({
          transactionId: "tx-amt-b2",
          merchant: "grifo norte",
          amountMinor: 500n,
          businessDate: "2026-09-02",
        }),
      ]);

      const result = await useCase.execute(baseCommand);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(
        result.value.anomalies.map((a) =>
          a.type === "duplicate_charge" ? [a.amount, a.occurrences] : null,
        ),
      ).toEqual([
        ["2.50", 2],
        ["5.00", 2],
      ]);
    });

    it("derives the modal category of the cluster charges", async () => {
      const { useCase } = useCaseWith([
        line({
          transactionId: "tx-modal-0",
          merchant: "combi 22",
          categoryId: "cat-transport",
          categoryLabel: "Transporte",
          amountMinor: 250n,
          businessDate: "2026-09-01",
        }),
        // One misfiled charge does not move the cluster category.
        line({
          transactionId: "tx-modal-1",
          merchant: "combi 22",
          categoryId: "cat-food",
          categoryLabel: "Comida",
          amountMinor: 250n,
          businessDate: "2026-09-02",
        }),
        line({
          transactionId: "tx-modal-2",
          merchant: "combi 22",
          categoryId: "cat-transport",
          categoryLabel: "Transporte",
          amountMinor: 250n,
          businessDate: "2026-09-03",
        }),
      ]);

      const result = await useCase.execute(baseCommand);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.anomalies).toEqual([
        expect.objectContaining({
          type: "duplicate_charge",
          categoryId: "cat-transport",
          categoryLabel: "Transporte",
        }),
      ]);
    });
  });

  describe("spending_spike", () => {
    it("flags an outlier charge above the upper IQR fence with its baseline stats", async () => {
      const { useCase } = useCaseWith([
        ...series(
          [
            "2026-01-03",
            "2026-02-14",
            "2026-03-30",
            "2026-05-11",
            "2026-07-22",
          ],
          { merchant: "antojos", amountMinor: 10_000n },
        ),
        line({
          transactionId: "tx-spike",
          merchant: "antojos",
          amountMinor: 50_000n,
          businessDate: "2026-09-02",
        }),
      ]);

      const result = await useCase.execute(baseCommand);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.anomalies).toEqual([
        {
          type: "spending_spike",
          groupKind: "merchant",
          key: "antojos",
          label: "antojos",
          severity: "high",
          categoryId: "cat-cafe",
          categoryLabel: "Café",
          amount: "500.00",
          date: "2026-09-02",
          transactionId: "tx-spike",
          baselineMedian: "100.00",
          q1: "100.00",
          q3: "100.00",
          iqr: "0.00",
          upperFence: "100.00",
          occurrences: 6,
          transactionIds: [
            "tx-antojos-0",
            "tx-antojos-1",
            "tx-antojos-2",
            "tx-antojos-3",
            "tx-antojos-4",
            "tx-spike",
          ],
        },
      ]);
    });

    it("flags at one minor unit above the fence and stays silent exactly on it", async () => {
      const dates = [
        "2026-01-05",
        "2026-02-18",
        "2026-04-02",
        "2026-05-20",
        "2026-07-01",
        "2026-08-19",
      ];
      const { useCase } = useCaseWith([
        // sorted amounts [80,90,100,110,120,165] → Q1 90, Q3 120,
        // IQR 30, fence 165 — the 165 charge sits exactly on it.
        ...series(dates, { merchant: "fence ok" }).map((l, index) => ({
          ...l,
          transactionId: `tx-fok-${index}`,
          amountMinor: [8_000n, 9_000n, 10_000n, 11_000n, 12_000n, 16_500n][
            index
          ] ?? 0n,
        })),
        // Same profile but the last charge is one unit over the fence.
        ...series(dates, { merchant: "fence flag" }).map((l, index) => ({
          ...l,
          transactionId: `tx-ffl-${index}`,
          amountMinor: [8_000n, 9_000n, 10_000n, 11_000n, 12_000n, 16_600n][
            index
          ] ?? 0n,
        })),
      ]);

      const result = await useCase.execute(baseCommand);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.anomalies).toEqual([
        expect.objectContaining({
          type: "spending_spike",
          key: "fence flag",
          transactionId: "tx-ffl-5",
          q1: "90.00",
          q3: "120.00",
          iqr: "30.00",
          upperFence: "165.00",
          amount: "166.00",
        }),
      ]);
    });

    it("never flags a group with fewer than four occurrences", async () => {
      const { useCase } = useCaseWith(
        series(["2026-02-10", "2026-05-11", "2026-09-02"], {
          merchant: "raro",
          amountMinor: 10_000n,
        }).map((l, index) => ({
          ...l,
          amountMinor: index === 2 ? 90_000n : 10_000n,
        })),
      );

      const result = await useCase.execute(baseCommand);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.anomalies).toEqual([]);
    });
  });

  it("never flags income lines — a huge income jump produces no anomaly", async () => {
    const { useCase } = useCaseWith([
      ...series(
        ["2026-01-05", "2026-02-18", "2026-04-02", "2026-05-20", "2026-07-01"],
        { kind: "income", merchant: "freelance", amountMinor: 10_000n },
      ),
      line({
        transactionId: "tx-income-spike",
        kind: "income",
        merchant: "freelance",
        amountMinor: 500_000n,
        businessDate: "2026-08-19",
      }),
    ]);

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.anomalies).toEqual([]);
  });

  it("sorts anomalies by detector order, then key — never by insertion", async () => {
    const { useCase } = useCaseWith([
      // spike group (added first on purpose)
      ...series(
        ["2026-01-03", "2026-02-14", "2026-03-30", "2026-05-11", "2026-07-22"],
        { merchant: "zeta mart", amountMinor: 10_000n },
      ),
      line({
        transactionId: "tx-zeta-spike",
        merchant: "zeta mart",
        amountMinor: 60_000n,
        businessDate: "2026-09-02",
      }),
      // duplicate pair
      line({
        transactionId: "tx-dup-sort-a",
        merchant: "dup shop",
        amountMinor: 3_000n,
        businessDate: "2026-09-10",
      }),
      line({
        transactionId: "tx-dup-sort-b",
        merchant: "dup shop",
        amountMinor: 3_000n,
        businessDate: "2026-09-11",
      }),
      // price increase
      ...series(everyDays("2026-05-15", 31, 3), {
        merchant: "apple sub",
        amountMinor: 10_000n,
      }),
      line({
        transactionId: "tx-apple-latest",
        merchant: "apple sub",
        amountMinor: 12_000n,
        businessDate: "2026-09-14",
      }),
    ]);

    const result = await useCase.execute(baseCommand);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.anomalies.map((a) => [a.type, a.key])).toEqual([
      ["subscription_price_increase", "apple sub"],
      ["duplicate_charge", "dup shop"],
      ["spending_spike", "zeta mart"],
    ]);
  });

  it("honours a custom lookbackMonths window", async () => {
    const { useCase, query } = useCaseWith([]);

    const result = await useCase.execute({
      ...baseCommand,
      lookbackMonths: 3,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.lookbackMonths).toBe(3);
    expect(result.value.window).toEqual({ from: "2026-06-15", to: TO });
    expect(query.confirmedFlowLines).toHaveBeenCalledWith(
      ws,
      "EUR",
      "2026-06-15",
      TO,
    );
  });

  it("rejects an invalid currency without querying", async () => {
    const { useCase, query } = useCaseWith([line()]);

    const result = await useCase.execute({ ...baseCommand, currency: "EU" });

    expect(result.ok).toBe(false);
    expect(query.confirmedFlowLines).not.toHaveBeenCalled();
  });

  it("rejects an invalid timezone without querying", async () => {
    const { useCase, query } = useCaseWith([line()]);

    const result = await useCase.execute({
      ...baseCommand,
      timezone: "Mars/Olympus",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("TIMEZONE_INVALID");
    }
    expect(query.confirmedFlowLines).not.toHaveBeenCalled();
  });

  it.each([[0], [-2], [1.5], [121]])(
    "rejects lookbackMonths=%s without querying",
    async (lookbackMonths) => {
      const { useCase, query } = useCaseWith([line()]);

      const result = await useCase.execute({
        ...baseCommand,
        lookbackMonths,
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("LOOKBACK_INVALID");
      }
      expect(query.confirmedFlowLines).not.toHaveBeenCalled();
    },
  );
  // financial-diagnosis T16 (S23, L61): income-ratio burden alerts —
  // additive types, strict thresholds, integer math only.
  describe("restaurant_delivery_income_ratio", () => {
    const ratioLines = (
      restaurantMinor: bigint,
      deliveryMinor: bigint,
    ): RecurringFlowLine[] => [
      incomeLine(1_200_000n, "2026-08-01"),
      incomeLine(1_200_000n, "2026-09-01"),
      line({
        transactionId: "tx-rest-1",
        merchant: "resto uno",
        categoryId: "cat-rest",
        categoryLabel: "Restaurantes y cafés",
        categoryKey: "restaurants",
        amountMinor: restaurantMinor - 50_000n,
        businessDate: "2026-08-10",
      }),
      line({
        transactionId: "tx-rest-2",
        merchant: "resto dos",
        categoryId: "cat-rest",
        categoryLabel: "Restaurantes y cafés",
        categoryKey: "restaurants",
        amountMinor: 50_000n,
        businessDate: "2026-08-20",
      }),
      line({
        transactionId: "tx-dlvr-1",
        merchant: "delivery app",
        categoryId: "cat-dlvr",
        categoryLabel: "Delivery",
        categoryKey: "delivery",
        amountMinor: deliveryMinor,
        businessDate: "2026-08-15",
      }),
    ];

    it("flags combined restaurants+delivery spend strictly above 10% of income with full evidence", async () => {
      // income 24,000.00; restaurants 1,500.00 + delivery 1,000.00 = 10.42%.
      const { useCase } = useCaseWith(ratioLines(150_000n, 100_000n));

      const result = await useCase.execute(baseCommand);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      const flagged = result.value.anomalies.filter(
        (anomaly) => anomaly.type === "restaurant_delivery_income_ratio",
      );
      expect(flagged).toEqual([
        {
          type: "restaurant_delivery_income_ratio",
          key: "restaurants+delivery",
          label: "Restaurantes y cafés + Delivery",
          severity: "medium",
          currency: "EUR",
          period: { from: DEFAULT_FROM, to: TO },
          thresholdPercent: "10.00",
          income: "24000.00",
          restaurantTotal: "1500.00",
          deliveryTotal: "1000.00",
          combinedTotal: "2500.00",
          ratioPercent: "10.42",
          categories: [
            {
              key: "restaurants",
              categoryId: "cat-rest",
              categoryLabel: "Restaurantes y cafés",
              total: "1500.00",
              occurrences: 2,
              transactionIds: ["tx-rest-1", "tx-rest-2"],
            },
            {
              key: "delivery",
              categoryId: "cat-dlvr",
              categoryLabel: "Delivery",
              total: "1000.00",
              occurrences: 1,
              transactionIds: ["tx-dlvr-1"],
            },
          ],
          transactionIds: ["tx-rest-1", "tx-dlvr-1", "tx-rest-2"],
        },
      ]);
    });

    it("does not flag combined spend at exactly 10% of income", async () => {
      // combined 2,400.00 of 24,000.00 income — exactly at the threshold.
      const { useCase } = useCaseWith(ratioLines(150_000n, 90_000n));

      const result = await useCase.execute(baseCommand);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(
        result.value.anomalies.some(
          (anomaly) => anomaly.type === "restaurant_delivery_income_ratio",
        ),
      ).toBe(false);
    });

    it("does not flag combined spend below 10% of income", async () => {
      const { useCase } = useCaseWith(ratioLines(100_000n, 50_000n));

      const result = await useCase.execute(baseCommand);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(
        result.value.anomalies.some(
          (anomaly) => anomaly.type === "restaurant_delivery_income_ratio",
        ),
      ).toBe(false);
    });

    it("does not flag any restaurant/delivery spend when income is zero or missing", async () => {
      const { useCase } = useCaseWith([
        line({
          transactionId: "tx-rest-no-income",
          merchant: "resto uno",
          categoryId: "cat-rest",
          categoryLabel: "Restaurantes y cafés",
          categoryKey: "restaurants",
          amountMinor: 500_000n,
          businessDate: "2026-08-10",
        }),
      ]);

      const result = await useCase.execute(baseCommand);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(
        result.value.anomalies.some(
          (anomaly) => anomaly.type === "restaurant_delivery_income_ratio",
        ),
      ).toBe(false);
    });

    it("evaluates restaurants-only spend when no delivery expense exists", async () => {
      // restaurants 2,500.00 of 24,000.00 income = 10.42% — the delivery
      // half of the combination is honestly zero, never proxied.
      const { useCase } = useCaseWith([
        incomeLine(1_200_000n, "2026-08-01"),
        incomeLine(1_200_000n, "2026-09-01"),
        line({
          transactionId: "tx-rest-only",
          merchant: "resto uno",
          categoryId: "cat-rest",
          categoryLabel: "Restaurantes y cafés",
          categoryKey: "restaurants",
          amountMinor: 250_000n,
          businessDate: "2026-08-10",
        }),
      ]);

      const result = await useCase.execute(baseCommand);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      const flagged = result.value.anomalies.filter(
        (anomaly) => anomaly.type === "restaurant_delivery_income_ratio",
      );
      expect(flagged).toHaveLength(1);
      const only = flagged[0];
      if (only?.type !== "restaurant_delivery_income_ratio") {
        throw new Error("expected the ratio anomaly");
      }
      expect(only.restaurantTotal).toBe("2500.00");
      expect(only.deliveryTotal).toBe("0.00");
      expect(only.categories.map((category) => category.key)).toEqual([
        "restaurants",
      ]);
    });

    it("ignores expenses of other categories in the combination", async () => {
      const { useCase } = useCaseWith([
        incomeLine(1_200_000n, "2026-08-01"),
        incomeLine(1_200_000n, "2026-09-01"),
        line({
          transactionId: "tx-leisure-big",
          merchant: "cineplanet",
          categoryId: "cat-leisure",
          categoryLabel: "Ocio",
          categoryKey: "leisure",
          amountMinor: 900_000n,
          businessDate: "2026-08-10",
        }),
      ]);

      const result = await useCase.execute(baseCommand);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(
        result.value.anomalies.some(
          (anomaly) => anomaly.type === "restaurant_delivery_income_ratio",
        ),
      ).toBe(false);
    });
  });

  describe("vehicle_installment_income_ratio", () => {
    const incomeLines = (): RecurringFlowLine[] => [
      incomeLine(1_200_000n, "2026-08-01"),
      incomeLine(1_200_000n, "2026-09-01"),
    ];

    it("flags a medium-severity alert when the auto installment is strictly above 15% and up to 20% of income", async () => {
      // installment 350.00/month; income 24,000.00 over 12 months → 17.50%.
      const { useCase } = useCaseWithDebts(incomeLines(), [
        autoDebt("debt-auto-1", 35_000n, { name: "Préstamo vehicular" }),
      ]);

      const result = await useCase.execute(baseCommand);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      const flagged = result.value.anomalies.filter(
        (anomaly) => anomaly.type === "vehicle_installment_income_ratio",
      );
      expect(flagged).toEqual([
        {
          type: "vehicle_installment_income_ratio",
          key: "debt-auto-1",
          label: "Préstamo vehicular",
          severity: "medium",
          debtId: "debt-auto-1",
          debtName: "Préstamo vehicular",
          currency: "EUR",
          period: { from: DEFAULT_FROM, to: TO },
          installment: "350.00",
          income: "24000.00",
          lookbackMonths: 12,
          ratioPercent: "17.50",
          attentionThresholdPercent: "15.00",
          highThresholdPercent: "20.00",
        },
      ]);
    });

    it("does not flag the installment at exactly 15% of income", async () => {
      // installment 300.00/month → 300×12/24,000 = exactly 15.00%.
      const { useCase } = useCaseWithDebts(incomeLines(), [
        autoDebt("debt-auto-edge", 30_000n),
      ]);

      const result = await useCase.execute(baseCommand);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(
        result.value.anomalies.some(
          (anomaly) => anomaly.type === "vehicle_installment_income_ratio",
        ),
      ).toBe(false);
    });

    it("keeps medium severity at exactly 20% of income", async () => {
      // installment 400.00/month → exactly 20.00% — high is strictly above.
      const { useCase } = useCaseWithDebts(incomeLines(), [
        autoDebt("debt-auto-20", 40_000n),
      ]);

      const result = await useCase.execute(baseCommand);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      const flagged = result.value.anomalies.filter(
        (anomaly) => anomaly.type === "vehicle_installment_income_ratio",
      );
      expect(flagged).toHaveLength(1);
      expect(flagged[0]?.severity).toBe("medium");
    });

    it("flags high severity strictly above 20% of income", async () => {
      // installment 410.00/month → 20.50%.
      const { useCase } = useCaseWithDebts(incomeLines(), [
        autoDebt("debt-auto-high", 41_000n),
      ]);

      const result = await useCase.execute(baseCommand);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      const flagged = result.value.anomalies.filter(
        (anomaly) => anomaly.type === "vehicle_installment_income_ratio",
      );
      expect(flagged).toHaveLength(1);
      expect(flagged[0]?.severity).toBe("high");
    });

    it("does not flag any installment when income is zero or missing", async () => {
      const { useCase } = useCaseWithDebts([], [
        autoDebt("debt-auto-noise", 90_000n),
      ]);

      const result = await useCase.execute(baseCommand);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(
        result.value.anomalies.some(
          (anomaly) => anomaly.type === "vehicle_installment_income_ratio",
        ),
      ).toBe(false);
    });

    it("ignores debts of other kinds — mortgage and credit_card never produce this alert", async () => {
      const { useCase } = useCaseWithDebts(incomeLines(), [
        autoDebt("debt-mortgage", 90_000n, { kind: "mortgage" }),
        autoDebt("debt-card", 90_000n, { kind: "credit_card" }),
      ]);

      const result = await useCase.execute(baseCommand);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(
        result.value.anomalies.some(
          (anomaly) => anomaly.type === "vehicle_installment_income_ratio",
        ),
      ).toBe(false);
    });

    it("never emits a credit-card interest anomaly — the deferred rule stays absent (L61)", async () => {
      const { useCase } = useCaseWithDebts(incomeLines(), [
        autoDebt("debt-card-only", 90_000n, { kind: "credit_card" }),
      ]);

      const result = await useCase.execute(baseCommand);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(
        result.value.anomalies.some((anomaly) =>
          anomaly.type.includes("credit_card"),
        ),
      ).toBe(false);
    });

    it("ignores auto debts in a different currency — no cross-currency consolidation", async () => {
      const { useCase } = useCaseWithDebts(incomeLines(), [
        autoDebt("debt-auto-usd", 90_000n, { currency: "USD" }),
      ]);

      const result = await useCase.execute(baseCommand);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(
        result.value.anomalies.some(
          (anomaly) => anomaly.type === "vehicle_installment_income_ratio",
        ),
      ).toBe(false);
    });

    it("flags one alert per auto debt when several exceed the threshold", async () => {
      const { useCase } = useCaseWithDebts(incomeLines(), [
        autoDebt("debt-auto-a", 35_000n),
        autoDebt("debt-auto-b", 41_000n),
      ]);

      const result = await useCase.execute(baseCommand);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      const flagged = result.value.anomalies.filter(
        (anomaly) => anomaly.type === "vehicle_installment_income_ratio",
      );
      expect(flagged.map((anomaly) => anomaly.key)).toEqual([
        "debt-auto-a",
        "debt-auto-b",
      ]);
      expect(flagged.map((anomaly) => anomaly.severity)).toEqual([
        "medium",
        "high",
      ]);
    });
  });
});

