import { describe, expect, it, vi } from "vitest";

import { WorkspaceId } from "../../shared-kernel/index.js";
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
});
