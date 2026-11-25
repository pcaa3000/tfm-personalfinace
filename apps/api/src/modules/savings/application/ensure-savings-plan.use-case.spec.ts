import { describe, expect, it } from "vitest";

import {
  DomainError,
  WorkspaceId,
  ok,
  type Result,
} from "../../shared-kernel/index.js";
import { SAVINGS_TEMPLATE } from "../domain/savings-plan.js";
import type { SavingsPlan } from "../domain/savings-plan.js";
import type {
  SavingsAccountCreatorPort,
  SavingsAccountListerPort,
  SavingsAccountRef,
} from "./ports/savings-account-directory.port.js";
import type { SavingsPlanRepositoryPort } from "./ports/savings-plan-repository.port.js";
import { EnsureSavingsPlanUseCase } from "./ensure-savings-plan.use-case.js";

function unwrap<T>(result: Result<T, DomainError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}

const WS = unwrap(WorkspaceId.create("ws-ensure-spec"));

class FakePlanRepository implements SavingsPlanRepositoryPort {
  stored: SavingsPlan | null = null;
  saves = 0;
  async findByWorkspace(): Promise<SavingsPlan | null> {
    return this.stored;
  }
  async save(plan: SavingsPlan): Promise<void> {
    this.saves += 1;
    this.stored = plan;
  }
}

class FakeAccountLister implements SavingsAccountListerPort {
  accounts: SavingsAccountRef[] = [];
  async execute(): Promise<SavingsAccountRef[]> {
    return this.accounts;
  }
}

class FakeAccountCreator implements SavingsAccountCreatorPort {
  calls: { name: string; currency: string; kind: string }[] = [];
  constructor(private readonly lister: FakeAccountLister) {}
  async execute(command: {
    workspaceId: WorkspaceId;
    name: string;
    currency: string;
    kind: string;
  }): Promise<Result<SavingsAccountRef, DomainError>> {
    this.calls.push({
      name: command.name,
      currency: command.currency,
      kind: command.kind,
    });
    const ref: SavingsAccountRef = {
      id: `acc-${this.calls.length}`,
      name: command.name,
      currency: command.currency,
      kind: command.kind,
    };
    this.lister.accounts.push(ref);
    return ok(ref);
  }
}

function ids() {
  let next = 0;
  return { next: () => `id-${++next}` };
}

describe("EnsureSavingsPlanUseCase (bootstrap, S1+S2)", () => {
  it("creates the six template savings accounts and the plan on first access", async () => {
    const plans = new FakePlanRepository();
    const lister = new FakeAccountLister();
    const creator = new FakeAccountCreator(lister);
    const useCase = new EnsureSavingsPlanUseCase(
      plans,
      lister,
      creator,
      ids(),
    );

    const result = unwrap(
      await useCase.execute({ workspaceId: WS, currency: "PEN" }),
    );

    expect(creator.calls).toHaveLength(6);
    expect(creator.calls.every((c) => c.kind === "savings")).toBe(true);
    expect(creator.calls.every((c) => c.currency === "PEN")).toBe(true);
    expect(creator.calls.map((c) => c.name)).toEqual(
      SAVINGS_TEMPLATE.map((s) => s.name),
    );

    expect(result.accounts.map((a) => a.name)).toEqual(
      SAVINGS_TEMPLATE.map((s) => s.name),
    );
    expect(result.plan.targetPercentUnits).toBe(1000);
    expect(result.plan.allocations.map((a) => a.percentUnits)).toEqual([
      4000, 3000, 1000, 1000, 500, 500,
    ]);
    expect(plans.saves).toBe(1);
  });

  it("is idempotent: a second call creates nothing", async () => {
    const plans = new FakePlanRepository();
    const lister = new FakeAccountLister();
    const creator = new FakeAccountCreator(lister);
    const useCase = new EnsureSavingsPlanUseCase(
      plans,
      lister,
      creator,
      ids(),
    );

    await useCase.execute({ workspaceId: WS, currency: "PEN" });
    const again = unwrap(
      await useCase.execute({ workspaceId: WS, currency: "PEN" }),
    );

    expect(creator.calls).toHaveLength(6);
    expect(plans.saves).toBe(1);
    expect(again.accounts).toHaveLength(6);
  });

  it("reuses already-existing template accounts instead of duplicating them", async () => {
    const plans = new FakePlanRepository();
    const lister = new FakeAccountLister();
    lister.accounts.push({
      id: "acc-existing",
      name: "Cuenta Millonaria",
      currency: "PEN",
      kind: "savings",
    });
    const creator = new FakeAccountCreator(lister);
    const useCase = new EnsureSavingsPlanUseCase(
      plans,
      lister,
      creator,
      ids(),
    );

    const result = unwrap(
      await useCase.execute({ workspaceId: WS, currency: "PEN" }),
    );

    expect(creator.calls).toHaveLength(5);
    const millonaria = result.plan.allocations[1];
    expect(millonaria?.accountId).toBe("acc-existing");
  });
});
