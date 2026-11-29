import { describe, expect, it } from "vitest";

import {
  DomainError,
  WorkspaceId,
  err,
  ok,
  type Result,
} from "../../shared-kernel/index.js";
import type {
  RecordManualTransactionCommand,
  TransactionView,
} from "../../ledger/index.js";
import { SAVINGS_TEMPLATE, SavingsPlan } from "../domain/savings-plan.js";
import type {
  SavingsAccountCreatorPort,
  SavingsAccountListerPort,
  SavingsAccountRef,
} from "./ports/savings-account-directory.port.js";
import type { SavingsPlanRepositoryPort } from "./ports/savings-plan-repository.port.js";
import type { SavingsTransferRunnerPort } from "./ports/savings-transfer-runner.port.js";
import { EnsureSavingsPlanUseCase } from "./ensure-savings-plan.use-case.js";
import { DistributeSavingsUseCase } from "./distribute-savings.use-case.js";

const WS = unwrap(WorkspaceId.create("ws-distribute-spec"));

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

class FakeRunner implements SavingsTransferRunnerPort {
  commands: RecordManualTransactionCommand[] = [];
  failure: DomainError | null = null;
  async run(
    commands: readonly RecordManualTransactionCommand[],
  ): Promise<Result<TransactionView[], DomainError>> {
    this.commands = [...commands];
    if (this.failure) return err(this.failure);
    return ok(
      commands.map(
        (c, i) =>
          ({
            id: `tx-${i + 1}`,
            accountId: c.accountId,
            destinationAccountId: c.destinationAccountId ?? null,
            amount: c.amount,
            currency: c.currency,
          }) as unknown as TransactionView,
      ),
    );
  }
}

async function setup() {
  const plans = new FakePlanRepository();
  const savingsAccounts: SavingsAccountRef[] = SAVINGS_TEMPLATE.map((s, i) => ({
    id: `sav-${i + 1}`,
    name: s.name,
    currency: "PEN",
    kind: "savings",
  }));
  const lister: SavingsAccountListerPort = {
    execute: async () => [
      { id: "acc-checking", name: "Cuenta corriente", currency: "PEN", kind: "bank" },
      { id: "acc-usd", name: "USD account", currency: "USD", kind: "bank" },
      ...savingsAccounts,
    ],
  };
  const creator: SavingsAccountCreatorPort = {
    execute: async () => {
      throw new Error("no creation expected");
    },
  };
  const ensure = new EnsureSavingsPlanUseCase(plans, lister, creator, {
    next: () => "plan-1",
  });
  plans.stored = unwrap(
    SavingsPlan.create({
      id: "plan-1",
      workspaceId: WS,
      allocations: savingsAccounts.map((a, i) => ({
        accountId: a.id,
        percentUnits: SAVINGS_TEMPLATE[i]!.percentUnits,
      })),
    }),
  );
  const runner = new FakeRunner();
  const useCase = new DistributeSavingsUseCase(
    ensure,
    lister,
    runner,
    { now: () => new Date("2026-03-15T12:00:00Z") },
    { next: () => "dist-1" },
  );
  return { useCase, runner };
}

const BASE = {
  currency: "PEN",
  timezone: "America/Lima",
  actor: "user-1",
} as const;

