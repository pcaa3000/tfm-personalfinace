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
import { ListDebtsUseCase } from "./list-debts.use-case.js";

function unwrap<T>(result: Result<T, DomainError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}

const ws = unwrap(WorkspaceId.create("ws-list-debt"));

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

function makeDebt(id: string, linkedAccountId: string | null = null): Debt {
  return unwrap(
    Debt.create({
      id,
      workspaceId: ws,
      kind: "personal",
      name: `Debt ${id}`,
      balance: unwrap(Money.create("1000.00", "PEN")),
      annualRatePercentUnits: 1500,
      minInstallment: unwrap(Money.create("50.00", "PEN")),
      linkedAccountId,
    }),
  );
}

describe("ListDebtsUseCase (analytics-insights T6, S6)", () => {
  it("returns the workspace debts with linked-account names resolved", async () => {
    const repo = new FakeDebtRepository();
    repo.stored.set("debt-1", makeDebt("debt-1", "acc-loan"));
    repo.stored.set("debt-2", makeDebt("debt-2"));
    const accounts: DebtAccountListerPort = {
      execute: async () => [
        { id: "acc-loan", name: "Préstamo auto", currency: "PEN", kind: "loan" },
      ],
    };
    const views = await new ListDebtsUseCase(repo, accounts).execute({
      workspaceId: ws,
    });
    expect(views).toHaveLength(2);
    expect(views[0]?.linkedAccountName).toBe("Préstamo auto");
    expect(views[1]?.linkedAccountName).toBeNull();
  });

  it("keeps a debt whose linked account left the active catalog (empty name, never dropped)", async () => {
    const repo = new FakeDebtRepository();
    repo.stored.set("debt-1", makeDebt("debt-1", "acc-archived"));
    const accounts: DebtAccountListerPort = { execute: async () => [] };
    const views = await new ListDebtsUseCase(repo, accounts).execute({
      workspaceId: ws,
    });
    expect(views).toHaveLength(1);
    expect(views[0]?.linkedAccountId).toBe("acc-archived");
    expect(views[0]?.linkedAccountName).toBe("");
  });

  it("returns an empty list when the workspace declares no debts", async () => {
    const repo = new FakeDebtRepository();
    const accounts: DebtAccountListerPort = { execute: async () => [] };
    const views = await new ListDebtsUseCase(repo, accounts).execute({
      workspaceId: ws,
    });
    expect(views).toEqual([]);
  });
});
