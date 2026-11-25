import {
  DomainError,
  WorkspaceId,
  err,
  ok,
  type Result,
} from "../../shared-kernel/index.js";

/**
 * Allocation percents are exact integer units with 0.01 resolution
 * (docs/04 "Porcentaje"): the plan's destinations must sum 10 000 units
 * = 100.00%.
 */
export const PERCENT_UNITS_TOTAL = 10_000;

/** Referencia inicial: 10% of confirmed income (S3, L1). */
export const DEFAULT_TARGET_PERCENT_UNITS = 1_000;

export interface SavingsTemplateSlot {
  readonly name: string;
  readonly percentUnits: number;
}

/** Base template (docs/04 plantilla base ~L385-398, S2). */
export const SAVINGS_TEMPLATE: readonly SavingsTemplateSlot[] = [
  { name: "Cuenta Independencia Financiera", percentUnits: 4000 },
  { name: "Cuenta Millonaria", percentUnits: 3000 },
  { name: "Cuenta Año Sabático", percentUnits: 1000 },
  { name: "Cuenta de las Compras Grandes", percentUnits: 1000 },
  { name: "Cuenta de Generosidad", percentUnits: 500 },
  { name: "Cuenta Impuestos", percentUnits: 500 },
];

/**
 * Converts a percent number (0..100, up to 2 decimals) into exact
 * integer units. Float noise is tolerated to 1e-9 then rounded — a
 * value like 33.33 must land exactly on 3333 units, while 33.333 is
 * rejected rather than silently truncated.
 */
export function percentToUnits(
  raw: number,
): Result<number, DomainError> {
  const scaled = raw * 100;
  const rounded = Math.round(scaled);
  if (
    !Number.isFinite(raw) ||
    raw < 0 ||
    raw > 100 ||
    Math.abs(scaled - rounded) > 1e-9
  ) {
    return err(
      new DomainError(
        "SAVINGS_PERCENT_INVALID",
        `Percent must be a number between 0 and 100 with at most 2 decimals, got: ${JSON.stringify(raw)}`,
      ),
    );
  }
  return ok(rounded);
}

/** Integer units → display percent (4000 → 40). */
export function unitsToPercent(units: number): number {
  return units / 100;
}

export interface SavingsAllocationInput {
  readonly accountId: string;
  readonly percentUnits: number;
}

export interface SavingsAllocation {
  readonly accountId: string;
  readonly percentUnits: number;
  readonly position: number;
}

export interface SavingsPlanState {
  readonly id: string;
  readonly workspaceId: string;
  readonly targetPercentUnits: number;
  readonly allocations: readonly SavingsAllocation[];
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

function validateAllocations(
  allocations: readonly SavingsAllocationInput[],
): Result<readonly SavingsAllocation[], DomainError> {
  if (allocations.length === 0) {
    return err(
      new DomainError(
        "SAVINGS_ALLOCATIONS_EMPTY",
        "A savings plan needs at least one allocation",
      ),
    );
  }
  const seen = new Set<string>();
  let sum = 0;
  for (const allocation of allocations) {
    if (seen.has(allocation.accountId)) {
      return err(
        new DomainError(
          "SAVINGS_ALLOCATION_DUPLICATED",
          `Duplicated account in savings plan: ${allocation.accountId}`,
        ),
      );
    }
    seen.add(allocation.accountId);
    if (
      !Number.isInteger(allocation.percentUnits) ||
      allocation.percentUnits < 0 ||
      allocation.percentUnits > PERCENT_UNITS_TOTAL
    ) {
      return err(
        new DomainError(
          "SAVINGS_PERCENT_INVALID",
          `Allocation percent units must be an integer 0..${PERCENT_UNITS_TOTAL}, got: ${allocation.percentUnits}`,
        ),
      );
    }
    sum += allocation.percentUnits;
  }
  if (sum !== PERCENT_UNITS_TOTAL) {
    return err(
      new DomainError(
        "SAVINGS_PERCENTS_SUM_INVALID",
        `Active savings percents must sum exactly 100.00% (${PERCENT_UNITS_TOTAL} units), got ${sum} units`,
      ),
    );
  }
  return ok(
    allocations.map((a, position) => ({ ...a, position })),
  );
}

function validateTargetPercentUnits(
  units: number,
): Result<number, DomainError> {
  if (!Number.isInteger(units) || units < 0 || units > PERCENT_UNITS_TOTAL) {
    return err(
      new DomainError(
        "SAVINGS_PERCENT_INVALID",
        `Target percent units must be an integer 0..${PERCENT_UNITS_TOTAL}, got: ${units}`,
      ),
    );
  }
  return ok(units);
}

export interface CreateSavingsPlanInput {
  readonly id: string;
  readonly workspaceId: WorkspaceId;
  readonly targetPercentUnits?: number;
  readonly allocations: readonly SavingsAllocationInput[];
}

export interface ReviseSavingsPlanInput {
  readonly targetPercentUnits?: number;
  readonly allocations?: readonly SavingsAllocationInput[];
}

/**
 * The per-workspace savings plan (S1–S4): a target percent of confirmed
 * income plus the allocation percents of the six real `savings`
 * accounts. The plan is the single source of truth for both the
 * summary view and the mass-distribution split.
 */
export class SavingsPlan {
  private constructor(
    readonly id: string,
    readonly workspaceId: WorkspaceId,
    private _targetPercentUnits: number,
    private _allocations: readonly SavingsAllocation[],
    readonly createdAt: Date,
    private _updatedAt: Date,
  ) {}

  static create(
    input: CreateSavingsPlanInput,
  ): Result<SavingsPlan, DomainError> {
    const target =
      input.targetPercentUnits ?? DEFAULT_TARGET_PERCENT_UNITS;
    const validTarget = validateTargetPercentUnits(target);
    if (!validTarget.ok) {
      return validTarget;
    }
    const allocations = validateAllocations(input.allocations);
    if (!allocations.ok) {
      return allocations;
    }
    const now = new Date();
    return ok(
      new SavingsPlan(
        input.id,
        input.workspaceId,
        validTarget.value,
        allocations.value,
        now,
        now,
      ),
    );
  }

  static reconstitute(state: SavingsPlanState): SavingsPlan {
    const workspaceId = WorkspaceId.create(state.workspaceId);
    if (!workspaceId.ok) {
      throw workspaceId.error;
    }
    return new SavingsPlan(
      state.id,
      workspaceId.value,
      state.targetPercentUnits,
      state.allocations,
      state.createdAt,
      state.updatedAt,
    );
  }

  get targetPercentUnits(): number {
    return this._targetPercentUnits;
  }
  get allocations(): readonly SavingsAllocation[] {
    return this._allocations;
  }
  get updatedAt(): Date {
    return this._updatedAt;
  }

  percentUnitsOf(accountId: string): number {
    return (
      this._allocations.find((a) => a.accountId === accountId)
        ?.percentUnits ?? 0
    );
  }

  revise(input: ReviseSavingsPlanInput): Result<void, DomainError> {
    let target = this._targetPercentUnits;
    if (input.targetPercentUnits !== undefined) {
      const valid = validateTargetPercentUnits(input.targetPercentUnits);
      if (!valid.ok) {
        return valid;
      }
      target = valid.value;
    }
    let allocations = this._allocations;
    if (input.allocations !== undefined) {
      const valid = validateAllocations(input.allocations);
      if (!valid.ok) {
        return valid;
      }
      allocations = valid.value;
    }
    this._targetPercentUnits = target;
    this._allocations = allocations;
    this._updatedAt = new Date();
    return ok(undefined);
  }
}
