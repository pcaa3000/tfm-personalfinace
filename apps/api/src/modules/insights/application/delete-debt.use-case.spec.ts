import { describe, expect, it } from "vitest";

import {
  DomainError,
  Money,
  WorkspaceId,
  type Result,
} from "../../shared-kernel/index.js";
import { Debt } from "../domain/debt.js";
import type { DebtRepositoryPort } from "./ports/debt-repository.port.js";
import { DeleteDebtUseCase } from "./delete-debt.use-case.js";

function unwrap<T>(result: Result<T, DomainError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}

const ws = unwrap(WorkspaceId.create("ws-delete-debt"));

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

describe("DeleteDebtUseCase (analytics-insights T6, S6)", () => {
  it("hard-deletes the workspace debt", async () => {
    const repo = new FakeDebtRepository();
    repo.stored.set(
      "debt-1",
      unwrap(
        Debt.create({
          id: "debt-1",
          workspaceId: ws,
          kind: "other",
          name: "Deuda vieja",
          balance: unwrap(Money.create("10.00", "PEN")),
          annualRatePercentUnits: 0,
          minInstallment: unwrap(Money.create("0.00", "PEN")),
        }),
      ),
    );
    const result = await new DeleteDebtUseCase(repo).execute({
      workspaceId: ws,
      debtId: "debt-1",
    });
    expect(result.ok).toBe(true);
    expect(repo.stored.size).toBe(0);
  });

  it("rejects an unknown or cross-workspace debt (DEBT_NOT_FOUND)", async () => {
    const repo = new FakeDebtRepository();
    const result = await new DeleteDebtUseCase(repo).execute({
      workspaceId: ws,
      debtId: "debt-ghost",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("DEBT_NOT_FOUND");
    }
  });
});