describe("DistributeSavingsUseCase (S6)", () => {
  it("creates one transfer per plan account, parts summing exactly to the amount", async () => {
    const { useCase, runner } = await setup();
    const view = unwrap(
      await useCase.execute({
        ...BASE,
        workspaceId: WS,
        sourceAccountId: "acc-checking",
        amountMinor: 100n,
      }),
    );

    expect(runner.commands).toHaveLength(6);
    expect(runner.commands.every((c) => c.type === "transfer")).toBe(true);
    expect(
      runner.commands.every((c) => c.accountId === "acc-checking"),
    ).toBe(true);
    expect(runner.commands.map((c) => c.amount)).toEqual([
      "0.40", "0.30", "0.10", "0.10", "0.05", "0.05",
    ]);
    expect(runner.commands.map((c) => c.destinationAccountId)).toEqual([
      "sav-1", "sav-2", "sav-3", "sav-4", "sav-5", "sav-6",
    ]);
    expect(view.transfers.reduce((sum, t) => sum + BigInt(t.amountMinor), 0n))
      .toBe(100n);
    expect(view.amountMinor).toBe("100");
    expect(view.currency).toBe("PEN");
    // today in the workspace timezone when businessDate is omitted
    expect(runner.commands[0]?.businessDate).toBe("2026-03-15");
    expect(runner.commands[0]?.timezone).toBe("America/Lima");
  });

  it("splits the residue deterministically (101 minor units)", async () => {
    const { useCase, runner } = await setup();
    await useCase.execute({
      ...BASE,
      workspaceId: WS,
      sourceAccountId: "acc-checking",
      amountMinor: 101n,
    });
    expect(runner.commands.map((c) => c.amount)).toEqual([
      "0.41", "0.30", "0.10", "0.10", "0.05", "0.05",
    ]);
  });

  it("skips zero-share destinations instead of recording 0-amount transfers", async () => {
    const { useCase, runner } = await setup();
    await useCase.execute({
      ...BASE,
      workspaceId: WS,
      sourceAccountId: "acc-checking",
      amountMinor: 3n,
    });
    expect(runner.commands).toHaveLength(3);
    expect(runner.commands.map((c) => c.amount)).toEqual([
      "0.01", "0.01", "0.01",
    ]);
  });

  it("rejects a source account that belongs to the savings plan", async () => {
    const { useCase, runner } = await setup();
    const result = await useCase.execute({
      ...BASE,
      workspaceId: WS,
      sourceAccountId: "sav-1",
      amountMinor: 100n,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("SAVINGS_SOURCE_IS_PLAN_ACCOUNT");
    }
    expect(runner.commands).toHaveLength(0);
  });

  it("rejects an unknown source account and a non-positive amount", async () => {
    const { useCase, runner } = await setup();
    const unknown = await useCase.execute({
      ...BASE,
      workspaceId: WS,
      sourceAccountId: "acc-nope",
      amountMinor: 100n,
    });
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) {
      expect(unknown.error.code).toBe("ACCOUNT_NOT_FOUND");
    }

    const zero = await useCase.execute({
      ...BASE,
      workspaceId: WS,
      sourceAccountId: "acc-checking",
      amountMinor: 0n,
    });
    expect(zero.ok).toBe(false);
    if (!zero.ok) {
      expect(zero.error.code).toBe("SAVINGS_AMOUNT_NOT_POSITIVE");
    }
    expect(runner.commands).toHaveLength(0);
  });

  it("rejects a currency that does not match the savings accounts", async () => {
    const { useCase, runner } = await setup();
    const result = await useCase.execute({
      ...BASE,
      workspaceId: WS,
      sourceAccountId: "acc-checking",
      amountMinor: 100n,
      currency: "USD",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("ACCOUNT_CURRENCY_MISMATCH");
    }
    expect(runner.commands).toHaveLength(0);
  });

  it("propagates a runner failure without fabricating a success", async () => {
    const { useCase, runner } = await setup();
    runner.failure = new DomainError("ACCOUNT_CURRENCY_MISMATCH", "boom");
    const result = await useCase.execute({
      ...BASE,
      workspaceId: WS,
      sourceAccountId: "acc-checking",
      amountMinor: 100n,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("ACCOUNT_CURRENCY_MISMATCH");
    }
  });

  it("honours an explicit businessDate", async () => {
    const { useCase, runner } = await setup();
    await useCase.execute({
      ...BASE,
      workspaceId: WS,
      sourceAccountId: "acc-checking",
      amountMinor: 100n,
      businessDate: "2026-02-28",
    });
    expect(runner.commands[0]?.businessDate).toBe("2026-02-28");
  });
});
