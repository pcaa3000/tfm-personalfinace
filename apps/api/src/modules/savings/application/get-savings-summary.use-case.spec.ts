import { describe, expect, it } from "vitest";

import {
  DomainError,
  WorkspaceId,
  type Result,
} from "../../shared-kernel/index.js";
import { SAVINGS_TEMPLATE, SavingsPlan } from "../domain/savings-plan.js";
import type {
  SavingsAccountCreatorPort,
  SavingsAccountListerPort,
  SavingsAccountRef,
} from "./ports/savings-account-directory.port.js";
import type { SavingsPlanRepositoryPort } from "./ports/savings-plan-repository.port.js";
import type { SavingsActivityPort } from "./ports/savings-activity.port.js";
import { EnsureSavingsPlanUseCase } from "./ensure-savings-plan.use-case.js";
import { GetSavingsSummaryUseCase } from "./get-savings-summary.use-case.js";

const WS = unwrap(WorkspaceId.create("ws-summary-spec"));

function unwrap<T>(result: Result<T, DomainError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}

class FakePlanRepository implements SavingsPlanRepositoryPort {
  stored: SavingsPlan | null = null;
  async findByWorkspace(): Promise<SavingsPlan | null> {
    return this.stored;
  }
  async save(plan: SavingsPlan): Promise<void> {
    this.stored = plan;
  }
}

function fakeAccounts(): {
  accounts: SavingsAccountRef[];
  lister: SavingsAccountListerPort;
  creator: SavingsAccountCreatorPort;
} {
  const accounts: SavingsAccountRef[] = SAVINGS_TEMPLATE.map((s, i) => ({
    id: `acc-${i + 1}`,
    name: s.name,
    currency: "PEN",
    kind: "savings",
  }));
  return {
    accounts,
    lister: { execute: async () => accounts },
    creator: {
      execute: async () => {
        throw new Error("no creation expected");
      },
    },
  };
}

class FakeActivity implements SavingsActivityPort {
  balances = new Map<string, bigint>();
  transferred = new Map<string, bigint>();
  income = 0n;
  monthly: { month: string; totalMinor: bigint }[] = [];

  async accountBalancesMinor(): Promise<Map<string, bigint>> {
    return this.balances;
  }
  async transfersInMinor(): Promise<Map<string, bigint>> {
    return this.transferred;
  }
  async confirmedIncomeMinor(): Promise<bigint> {
    return this.income;
  }
  async monthlySavedTotalsMinor(): Promise<
    { month: string; totalMinor: bigint }[]
  > {
    return this.monthly;
  }
}

function fixedClock(iso: string) {
  return { now: () => new Date(iso) };
}

async function setup(activity: FakeActivity, clockIso = "2026-03-15T12:00:00Z") {
  const plans = new FakePlanRepository();
  const { lister, creator } = fakeAccounts();
  let next = 0;
  const ensure = new EnsureSavingsPlanUseCase(plans, lister, creator, {
    next: () => `id-${++next}`,
  });
  plans.stored = unwrap(
    SavingsPlan.create({
      id: "plan-1",
      workspaceId: WS,
      allocations: SAVINGS_TEMPLATE.map((s, i) => ({
        accountId: `acc-${i + 1}`,
        percentUnits: s.percentUnits,
      })),
    }),
  );
  const useCase = new GetSavingsSummaryUseCase(
    ensure,
    activity,
    fixedClock(clockIso),
  );
  return { useCase };
}

