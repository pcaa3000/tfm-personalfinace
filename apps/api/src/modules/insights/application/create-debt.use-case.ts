import {
  CurrencyCode,
  DomainError,
  Money,
  WorkspaceId,
  err,
  ok,
  type Result,
} from "../../shared-kernel/index.js";
import { percentToUnits } from "../../savings/index.js";
import type { IdGenerator } from "../../ledger/index.js";
import { Debt } from "../domain/debt.js";
import type { DebtRepositoryPort } from "./ports/debt-repository.port.js";
import {
  LINKABLE_DEBT_ACCOUNT_KINDS,
  type DebtAccountListerPort,
} from "./ports/debt-account-directory.port.js";
import { toDebtView, type DebtView } from "./debt.view.js";

export interface CreateDebtCommand {
  readonly workspaceId: WorkspaceId;
  readonly kind: string;
  readonly name: string;
  /** Decimal string in the declared currency. */
  readonly balance: string;
  /** Percent number, 0..100 with at most 2 decimals (0.01-unit scale). */
  readonly annualRatePercent: number;
  /** Decimal string in the declared currency; "0" is allowed. */
  readonly minInstallment: string;
  readonly currency: string;
  /** Must resolve to an ACTIVE `loan`/`credit_card` account of the
   * workspace in the SAME currency as the debt. */
  readonly linkedAccountId?: string | null;
}

/**
 * POST /insights/debts (analytics-insights T6, S6): creates a declared
 * debt profile. The optional account link is validated HERE and in
 * UpdateDebtUseCase — every mutation path verifies the account exists
 * in the workspace, is `loan`/`credit_card` kind and shares the debt's
 * currency (the same anchor-invariant policy the goals use cases apply
 * for `kind="savings"` accounts).
 */
export class CreateDebtUseCase {
  constructor(
    private readonly debts: DebtRepositoryPort,
    private readonly accounts: DebtAccountListerPort,
    private readonly ids: IdGenerator,
  ) {}

  async execute(
    command: CreateDebtCommand,
  ): Promise<Result<DebtView, DomainError>> {
    const currency = CurrencyCode.create(command.currency);
    if (!currency.ok) {
      return currency;
    }
    const link = await this.validateLink(
      command.workspaceId,
      command.linkedAccountId ?? null,
      currency.value.code,
    );
    if (!link.ok) {
      return link;
    }
    const balance = Money.create(command.balance, currency.value.code);
    if (!balance.ok) {
      return balance;
    }
    const minInstallment = Money.create(
      command.minInstallment,
      currency.value.code,
    );
    if (!minInstallment.ok) {
      return minInstallment;
    }
    const rate = percentToUnits(command.annualRatePercent);
    if (!rate.ok) {
      return err(
        new DomainError("DEBT_RATE_INVALID", rate.error.message),
      );
    }
    const debt = Debt.create({
      id: this.ids.next(),
      workspaceId: command.workspaceId,
      kind: command.kind,
      name: command.name,
      balance: balance.value,
      annualRatePercentUnits: rate.value,
      minInstallment: minInstallment.value,
      linkedAccountId: link.value?.id ?? null,
    });
    if (!debt.ok) {
      return debt;
    }
    await this.debts.save(debt.value);
    return ok(toDebtView(debt.value, link.value?.name ?? null));
  }

  /**
   * The link invariant on EVERY mutation path: the account must exist
   * in the workspace (active catalog), be `loan`/`credit_card` and
   * share the debt's currency. Returns the resolved account ref.
   */
  private async validateLink(
    workspaceId: WorkspaceId,
    linkedAccountId: string | null,
    currency: string,
  ): Promise<
    Result<{ readonly id: string; readonly name: string } | null, DomainError>
  > {
    if (linkedAccountId === null) {
      return ok(null);
    }
    const accounts = await this.accounts.execute(workspaceId);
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
    return ok({ id: account.id, name: account.name });
  }
}
