import type { DomainError, Result } from "../../../shared-kernel/index.js";
import type {
  RecordManualTransactionCommand,
  TransactionView,
} from "../../../ledger/index.js";

/**
 * Executes the distribution's transfer commands atomically (S6): all
 * commands commit in one database transaction or none does. The
 * composition root wires this to tx-scoped repositories running the
 * real RecordManualTransactionUseCase, so every ledger invariant
 * (INV-TFR-*, currency match, idempotency) applies unchanged.
 */
export interface SavingsTransferRunnerPort {
  run(
    commands: readonly RecordManualTransactionCommand[],
  ): Promise<Result<TransactionView[], DomainError>>;
}

export const SAVINGS_TRANSFER_RUNNER = Symbol("SAVINGS_TRANSFER_RUNNER");
