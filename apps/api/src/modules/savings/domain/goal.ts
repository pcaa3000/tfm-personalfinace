import {
  BusinessDate,
  DomainError,
  Money,
  WorkspaceId,
  err,
  ok,
  type Result,
} from "../../shared-kernel/index.js";

const GOAL_NAME_MAX_LENGTH = 64;

export interface GoalState {
  readonly id: string;
  readonly workspaceId: string;
  readonly name: string;
  readonly accountId: string;
  readonly targetAmount: Money;
  /** Stored as the ISO day ("YYYY-MM-DD") of the BusinessDate; null when unset. */
  readonly deadline: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface CreateGoalInput {
  readonly id: string;
  readonly workspaceId: WorkspaceId;
  readonly name: string;
  readonly accountId: string;
  readonly targetAmount: Money;
  /** ISO day ("YYYY-MM-DD") or null/undefined when the goal is open-ended. */
  readonly deadline?: string | null;
  /** Workspace IANA timezone — the deadline is a BusinessDate in it. */
  readonly timezone: string;
}

export interface ReviseGoalInput {
  readonly name?: string;
  readonly accountId?: string;
  readonly targetAmount?: Money;
  /** A new ISO day, or null to clear the deadline. */
  readonly deadline?: string | null;
  /** Workspace IANA timezone — revalidates any new deadline day. */
  readonly timezone: string;
}

function validateName(name: string): Result<string, DomainError> {
  const trimmed = name.trim();
  if (trimmed.length === 0 || trimmed.length > GOAL_NAME_MAX_LENGTH) {
    return err(
      new DomainError(
        "GOAL_NAME_INVALID",
        `Goal name must be 1..${GOAL_NAME_MAX_LENGTH} characters`,
      ),
    );
  }
  return ok(trimmed);
}

function validateTarget(target: Money): Result<Money, DomainError> {
  if (!target.isPositive()) {
    return err(
      new DomainError(
        "GOAL_TARGET_NOT_POSITIVE",
        "Goal target amount must be greater than zero",
      ),
    );
  }
  return ok(target);
}

/**
 * The deadline is a BusinessDate (docs: fecha límite opcional): reusing
 * its validator keeps the real-calendar-day invariant; only the ISO
 * day is stored, the timezone lives at the workspace level.
 */
function validateDeadline(
  deadline: string | null | undefined,
  timezone: string,
): Result<string | null, DomainError> {
  if (deadline === null || deadline === undefined) {
    return ok(null);
  }
  const day = BusinessDate.create(deadline, timezone);
  if (!day.ok) {
    return day;
  }
  return ok(day.value.isoDate);
}

/**
 * A savings goal (analytics-insights T9, S6 — L5): a named target amount
 * anchored to one `kind="savings"` account of the workspace. The anchor
 * constraint itself is enforced by the use cases on every mutation path
 * (the aggregate cannot query the account catalog); here the aggregate
 * owns its own field invariants — name length, positive Money target
 * (INV-DIN-02/03) and a real-day deadline.
 */
export class Goal {
  private constructor(
    readonly id: string,
    readonly workspaceId: WorkspaceId,
    private _name: string,
    private _accountId: string,
    private _targetAmount: Money,
    private _deadline: string | null,
    readonly createdAt: Date,
    private _updatedAt: Date,
  ) {}

  static create(input: CreateGoalInput): Result<Goal, DomainError> {
    const name = validateName(input.name);
    if (!name.ok) {
      return name;
    }
    const target = validateTarget(input.targetAmount);
    if (!target.ok) {
      return target;
    }
    const deadline = validateDeadline(input.deadline, input.timezone);
    if (!deadline.ok) {
      return deadline;
    }
    const now = new Date();
    return ok(
      new Goal(
        input.id,
        input.workspaceId,
        name.value,
        input.accountId,
        target.value,
        deadline.value,
        now,
        now,
      ),
    );
  }

  static reconstitute(state: GoalState): Goal {
    const workspaceId = WorkspaceId.create(state.workspaceId);
    if (!workspaceId.ok) {
      throw workspaceId.error;
    }
    return new Goal(
      state.id,
      workspaceId.value,
      state.name,
      state.accountId,
      state.targetAmount,
      state.deadline,
      state.createdAt,
      state.updatedAt,
    );
  }

  get name(): string {
    return this._name;
  }
  get accountId(): string {
    return this._accountId;
  }
  get targetAmount(): Money {
    return this._targetAmount;
  }
  get deadline(): string | null {
    return this._deadline;
  }
  get updatedAt(): Date {
    return this._updatedAt;
  }

  revise(input: ReviseGoalInput): Result<void, DomainError> {
    let name: string | undefined;
    if (input.name !== undefined) {
      const valid = validateName(input.name);
      if (!valid.ok) {
        return valid;
      }
      name = valid.value;
    }
    let target: Money | undefined;
    if (input.targetAmount !== undefined) {
      const valid = validateTarget(input.targetAmount);
      if (!valid.ok) {
        return valid;
      }
      target = valid.value;
    }
    let deadline: string | null | undefined;
    if (input.deadline !== undefined) {
      const valid = validateDeadline(input.deadline, input.timezone);
      if (!valid.ok) {
        return valid;
      }
      deadline = valid.value;
    }

    const unchanged =
      (name === undefined || name === this._name) &&
      (input.accountId === undefined || input.accountId === this._accountId) &&
      (target === undefined || target.equals(this._targetAmount)) &&
      (deadline === undefined || deadline === this._deadline);
    if (unchanged) {
      return err(
        new DomainError(
          "GOAL_NO_CHANGES",
          "A goal revision must change at least one field",
        ),
      );
    }

    if (name !== undefined) this._name = name;
    if (input.accountId !== undefined) this._accountId = input.accountId;
    if (target !== undefined) this._targetAmount = target;
    if (deadline !== undefined) this._deadline = deadline;
    this._updatedAt = new Date();
    return ok(undefined);
  }
}