describe("GetSavingsSummaryUseCase (S3+S5)", () => {
  it("returns per-account balance, percent, suggested and transferred, with reference recommendation", async () => {
    const activity = new FakeActivity();
    activity.income = 300_000n; // 3,000.00 PEN confirmed this month
    activity.balances = new Map([
      ["acc-1", 120_000n],
      ["acc-2", 90_000n],
    ]);
    activity.transferred = new Map([
      ["acc-1", 40_000n],
      ["acc-3", 10_000n],
    ]);
    const { useCase } = await setup(activity);

    const view = unwrap(
      await useCase.execute({
        workspaceId: WS,
        currency: "PEN",
        timezone: "UTC",
      }),
    );

    expect(view.currency).toBe("PEN");
    expect(view.accounts).toHaveLength(6);
    expect(view.accounts.map((a) => a.name)).toEqual(
      SAVINGS_TEMPLATE.map((s) => s.name),
    );
    expect(view.accounts.map((a) => a.percent)).toEqual([
      40, 30, 10, 10, 5, 5,
    ]);
    expect(view.accounts[0]?.balanceMinor).toBe("120000");
    expect(view.accounts[1]?.balanceMinor).toBe("90000");
    expect(view.accounts[2]?.balanceMinor).toBe("0");

    // recommendation: 10% of confirmed income = 30,000 minor units
    expect(view.recommendation).toEqual({
      recommendedPercent: 10,
      recommendedMinor: "30000",
      basis: "reference",
      monthsWithData: 0,
    });
    // suggested = recommendation * percent, exact split
    expect(
      view.accounts.map((a) => a.suggestedThisMonthMinor),
    ).toEqual(["12000", "9000", "3000", "3000", "1500", "1500"]);
    expect(
      view.accounts.map((a) => a.transferredThisMonthMinor),
    ).toEqual(["40000", "0", "10000", "0", "0", "0"]);
  });

  it("switches to the average basis when >=3 previous months have savings data (S3)", async () => {
    const activity = new FakeActivity();
    activity.income = 300_000n;
    activity.monthly = [
      { month: "2025-12", totalMinor: 20_000n },
      { month: "2026-01", totalMinor: 30_000n },
      { month: "2026-02", totalMinor: 40_000n },
    ];
    const { useCase } = await setup(activity);

    const view = unwrap(
      await useCase.execute({
        workspaceId: WS,
        currency: "PEN",
        timezone: "UTC",
      }),
    );

    expect(view.recommendation.basis).toBe("average");
    expect(view.recommendation.monthsWithData).toBe(3);
    // average of 20000/30000/40000 = 30000
    expect(view.recommendation.recommendedMinor).toBe("30000");
  });

  it("keeps the reference basis with only 2 previous months of data", async () => {
    const activity = new FakeActivity();
    activity.income = 100_000n;
    activity.monthly = [
      { month: "2026-01", totalMinor: 30_000n },
      { month: "2026-02", totalMinor: 40_000n },
    ];
    const { useCase } = await setup(activity);

    const view = unwrap(
      await useCase.execute({
        workspaceId: WS,
        currency: "PEN",
        timezone: "UTC",
      }),
    );
    expect(view.recommendation.basis).toBe("reference");
    expect(view.recommendation.monthsWithData).toBe(2);
    expect(view.recommendation.recommendedMinor).toBe("10000");
  });

  it("excludes plan accounts in a different currency and reports them", async () => {
    const activity = new FakeActivity();
    const plans = new FakePlanRepository();
    const { accounts, lister, creator } = fakeAccounts();
    accounts[5] = { ...accounts[5]!, currency: "USD" };
    const ensure = new EnsureSavingsPlanUseCase(plans, lister, creator, {
      next: () => "id-x",
    });
    plans.stored = unwrap(
      SavingsPlan.create({
        id: "plan-1",
        workspaceId: WS,
        allocations: SAVINGS_TEMPLATE.map((s, i) => ({
          accountId: `acc-${i + 1}`,
          percentUnits: s.percentUnits,
        })),
      }),
    );
    const useCase = new GetSavingsSummaryUseCase(
      ensure,
      activity,
      fixedClock("2026-03-15T12:00:00Z"),
    );

    const view = unwrap(
      await useCase.execute({
        workspaceId: WS,
        currency: "PEN",
        timezone: "UTC",
      }),
    );
    expect(view.accounts).toHaveLength(5);
    expect(view.excludedAccounts).toEqual([
      { accountId: "acc-6", name: "Cuenta Impuestos", currency: "USD" },
    ]);
  });
});
