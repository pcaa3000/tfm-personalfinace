import { describe, expect, it } from "vitest";

import {
  DomainError,
  WorkspaceId,
  type Result,
} from "../../shared-kernel/index.js";
import { Debt } from "../domain/debt.js";
import type { DebtRepositoryPort } from "./ports/debt-repository.port.js";
import type { DebtAccountListerPort } from "./ports/debt-account-directory.port.js";
import { CreateDebtUseCase, type CreateDebtCommand } from "./create-debt.use-case.js";

function unwrap<T>(result: Result<T, DomainError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}

const ws = unwrap(WorkspaceId.create("ws-create-debt"));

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
const CARD_ACCOUNT = {
  id: "acc-card",
  name: "Visa",
  currency: "USD",
  kind: "credit_card",
};
const BANK_ACCOUNT = {
  id: "acc-bank",
  name: "Cuenta corriente",
  currency: "PEN",
  kind: "bank",
};

function listerWith(
  accounts: readonly (typeof LOAN_ACCOUNT)[],
): DebtAccountListerPort {
  return { execute: async () => [...accounts] };
}

let seq = 0;
const ids = { next: () => `debt-${++seq}` };

function command(overrides: Partial<CreateDebtCommand> = {}): CreateDebtCommand {
  return {
    workspaceId: ws,
    kind: "credit_card",
    name: "Visa BCP",
    balance: "5000.00",
    annualRatePercent: 24.99,
    minInstallment: "200.00",
    currency: "PEN",
    ...overrides,
  };
}

describe("CreateDebtUseCase (analytics-insights T6, S6)", () => {
  it("creates an unlinked debt — currency stays a client-declared field", async () => {
    const repo = new FakeDebtRepository();
    const useCase = new CreateDebtUseCase(repo, listerWith([]), ids);
    const result = await useCase.execute(command());
    expect(result.ok).toBe(true);
    const view = unwrap(result);
    expect(view.name).toBe("Visa BCP");
    expect(view.kind).toBe("credit_card");
    expect(view.balance).toBe("5000.00");
    expect(view.annualRatePercent).toBe("24.99");
    expect(view.minInstallment).toBe("200.00");
    expect(view.currency).toBe("PEN");
    expect(view.linkedAccountId).toBeNull();
    expect(view.linkedAccountName).toBeNull();
    expect(repo.stored.size).toBe(1);
  });

  it("creates a debt linked to a loan account and exposes the account name", async () => {
    const repo = new FakeDebtRepository();
    const useCase = new CreateDebtUseCase(
      repo,
      listerWith([LOAN_ACCOUNT, BANK_ACCOUNT]),
      ids,
    );
    const result = await useCase.execute(
      command({ kind: "auto", name: "Crédito auto", linkedAccountId: "acc-loan" }),
    );
    const view = unwrap(result);
    expect(view.linkedAccountId).toBe("acc-loan");
    expect(view.linkedAccountName).toBe("Préstamo auto");
  });

  it("rejects a linked account that does not exist in the workspace (DEBT_ACCOUNT_NOT_FOUND)", async () => {
    const repo = new FakeDebtRepository();
    const useCase = new CreateDebtUseCase(repo, listerWith([BANK_ACCOUNT]), ids);
    const result = await useCase.execute(command({ linkedAccountId: "acc-ghost" }));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("DEBT_ACCOUNT_NOT_FOUND");
    }
    expect(repo.stored.size).toBe(0);
  });

  it("rejects a linked account that is not loan/credit_card (DEBT_ACCOUNT_NOT_DEBT_KIND)", async () => {
    const repo = new FakeDebtRepository();
    const useCase = new CreateDebtUseCase(repo, listerWith([BANK_ACCOUNT]), ids);
    const result = await useCase.execute(command({ linkedAccountId: "acc-bank" }));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("DEBT_ACCOUNT_NOT_DEBT_KIND");
    }
    expect(repo.stored.size).toBe(0);
  });

  it("rejects a linked account in another currency (DEBT_ACCOUNT_CURRENCY_MISMATCH)", async () => {
    const repo = new FakeDebtRepository();
    const useCase = new CreateDebtUseCase(repo, listerWith([CARD_ACCOUNT]), ids);
    const result = await useCase.execute(command({ linkedAccountId: "acc-card" }));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("DEBT_ACCOUNT_CURRENCY_MISMATCH");
    }
    expect(repo.stored.size).toBe(0);
  });

  it("rejects a percent beyond the 0.01-unit scale (DEBT_RATE_INVALID)", async () => {
    const repo = new FakeDebtRepository();
    const useCase = new CreateDebtUseCase(repo, listerWith([]), ids);
    for (const annualRatePercent of [24.555, 100.01, -1]) {
      const result = await useCase.execute(command({ annualRatePercent }));
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("DEBT_RATE_INVALID");
      }
    }
    expect(repo.stored.size).toBe(0);
  });

  it("propagates Money boundary errors and keeps stored data untouched", async () => {
    const repo = new FakeDebtRepository();
    const useCase = new CreateDebtUseCase(repo, listerWith([]), ids);
    const result = await useCase.execute(command({ balance: "abc" }));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toContain("MONEY");
    }
    expect(repo.stored.size).toBe(0);
  });
});
