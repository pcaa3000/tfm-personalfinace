import { and, asc, eq } from "drizzle-orm";

import { insightsDebts } from "../../../drizzle/schema.js";
import type { DrizzleDb } from "../../../drizzle/db.js";
import { Money, WorkspaceId } from "../../shared-kernel/index.js";
import { Debt, type DebtKind, type DebtState } from "../domain/debt.js";
import type { DebtRepositoryPort } from "../application/ports/debt-repository.port.js";

type DebtRow = typeof insightsDebts.$inferSelect;

function toDomain(row: DebtRow): Debt {
  const balance = Money.fromMinorUnits(row.balanceMinor, row.currency);
  if (!balance.ok) {
    throw balance.error;
  }
  const minInstallment = Money.fromMinorUnits(
    row.minInstallmentMinor,
    row.currency,
  );
  if (!minInstallment.ok) {
    throw minInstallment.error;
  }
  const state: DebtState = {
    id: row.id,
    workspaceId: row.workspaceId,
    kind: row.kind as DebtKind,
    name: row.name,
    balance: balance.value,
    annualRatePercentUnits: row.annualRatePercentUnits,
    minInstallment: minInstallment.value,
    linkedAccountId: row.linkedAccountId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
  return Debt.reconstitute(state);
}

/**
 * Drizzle implementation of {@link DebtRepositoryPort}
 * (analytics-insights T6, S6). `save` upserts on the primary key like
 * the account/goal repositories; every read stays workspace-scoped.
 */
export class DrizzleDebtRepository implements DebtRepositoryPort {
  constructor(private readonly db: DrizzleDb) {}

  async save(debt: Debt): Promise<void> {
    await this.db
      .insert(insightsDebts)
      .values({
        id: debt.id,
        workspaceId: debt.workspaceId.value,
        kind: debt.kind,
        name: debt.name,
        balanceMinor: debt.balance.minorUnits,
        annualRatePercentUnits: debt.annualRatePercentUnits,
        minInstallmentMinor: debt.minInstallment.minorUnits,
        currency: debt.balance.currency.code,
        linkedAccountId: debt.linkedAccountId,
        createdAt: debt.createdAt,
        updatedAt: debt.updatedAt,
      })
      .onConflictDoUpdate({
        target: insightsDebts.id,
        set: {
          kind: debt.kind,
          name: debt.name,
          balanceMinor: debt.balance.minorUnits,
          annualRatePercentUnits: debt.annualRatePercentUnits,
          minInstallmentMinor: debt.minInstallment.minorUnits,
          currency: debt.balance.currency.code,
          linkedAccountId: debt.linkedAccountId,
          updatedAt: debt.updatedAt,
        },
      });
  }

  async list(workspaceId: WorkspaceId): Promise<Debt[]> {
    const rows = await this.db
      .select()
      .from(insightsDebts)
      .where(eq(insightsDebts.workspaceId, workspaceId.value))
      .orderBy(asc(insightsDebts.createdAt));
    return rows.map(toDomain);
  }

  async findById(
    workspaceId: WorkspaceId,
    debtId: string,
  ): Promise<Debt | null> {
    const rows = await this.db
      .select()
      .from(insightsDebts)
      .where(
        and(
          eq(insightsDebts.id, debtId),
          eq(insightsDebts.workspaceId, workspaceId.value),
        ),
      )
      .limit(1);
    const row = rows[0];
    return row ? toDomain(row) : null;
  }

  async remove(debt: Debt): Promise<void> {
    await this.db
      .delete(insightsDebts)
      .where(
        and(
          eq(insightsDebts.id, debt.id),
          eq(insightsDebts.workspaceId, debt.workspaceId.value),
        ),
      );
  }
}
