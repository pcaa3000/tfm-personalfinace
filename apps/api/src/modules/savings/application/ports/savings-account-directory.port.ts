import type {
  DomainError,
  Result,
  WorkspaceId,
} from "../../../shared-kernel/index.js";

/** Minimal account projection the savings module needs. */
export interface SavingsAccountRef {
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
export interface SavingsAccountListerPort {
  execute(
    workspaceId: WorkspaceId,
    options?: { includeArchived?: boolean },
  ): Promise<SavingsAccountRef[]>;
}

/**
 * Structural subset of CreateAccountUseCase: account creation keeps
 * every invariant of the accounts module (name uniqueness,
 * INV-MON-03 currency-enabled check, kind validation).
 */
export interface SavingsAccountCreatorPort {
  execute(command: {
    workspaceId: WorkspaceId;
    name: string;
    currency: string;
    kind: string;
  }): Promise<Result<SavingsAccountRef, DomainError>>;
}
