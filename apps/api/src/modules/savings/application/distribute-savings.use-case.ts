import {
  BusinessDate,
  DomainError,
  Money,
  WorkspaceId,
  err,
  ok,
  type Result,
} from "../../shared-kernel/index.js";
import type { Clock, IdGenerator } from "../../ledger/index.js";
import type { RecordManualTransactionCommand } from "../../ledger/index.js";
import { localCalendarDateInTimezone } from "../../reports/index.js";
import { distributeMinorUnits } from "../domain/distribution.js";
import type { EnsureSavingsPlanUseCase } from "./ensure-savings-plan.use-case.js";
import type { SavingsAccountListerPort } from "./ports/savings-account-directory.port.js";
import type { SavingsTransferRunnerPort } from "./ports/savings-transfer-runner.port.js";

export interface DistributeSavingsCommand {
  readonly workspaceId: WorkspaceId;
  /** Workspace IANA timezone — stamps the default business date. */
  readonly timezone: string;
  readonly sourceAccountId: string;
  /** Total to distribute, integer minor units. Must be > 0. */
  readonly amountMinor: bigint;
  /** Optional; defaults to the source account currency. */
  readonly currency?: string;
  /** Optional YYYY-MM-DD; defaults to today in the workspace timezone. */
  readonly businessDate?: string;
  /**
   * Optional client key: each leg's idempotency key is derived as
   * `<key>:<accountId>`, so a retried call replays instead of
   * duplicating (ledger dedups on workspace+key). Absent → generated.
   */
  readonly idempotencyKey?: string;
  readonly actor: string;
}

export interface SavingsTransferView {
  readonly transactionId: string;
  readonly destinationAccountId: string;
  readonly amountMinor: string;
}

export interface DistributeSavingsView {
  readonly distributionId: string;
  readonly sourceAccountId: string;
  readonly currency: string;
  readonly businessDate: string;
  readonly amountMinor: string;
  readonly transfers: readonly SavingsTransferView[];
}

/**
 * Mass distribution (S6): one confirmed `transfer` per plan account
 * with a non-zero share, all inside a single database transaction via
 * {@link SavingsTransferRunnerPort}. The split follows the configured
 * percents with the deterministic residue rule of docs/04 (~L47-49).
 * Rejects: source in the plan, unknown source, amount ≤ 0, currency
 * mismatch with source or savings accounts.
 */
export class DistributeSavingsUseCase {
  constructor(
    private readonly ensure: EnsureSavingsPlanUseCase,
    private readonly accountLister: SavingsAccountListerPort,
    private readonly runner: SavingsTransferRunnerPort,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  async execute(
    command: DistributeSavingsCommand,
  ): Promise<Result<DistributeSavingsView, DomainError>> {
    if (command.amountMinor <= 0n) {
      return err(
        new DomainError(
          "SAVINGS_AMOUNT_NOT_POSITIVE",
          "Distribution amount must be greater than zero (INV-DIN-01)",
        ),
      );
    }

    const accounts = await this.accountLister.execute(command.workspaceId);
    const source = accounts.find((a) => a.id === command.sourceAccountId);
    if (!source) {
      return err(
        new DomainError(
          "ACCOUNT_NOT_FOUND",
          `Account does not exist in this workspace: ${command.sourceAccountId}`,
        ),
      );
    }

    const currency = command.currency ?? source.currency;
    if (currency !== source.currency) {
      return err(
        new DomainError(
          "ACCOUNT_CURRENCY_MISMATCH",
          `Distribution currency ${currency} does not match source account currency ${source.currency}`,
        ),
      );
    }

    // Bootstrap on first access, then reject a source that is itself a
    // plan destination (S6: transfers go INTO the savings accounts).
    const ensured = await this.ensure.execute({
      workspaceId: command.workspaceId,
      currency,
    });
    if (!ensured.ok) {
      return ensured;
    }
    const { plan, accounts: planAccounts } = ensured.value;
    if (plan.allocations.some((a) => a.accountId === source.id)) {
      return err(
        new DomainError(
          "SAVINGS_SOURCE_IS_PLAN_ACCOUNT",
          "The source account cannot be one of the savings plan accounts",
        ),
      );
    }
    const mismatched = planAccounts.find((a) => a.currency !== currency);
    if (mismatched) {
      return err(
        new DomainError(
          "ACCOUNT_CURRENCY_MISMATCH",
          `Distribution currency ${currency} does not match savings account currency ${mismatched.currency}`,
        ),
      );
    }

    const businessDate =
      command.businessDate ??
      localCalendarDateInTimezone(this.clock.now(), command.timezone);
    const validDate = BusinessDate.create(businessDate, command.timezone);
    if (!validDate.ok) {
      return validDate;
    }

    const percents = planAccounts.map((a) => plan.percentUnitsOf(a.id));
    const shares = distributeMinorUnits(command.amountMinor, percents);
    const distributionId =
      command.idempotencyKey ?? `savings-distribute:${this.ids.next()}`;

    const commands: RecordManualTransactionCommand[] = [];
    const parts: { accountId: string; share: bigint }[] = [];
    planAccounts.forEach((account, index) => {
      const share = shares[index] ?? 0n;
      if (share <= 0n) {
        return; // INV-DIN-01: a zero share records no transfer at all.
      }
      const amount = Money.fromMinorUnits(share, currency);
      if (!amount.ok) {
        throw amount.error;
      }
      parts.push({ accountId: account.id, share });
      commands.push({
        workspaceId: command.workspaceId,
        idempotencyKey: `${distributionId}:${account.id}`,
        type: "transfer",
        amount: amount.value.toDecimalString(),
        currency,
        businessDate,
        timezone: command.timezone,
        concept: `Ahorro → ${account.name}`,
        accountId: source.id,
        destinationAccountId: account.id,
        categoryId: null,
        origin: "manual",
        actor: command.actor,
      });
    });
    if (commands.length === 0) {
      return err(
        new DomainError(
          "SAVINGS_AMOUNT_NOT_POSITIVE",
          "Distribution amount is too small to fund any savings account",
        ),
      );
    }

    const ran = await this.runner.run(commands);
    if (!ran.ok) {
      return ran;
    }

    return ok({
      distributionId,
      sourceAccountId: source.id,
      currency,
      businessDate,
      amountMinor: command.amountMinor.toString(),
      transfers: ran.value.map((view, index) => ({
        transactionId: view.id,
        destinationAccountId: parts[index]!.accountId,
        amountMinor: parts[index]!.share.toString(),
      })),
    });
  }
}
