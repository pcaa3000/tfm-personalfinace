import {
  CurrencyCode,
  DomainError,
  Money,
  WorkspaceId,
  err,
  ok,
  type Result,
} from "../../shared-kernel/index.js";

/**
 * Declared-debt kinds (analytics-insights T6, S6 — L3): the LP treats
 * every kind uniformly; the taxonomy drives UI labels and
 * traceability, never the math.
 */
export const DEBT_KINDS = [
  "credit_card",
  "mortgage",
  "education",
  "auto",
  "business",
  "personal",
  "travel",
  "other",
] as const;

export type DebtKind = (typeof DEBT_KINDS)[number];

const DEBT_NAME_MAX_LENGTH = 64;

/**
 * Annual rates share the savings-plan 0.01-unit scale — 10 000 units =
 * 100.00% (docs/04 "Porcentaje"); the same bound keeps declared APRs
 * inside the MVP range. The use case converts the boundary percent
 * with the shared `percentToUnits`.
 */
export const DEBT_RATE_MAX_UNITS = 10_000;

export interface DebtState {
  readonly id: string;
  readonly workspaceId: string;
  readonly kind: DebtKind;
  readonly name: string;
  readonly balance: Money;
  readonly annualRatePercentUnits: number;
  readonly minInstallment: Money;
  readonly linkedAccountId: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface CreateDebtInput {
  readonly id: string;
  readonly workspaceId: WorkspaceId;
  readonly kind: string;
  readonly name: string;
  readonly balance: Money;
  readonly annualRatePercentUnits: number;
  readonly minInstallment: Money;
  /** Optional link to a loan/credit_card account — the workspace/kind
   * invariant itself is enforced by the use cases on every path. */
  readonly linkedAccountId?: string | null;
}

export interface ReviseDebtInput {
  readonly kind?: string;
  readonly name?: string;
  readonly balance?: Money;
  readonly annualRatePercentUnits?: number;
  readonly minInstallment?: Money;
  /** A new account id, or null to clear the link. */
  readonly linkedAccountId?: string | null;
}

function validateKind(kind: string): Result<DebtKind, DomainError> {
  if (!DEBT_KINDS.includes(kind as DebtKind)) {
    return err(
      new DomainError(
        "DEBT_KIND_INVALID",
        `Debt kind must be one of: ${DEBT_KINDS.join(", ")}`,
      ),
    );
  }
  return ok(kind as DebtKind);
}

function validateName(name: string): Result<string, DomainError> {
  const trimmed = name.trim();
  if (trimmed.length === 0 || trimmed.length > DEBT_NAME_MAX_LENGTH) {
    return err(
      new DomainError(
        "DEBT_NAME_INVALID",
        `Debt name must be 1..${DEBT_NAME_MAX_LENGTH} characters`,
      ),
    );
  }
  return ok(trimmed);
}

function validateBalance(balance: Money): Result<Money, DomainError> {
  if (!balance.isPositive()) {
    return err(
      new DomainError(
        "DEBT_BALANCE_NOT_POSITIVE",
        "Debt balance must be greater than zero",
      ),
    );
  }
  return ok(balance);
}

function validateRate(units: number): Result<number, DomainError> {
  if (!Number.isInteger(units) || units < 0 || units > DEBT_RATE_MAX_UNITS) {
    return err(
      new DomainError(
        "DEBT_RATE_INVALID",
        `Annual rate units must be an integer 0..${DEBT_RATE_MAX_UNITS}, got: ${units}`,
      ),
    );
  }
  return ok(units);
}

function validateMinInstallment(
  minInstallment: Money,
  currency: CurrencyCode,
): Result<Money, DomainError> {
  if (!minInstallment.currency.equals(currency)) {
    return err(
      new DomainError(
        "DEBT_CURRENCY_MISMATCH",
        `Minimum installment currency ${minInstallment.currency.code} does not match balance currency ${currency.code}`,
      ),
    );
  }
  if (minInstallment.minorUnits < 0n) {
    return err(
      new DomainError(
        "DEBT_MIN_INSTALLMENT_INVALID",
        "Minimum installment cannot be negative",
      ),
    );
  }
  return ok(minInstallment);
}

/**
 * A declared debt profile (analytics-insights T6, S6): the user's own
 * declared balance, annual rate and minimum installment — no full
 * amortization entity in MVP, the declared profile is enough for the
 * LP. The aggregate owns its field invariants; the optional link to a
 * `loan`/`credit_card` account is validated by the use cases on every
 * mutation path (create, revise and a kind-drifted stored link).
 */
export class Debt {
  private constructor(
    readonly id: string,
    readonly workspaceId: WorkspaceId,
    private _kind: DebtKind,
    private _name: string,
    private _balance: Money,
    private _annualRatePercentUnits: number,
    private _minInstallment: Money,
    private _linkedAccountId: string | null,
    readonly createdAt: Date,
    private _updatedAt: Date,
  ) {}

