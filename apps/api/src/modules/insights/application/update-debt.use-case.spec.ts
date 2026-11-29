import { describe, expect, it } from "vitest";

import {
  DomainError,
  Money,
  WorkspaceId,
  type Result,
} from "../../shared-kernel/index.js";
import { Debt } from "../domain/debt.js";
import type { DebtRepositoryPort } from "./ports/debt-repository.port.js";
import type { DebtAccountListerPort } from "./ports/debt-account-directory.port.js";
import { UpdateDebtUseCase, type UpdateDebtCommand } from "./update-debt.use-case.js";

function unwrap<T>(result: Result<T, DomainError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}

const ws = unwrap(WorkspaceId.create("ws-update-debt"));

class FakeDebtRepository implements DebtRepositoryPort {
  readonly stored = new Map<string, Debt>();
  async save(debt: Debt): Promise<void> {
    this.stored.set(debt.id, debt);
  }
  async list(): Promise<Debt[]> {
    return [...this.stored.values()];
  }
  async findById(
    _workspaceId: WorkspaceId,
    debtId: string,
  ): Promise<Debt | null> {
    return this.stored.get(debtId) ?? null;
  }
  async remove(debt: Debt): Promise<void> {
    this.stored.delete(debt.id);
  }
}

const LOAN_ACCOUNT = {
  id: "acc-loan",
  name: "Préstamo auto",
  currency: "PEN",
  kind: "loan",
};
const DRIFTED_ACCOUNT = {
  id: "acc-drift",
  name: "Cuenta corriente",
  currency: "PEN",
  kind: "bank",
};

function listerWith(
  accounts: readonly (typeof LOAN_ACCOUNT)[],
): DebtAccountListerPort {
  return { execute: async () => [...accounts] };
}

function storedDebt(overrides: Record<string, unknown> = {}): Debt {
  return unwrap(
    Debt.create({
      id: "debt-1",
      workspaceId: ws,
      kind: "credit_card",
      name: "Visa BCP",
      balance: unwrap(Money.create("5000.00", "PEN")),
      annualRatePercentUnits: 2499,
      minInstallment: unwrap(Money.create("200.00", "PEN")),
      linkedAccountId: null,
      ...overrides,
    }),
  );
}

function command(overrides: Partial<UpdateDebtCommand> = {}): UpdateDebtCommand {
  return { workspaceId: ws, debtId: "debt-1", ...overrides };
}

describe("UpdateDebtUseCase (analytics-insights T6, S6)", () => {
  it("revises declared fields and returns the updated view", async () => {
    const repo = new FakeDebtRepository();
    repo.stored.set("debt-1", storedDebt());
    const useCase = new UpdateDebtUseCase(repo, listerWith([]));
    const result = await useCase.execute(
      command({ name: "Visa Interbank", annualRatePercent: 10, balance: "4200.00" }),
    );
    const view = unwrap(result);
    expect(view.name).toBe("Visa Interbank");
    expect(view.annualRatePercent).toBe("10.00");
    expect(view.balance).toBe("4200.00");
    expect(repo.stored.get("debt-1")?.name).toBe("Visa Interbank");
  });

  it("rejects an unknown or cross-workspace debt (DEBT_NOT_FOUND)", async () => {
    const repo = new FakeDebtRepository();
    const useCase = new UpdateDebtUseCase(repo, listerWith([]));
    const result = await useCase.execute(command({ debtId: "debt-ghost", name: "x" }));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("DEBT_NOT_FOUND");
    }
  });

  it("validates the link on re-linking (DEBT_ACCOUNT_NOT_FOUND / NOT_DEBT_KIND / CURRENCY_MISMATCH)", async () => {
    const repo = new FakeDebtRepository();
    repo.stored.set("debt-1", storedDebt());
    const useCase = new UpdateDebtUseCase(
      repo,
      listerWith([LOAN_ACCOUNT, DRIFTED_ACCOUNT]),
    );
    const ghost = await useCase.execute(command({ linkedAccountId: "acc-ghost" }));
    expect(ghost.ok).toBe(false);
    if (!ghost.ok) {
      expect(ghost.error.code).toBe("DEBT_ACCOUNT_NOT_FOUND");
    }
    const bank = await useCase.execute(command({ linkedAccountId: "acc-drift" }));
    expect(bank.ok).toBe(false);
    if (!bank.ok) {
      expect(bank.error.code).toBe("DEBT_ACCOUNT_NOT_DEBT_KIND");
    }
    // Stored link unchanged by the rejected revisions.
    expect(repo.stored.get("debt-1")?.linkedAccountId).toBeNull();
  });

  it("rejects re-linking to an account whose currency differs from the debt (DEBT_ACCOUNT_CURRENCY_MISMATCH)", async () => {
    const repo = new FakeDebtRepository();
    repo.stored.set("debt-1", storedDebt());
    const usdLoan = { ...LOAN_ACCOUNT, id: "acc-loan-usd", currency: "USD" };
    const useCase = new UpdateDebtUseCase(repo, listerWith([usdLoan]));
    const result = await useCase.execute(command({ linkedAccountId: "acc-loan-usd" }));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("DEBT_ACCOUNT_CURRENCY_MISMATCH");
    }
  });

  it("validates the STORED link on every mutation path — a kind-drifted account blocks any edit", async () => {
    const repo = new FakeDebtRepository();
    repo.stored.set("debt-1", storedDebt({ linkedAccountId: "acc-drift" }));
    // The account drifted to kind="bank" after the debt was linked.
    const useCase = new UpdateDebtUseCase(repo, listerWith([DRIFTED_ACCOUNT]));
    const result = await useCase.execute(command({ name: "Nuevo nombre" }));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("DEBT_ACCOUNT_NOT_DEBT_KIND");
    }
    expect(repo.stored.get("debt-1")?.name).toBe("Visa BCP");
  });

  it("unlinks with linkedAccountId:null and relinks through the same path", async () => {
    const repo = new FakeDebtRepository();
    repo.stored.set("debt-1", storedDebt({ linkedAccountId: "acc-loan" }));
    const useCase = new UpdateDebtUseCase(repo, listerWith([LOAN_ACCOUNT]));
    const unlinked = await useCase.execute(command({ linkedAccountId: null }));
    const view = unwrap(unlinked);
    expect(view.linkedAccountId).toBeNull();
    const relinked = await useCase.execute(command({ linkedAccountId: "acc-loan" }));
    expect(unwrap(relinked).linkedAccountName).toBe("Préstamo auto");
  });

  it("rejects a no-op revision (DEBT_NO_CHANGES) and percent errors (DEBT_RATE_INVALID)", async () => {
    const repo = new FakeDebtRepository();
    repo.stored.set("debt-1", storedDebt());
    const useCase = new UpdateDebtUseCase(repo, listerWith([]));
    const noOp = await useCase.execute(command({}));
    expect(noOp.ok).toBe(false);
    if (!noOp.ok) {
      expect(noOp.error.code).toBe("DEBT_NO_CHANGES");
    }
    const rate = await useCase.execute(command({ annualRatePercent: 24.555 }));
    expect(rate.ok).toBe(false);
    if (!rate.ok) {
      expect(rate.error.code).toBe("DEBT_RATE_INVALID");
    }
  });
});
