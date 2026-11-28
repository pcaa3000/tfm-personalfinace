import {
  DomainError,
  Money,
  WorkspaceId,
  err,
  ok,
  type Result,
} from "../../shared-kernel/index.js";

const CONCEPT_MAX_LENGTH = 140;

export const BUDGET_ENTRY_TYPES = ["income", "expense", "saving", "debt"] as const;
export type BudgetEntryType = (typeof BUDGET_ENTRY_TYPES)[number];

export const BUDGET_FREQUENCIES = ["monthly", "annual"] as const;
export type BudgetFrequency = (typeof BUDGET_FREQUENCIES)[number];

export interface BudgetEntryState {
  readonly id: string;
  readonly workspaceId: string;
  readonly type: BudgetEntryType;
  readonly categoryId: string | null;
  readonly concept: string;
  readonly frequency: BudgetFrequency;
  readonly amount: Money;
  readonly notes: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface CreateBudgetEntryInput {
  readonly id: string;
  readonly workspaceId: WorkspaceId;
  readonly type: BudgetEntryType;
  readonly categoryId: string | null;
  readonly concept: string;
  readonly frequency: BudgetFrequency;
  readonly amount: Money;
  readonly notes?: string | null;
}

export interface ReviseBudgetEntryInput {
  readonly type?: BudgetEntryType;
  /** A new category id, or null to clear the association. */
  readonly categoryId?: string | null;
  readonly concept?: string;
  readonly frequency?: BudgetFrequency;
  readonly amount?: Money;
  /** New notes, or null to clear them. */
  readonly notes?: string | null;
}

function validateType(type: string): Result<BudgetEntryType, DomainError> {
  if (!(BUDGET_ENTRY_TYPES as readonly string[]).includes(type)) {
    return err(
      new DomainError(
        "BUDGET_TYPE_INVALID",
        `Budget entry type must be one of ${BUDGET_ENTRY_TYPES.join("|")}, got: ${JSON.stringify(type)}`,
      ),
    );
  }
  return ok(type as BudgetEntryType);
}

function validateFrequency(
  frequency: string,
): Result<BudgetFrequency, DomainError> {
  if (!(BUDGET_FREQUENCIES as readonly string[]).includes(frequency)) {
    return err(
      new DomainError(
        "BUDGET_FREQUENCY_INVALID",
        `Budget entry frequency must be one of ${BUDGET_FREQUENCIES.join("|")}, got: ${JSON.stringify(frequency)}`,
      ),
    );
  }
  return ok(frequency as BudgetFrequency);
}

function validateConcept(concept: string): Result<string, DomainError> {
  const trimmed = concept.trim();
  if (trimmed.length === 0 || trimmed.length > CONCEPT_MAX_LENGTH) {
    return err(
      new DomainError(
        "BUDGET_CONCEPT_INVALID",
        `Budget entry concept must be 1..${CONCEPT_MAX_LENGTH} characters`,
      ),
    );
  }
  return ok(trimmed);
}

/** INV-PRB-01: the entry amount is positive and single-currency. */
function validateAmount(amount: Money): Result<Money, DomainError> {
  if (!amount.isPositive()) {
    return err(
      new DomainError(
        "BUDGET_AMOUNT_NOT_POSITIVE",
        "Budget entry amount must be greater than zero",
      ),
    );
  }
  return ok(amount);
}

function normalizeNotes(notes: string | null | undefined): string | null {
  const trimmed = notes?.trim() ?? "";
  return trimmed.length === 0 ? null : trimmed;
}

/**
 * An annual planning budget entry (annual-budget T3, S1 — docs/04
 * "Presupuestos"): a typed projected amount (`income|expense|saving|debt`)
 * with `monthly|annual` frequency. The aggregate owns its field
 * invariants — valid type/frequency, non-empty concept, positive
 * single-currency Money (INV-PRB-01). INV-PRB-05: the workspace is set
 * at creation and `revise` has no workspace input — an entry can never
 * be reassigned. `categoryId` is an optional soft reference (no
 * existence enforcement in MVP — same policy as ledger transactions).
 * INV-PRB-04: the budget is informational — nothing here ever blocks.
 */
export class BudgetEntry {
  private constructor(
    readonly id: string,
    readonly workspaceId: WorkspaceId,
    private _type: BudgetEntryType,
    private _categoryId: string | null,
    private _concept: string,
    private _frequency: BudgetFrequency,
    private _amount: Money,
    private _notes: string | null,
    readonly createdAt: Date,
    private _updatedAt: Date,
  ) {}