  static create(input: CreateDebtInput): Result<Debt, DomainError> {
    const kind = validateKind(input.kind);
    if (!kind.ok) {
      return kind;
    }
    const name = validateName(input.name);
    if (!name.ok) {
      return name;
    }
    const balance = validateBalance(input.balance);
    if (!balance.ok) {
      return balance;
    }
    const rate = validateRate(input.annualRatePercentUnits);
    if (!rate.ok) {
      return rate;
    }
    const minInstallment = validateMinInstallment(
      input.minInstallment,
      balance.value.currency,
    );
    if (!minInstallment.ok) {
      return minInstallment;
    }
    const now = new Date();
    return ok(
      new Debt(
        input.id,
        input.workspaceId,
        kind.value,
        name.value,
        balance.value,
        rate.value,
        minInstallment.value,
        input.linkedAccountId ?? null,
        now,
        now,
      ),
    );
  }

  static reconstitute(state: DebtState): Debt {
    const workspaceId = WorkspaceId.create(state.workspaceId);
    if (!workspaceId.ok) {
      throw workspaceId.error;
    }
    return new Debt(
      state.id,
      workspaceId.value,
      state.kind,
      state.name,
      state.balance,
      state.annualRatePercentUnits,
      state.minInstallment,
      state.linkedAccountId,
      state.createdAt,
      state.updatedAt,
    );
  }

  get kind(): DebtKind {
    return this._kind;
  }
  get name(): string {
    return this._name;
  }
  get balance(): Money {
    return this._balance;
  }
  get annualRatePercentUnits(): number {
    return this._annualRatePercentUnits;
  }
  get minInstallment(): Money {
    return this._minInstallment;
  }
  get linkedAccountId(): string | null {
    return this._linkedAccountId;
  }
  get updatedAt(): Date {
    return this._updatedAt;
  }

  revise(input: ReviseDebtInput): Result<void, DomainError> {
    let kind: DebtKind | undefined;
    if (input.kind !== undefined) {
      const valid = validateKind(input.kind);
      if (!valid.ok) {
        return valid;
      }
      kind = valid.value;
    }
    let name: string | undefined;
    if (input.name !== undefined) {
      const valid = validateName(input.name);
      if (!valid.ok) {
        return valid;
      }
      name = valid.value;
    }
    let balance: Money | undefined;
    if (input.balance !== undefined) {
      const valid = validateBalance(input.balance);
      if (!valid.ok) {
        return valid;
      }
      balance = valid.value;
    }
    let rate: number | undefined;
    if (input.annualRatePercentUnits !== undefined) {
      const valid = validateRate(input.annualRatePercentUnits);
      if (!valid.ok) {
        return valid;
      }
      rate = valid.value;
    }
    let minInstallment: Money | undefined;
    if (input.minInstallment !== undefined) {
      const valid = validateMinInstallment(
        input.minInstallment,
        (balance ?? this._balance).currency,
      );
      if (!valid.ok) {
        return valid;
      }
      minInstallment = valid.value;
    }
    // Rebalance + min-installment changes keep the currency of the
    // effective balance; a balance in a new currency validates the
    // effective min installment against it.
    if (
      balance !== undefined &&
      minInstallment === undefined &&
      !this._minInstallment.currency.equals(balance.currency)
    ) {
      return err(
        new DomainError(
          "DEBT_CURRENCY_MISMATCH",
          `Minimum installment currency ${this._minInstallment.currency.code} does not match balance currency ${balance.currency.code}`,
        ),
      );
    }

    const unchanged =
      (kind === undefined || kind === this._kind) &&
      (name === undefined || name === this._name) &&
      (balance === undefined || balance.equals(this._balance)) &&
      (rate === undefined || rate === this._annualRatePercentUnits) &&
      (minInstallment === undefined ||
        minInstallment.equals(this._minInstallment)) &&
      (input.linkedAccountId === undefined ||
        input.linkedAccountId === this._linkedAccountId);
    if (unchanged) {
      return err(
        new DomainError(
          "DEBT_NO_CHANGES",
          "A debt revision must change at least one field",
        ),
      );
    }

    if (kind !== undefined) this._kind = kind;
    if (name !== undefined) this._name = name;
    if (balance !== undefined) this._balance = balance;
    if (rate !== undefined) this._annualRatePercentUnits = rate;
    if (minInstallment !== undefined) this._minInstallment = minInstallment;
    if (input.linkedAccountId !== undefined) {
      this._linkedAccountId = input.linkedAccountId;
    }
    this._updatedAt = new Date();
    return ok(undefined);
  }
}
