import type { WorkspaceId } from "../../../shared-kernel/index.js";

/** Minimal account projection the insights debt link needs. */
export interface DebtAccountRef {
  readonly id: string;
  readonly name: string;
  readonly currency: string;
  readonly kind: string;
}

/**
 * Structural subset of the accounts module's ListAccountsUseCase —
 * wired to the real use case in the composition root so listing shares
 * its semantics (active accounts only by default).
 */
export interface DebtAccountListerPort {
  execute(
    workspaceId: WorkspaceId,
    options?: { includeArchived?: boolean },
  ): Promise<DebtAccountRef[]>;
}

/**
 * Account kinds a debt may link to (S6 — L2/L3): the declared profile
 * optionally anchors to a real `loan` or `credit_card` account of the
 * same workspace and currency.
 */
export const LINKABLE_DEBT_ACCOUNT_KINDS: readonly string[] = [
  "loan",
  "credit_card",
];

export const DEBT_ACCOUNT_LISTER = Symbol("DEBT_ACCOUNT_LISTER");
