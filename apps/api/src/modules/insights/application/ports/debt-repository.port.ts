import type { WorkspaceId } from "../../../shared-kernel/index.js";
import type { Debt } from "../../domain/debt.js";

/**
 * Persistence port for the declared-debt registry (analytics-insights
 * T6, S6). All reads are workspace-scoped — a debt of another
 * workspace is invisible (`findById` answers null).
 */
export interface DebtRepositoryPort {
  /** Upserts the debt row keyed by its id. */
  save(debt: Debt): Promise<void>;
  /** Workspace debts in creation order. */
  list(workspaceId: WorkspaceId): Promise<Debt[]>;
  /** The workspace's debt, or null when absent/other workspace. */
  findById(
    workspaceId: WorkspaceId,
    debtId: string,
  ): Promise<Debt | null>;
  /** Hard delete — debts carry no dependent history in MVP. */
  remove(debt: Debt): Promise<void>;
}

export const DEBT_REPOSITORY = Symbol("DEBT_REPOSITORY");
