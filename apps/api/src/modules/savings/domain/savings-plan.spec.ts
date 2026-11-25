import { describe, expect, it } from "vitest";

import { DomainError, WorkspaceId, type Result } from "../../shared-kernel/index.js";
import {
  DEFAULT_TARGET_PERCENT_UNITS,
  PERCENT_UNITS_TOTAL,
  SAVINGS_TEMPLATE,
  SavingsPlan,
  percentToUnits,
} from "./savings-plan.js";

function unwrap<T>(result: Result<T, DomainError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}

const WS = unwrap(WorkspaceId.create("ws-plan-spec"));

const TEMPLATE_ALLOCATIONS = [
  { accountId: "a1", percentUnits: 4000 },
  { accountId: "a2", percentUnits: 3000 },
  { accountId: "a3", percentUnits: 1000 },
  { accountId: "a4", percentUnits: 1000 },
  { accountId: "a5", percentUnits: 500 },
  { accountId: "a6", percentUnits: 500 },
];

describe("SAVINGS_TEMPLATE (docs/04 plantilla base)", () => {
  it("has the six accounts with the documented names and percents", () => {
    expect(SAVINGS_TEMPLATE.map((s) => s.name)).toEqual([
      "Cuenta Independencia Financiera",
      "Cuenta Millonaria",
      "Cuenta Año Sabático",
      "Cuenta de las Compras Grandes",
      "Cuenta de Generosidad",
      "Cuenta Impuestos",
    ]);
    expect(SAVINGS_TEMPLATE.map((s) => s.percentUnits)).toEqual([
      4000, 3000, 1000, 1000, 500, 500,
    ]);
    expect(
      SAVINGS_TEMPLATE.reduce((sum, s) => sum + s.percentUnits, 0),
    ).toBe(PERCENT_UNITS_TOTAL);
  });
});

describe("percentToUnits", () => {
  it("converts whole and 2-decimal percents to integer units", () => {
    expect(unwrap(percentToUnits(40))).toBe(4000);
    expect(unwrap(percentToUnits(33.33))).toBe(3333);
    expect(unwrap(percentToUnits(0))).toBe(0);
    expect(unwrap(percentToUnits(100))).toBe(10_000);
    expect(unwrap(percentToUnits(10))).toBe(1000);
  });

  it("rejects percents with more than 2 decimals, negatives and >100", () => {
    for (const raw of [33.333, -0.01, 100.01, Number.NaN, Infinity]) {
      const result = percentToUnits(raw);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe("SAVINGS_PERCENT_INVALID");
    }
  });
});

describe("SavingsPlan.create", () => {
  it("creates a plan with default 10% target when omitted", () => {
    const plan = unwrap(
      SavingsPlan.create({
        id: "plan-1",
        workspaceId: WS,
        allocations: TEMPLATE_ALLOCATIONS,
      }),
    );
    expect(plan.targetPercentUnits).toBe(DEFAULT_TARGET_PERCENT_UNITS);
    expect(plan.allocations.map((a) => a.accountId)).toEqual([
      "a1", "a2", "a3", "a4", "a5", "a6",
    ]);
    expect(plan.allocations.map((a) => a.position)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it("rejects allocations that do not sum 100.00% (S4)", () => {
    const result = SavingsPlan.create({
      id: "plan-bad",
      workspaceId: WS,
      allocations: TEMPLATE_ALLOCATIONS.map((a, i) =>
        i === 5 ? { ...a, percentUnits: 400 } : a,
      ),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("SAVINGS_PERCENTS_SUM_INVALID");
    }
  });

  it("rejects duplicated account ids and out-of-range percents", () => {
    const dup = SavingsPlan.create({
      id: "plan-dup",
      workspaceId: WS,
      allocations: TEMPLATE_ALLOCATIONS.map((a) => ({ ...a, accountId: "a1" })),
    });
    expect(dup.ok).toBe(false);

    const range = SavingsPlan.create({
      id: "plan-range",
      workspaceId: WS,
      allocations: [
        { accountId: "a1", percentUnits: 11_000 },
        { accountId: "a2", percentUnits: -1000 },
      ],
    });
    expect(range.ok).toBe(false);
  });
});

describe("SavingsPlan.revise", () => {
  it("updates target and percentages with the same invariants", () => {
    const plan = unwrap(
      SavingsPlan.create({
        id: "plan-2",
        workspaceId: WS,
        allocations: TEMPLATE_ALLOCATIONS,
      }),
    );
    unwrap(
      plan.revise({
        targetPercentUnits: 1500,
        allocations: TEMPLATE_ALLOCATIONS.map((a, i) =>
          i === 0 ? { ...a, percentUnits: 5000 } :
          i === 1 ? { ...a, percentUnits: 2000 } : a,
        ),
      }),
    );
    expect(plan.targetPercentUnits).toBe(1500);
    expect(plan.allocations[0]?.percentUnits).toBe(5000);
  });

  it("rejects a revision whose percents break the 100.00% sum", () => {
    const plan = unwrap(
      SavingsPlan.create({
        id: "plan-3",
        workspaceId: WS,
        allocations: TEMPLATE_ALLOCATIONS,
      }),
    );
    const result = plan.revise({
      allocations: TEMPLATE_ALLOCATIONS.map((a) => ({
        ...a,
        percentUnits: 2000,
      })),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("SAVINGS_PERCENTS_SUM_INVALID");
    }
  });
});