  static create(
    input: CreateBudgetEntryInput,
  ): Result<BudgetEntry, DomainError> {
    const type = validateType(input.type);
    if (!type.ok) {
      return type;
    }
    const frequency = validateFrequency(input.frequency);
    if (!frequency.ok) {
      return frequency;
    }
    const concept = validateConcept(input.concept);
    if (!concept.ok) {
      return concept;
    }
    const amount = validateAmount(input.amount);
    if (!amount.ok) {
      return amount;
    }
    const now = new Date();
    return ok(
      new BudgetEntry(
        input.id,
        input.workspaceId,
        type.value,
        input.categoryId,
        concept.value,
        frequency.value,
        amount.value,
        normalizeNotes(input.notes),
        now,
        now,
      ),
    );
  }

  static reconstitute(state: BudgetEntryState): BudgetEntry {
    const workspaceId = WorkspaceId.create(state.workspaceId);
    if (!workspaceId.ok) {
      throw workspaceId.error;
    }
    return new BudgetEntry(
      state.id,
      workspaceId.value,
      state.type,
      state.categoryId,
      state.concept,
      state.frequency,
      state.amount,
      state.notes,
      state.createdAt,
      state.updatedAt,
    );
  }

  get type(): BudgetEntryType {
    return this._type;
  }
  get categoryId(): string | null {
    return this._categoryId;
  }
  get concept(): string {
    return this._concept;
  }
  get frequency(): BudgetFrequency {
    return this._frequency;
  }
  get amount(): Money {
    return this._amount;
  }
  get notes(): string | null {
    return this._notes;
  }
  get updatedAt(): Date {
    return this._updatedAt;
  }

  revise(input: ReviseBudgetEntryInput): Result<void, DomainError> {
    let type: BudgetEntryType | undefined;
    if (input.type !== undefined) {
      const valid = validateType(input.type);
      if (!valid.ok) {
        return valid;
      }
      type = valid.value;
    }
    let frequency: BudgetFrequency | undefined;
    if (input.frequency !== undefined) {
      const valid = validateFrequency(input.frequency);
      if (!valid.ok) {
        return valid;
      }
      frequency = valid.value;
    }
    let concept: string | undefined;
    if (input.concept !== undefined) {
      const valid = validateConcept(input.concept);
      if (!valid.ok) {
        return valid;
      }
      concept = valid.value;
    }
    let amount: Money | undefined;
    if (input.amount !== undefined) {
      const valid = validateAmount(input.amount);
      if (!valid.ok) {
        return valid;
      }
      amount = valid.value;
    }
    const notes =
      input.notes === undefined ? undefined : normalizeNotes(input.notes);

    const unchanged =
      (type === undefined || type === this._type) &&
      (input.categoryId === undefined ||
        input.categoryId === this._categoryId) &&
      (concept === undefined || concept === this._concept) &&
      (frequency === undefined || frequency === this._frequency) &&
      (amount === undefined || amount.equals(this._amount)) &&
      (notes === undefined || notes === this._notes);
    if (unchanged) {
      return err(
        new DomainError(
          "BUDGET_NO_CHANGES",
          "A budget entry revision must change at least one field",
        ),
      );
    }

    if (type !== undefined) this._type = type;
    if (input.categoryId !== undefined) this._categoryId = input.categoryId;
    if (concept !== undefined) this._concept = concept;
    if (frequency !== undefined) this._frequency = frequency;
    if (amount !== undefined) this._amount = amount;
    if (notes !== undefined) this._notes = notes;
    this._updatedAt = new Date();
    return ok(undefined);
  }
}
