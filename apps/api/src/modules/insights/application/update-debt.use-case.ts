import {
  DomainError,
  Money,
  WorkspaceId,
  err,
  ok,
  type Result,
} from "../../shared-kernel/index.js";
import { percentToUnits } from "../../savings/index.js";
import type { DebtRepositoryPort } from "./ports/debt-repository.port.js";
import {
  LINKABLE_DEBT_ACCOUNT_KINDS,
  type DebtAccountListerPort,
  type DebtAccountRef,
} from "./ports/debt-account-directory.port.js";
import { toDebtView, type DebtView } from "./debt.view.js";

export interface UpdateDebtCommand {
  readonly workspaceId: WorkspaceId;
  readonly debtId: string;
  readonly kind?: string;
  readonly name?: string;
  readonly balance?: string;
  /** Percent number, 0..100 with at most 2 decimals. */
  readonly annualRatePercent?: number;
  readonly minInstallment?: string;
  /** Re-link to another account, or null to clear the link. */
  readonly linkedAccountId?: string | null;
}

/**
 * PATCH /insights/debts/:id (analytics-insights T6, S6): edits the
 * declared debt profile. The link invariant is verified on EVERY
 * mutation path — the effective account (re-linked or already stored)
 * must exist, be `loan`/`credit_card` and share the debt's currency,
 * so a debt can never stay linked to an account whose kind drifted
 * after creation (same policy as the goal anchor invariant). A
 * re-link never reinterprets amounts: the debt keeps its own declared
 * balance currency — a mismatched account is an honest rejection, not
 * a silent conversion.
 */
export class UpdateDebtUseCase {
  constructor(
    private readonly debts: DebtRepositoryPort,
    private readonly accounts: DebtAccountListerPort,
  ) {}

  async execute(
    command: UpdateDebtCommand,
  ): Promise<Result<DebtView, DomainError>> {
    const debt = await this.debts.findById(
      command.workspaceId,
      command.debtId,
    );
    if (!debt) {
      return err(
        new DomainError(
          "DEBT_NOT_FOUND",
          `Debt does not exist in this workspace: ${command.debtId}`,
        ),
      );
    }

    const currency = debt.balance.currency.code;
    const effectiveLink =
      command.linkedAccountId !== undefined
        ? command.linkedAccountId
        : debt.linkedAccountId;
    const accounts = await this.accounts.execute(command.workspaceId);
    const link = UpdateDebtUseCase.validateLink(
      accounts,
      effectiveLink,
      currency,
    );
    if (!link.ok) {
      return link;
    }

    let balance: Money | undefined;
    if (command.balance !== undefined) {
      const parsed = Money.create(command.balance, currency);
      if (!parsed.ok) {
        return parsed;
      }
      balance = parsed.value;
    }
    let minInstallment: Money | undefined;
    if (command.minInstallment !== undefined) {
      const parsed = Money.create(command.minInstallment, currency);
      if (!parsed.ok) {
        return parsed;
      }
      minInstallment = parsed.value;
    }
    let rate: number | undefined;
    if (command.annualRatePercent !== undefined) {
      const parsed = percentToUnits(command.annualRatePercent);
      if (!parsed.ok) {
        return err(
          new DomainError("DEBT_RATE_INVALID", parsed.error.message),
        );
      }
      rate = parsed.value;
    }

    const revised = debt.revise({
      ...(command.kind !== undefined ? { kind: command.kind } : {}),
      ...(command.name !== undefined ? { name: command.name } : {}),
      ...(balance !== undefined ? { balance } : {}),
      ...(rate !== undefined ? { annualRatePercentUnits: rate } : {}),
      ...(minInstallment !== undefined ? { minInstallment } : {}),
      ...(command.linkedAccountId !== undefined
        ? { linkedAccountId: command.linkedAccountId }
        : {}),
    });
    if (!revised.ok) {
      return revised;
    }
    await this.debts.save(debt);
    return ok(toDebtView(debt, link.value?.name ?? null));
  }

  private static validateLink(
    accounts: readonly DebtAccountRef[],
    linkedAccountId: string | null,
    currency: string,
  ): Result<DebtAccountRef | null, DomainError> {
    if (linkedAccountId === null) {
      return ok(null);
    }
    const account = accounts.find((a) => a.id === linkedAccountId);
    if (!account) {
      return err(
        new DomainError(
          "DEBT_ACCOUNT_NOT_FOUND",
          `Account does not exist in this workspace: ${linkedAccountId}`,
        ),
      );
    }
    if (!LINKABLE_DEBT_ACCOUNT_KINDS.includes(account.kind)) {
      return err(
        new DomainError(
          "DEBT_ACCOUNT_NOT_DEBT_KIND",
          `A debt can only link to a loan/credit_card account; "${account.name}" is kind="${account.kind}"`,
        ),
      );
    }
    if (account.currency !== currency) {
      return err(
        new DomainError(
          "DEBT_ACCOUNT_CURRENCY_MISMATCH",
          `Linked account "${account.name}" is ${account.currency}, the debt is ${currency}`,
        ),
      );
    }
    return ok(account);
  }
}
