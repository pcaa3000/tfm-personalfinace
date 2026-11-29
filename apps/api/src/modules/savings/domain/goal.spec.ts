import { describe, expect, it } from "vitest";

import {
  Money,
  WorkspaceId,
  type Result,
  type DomainError,
} from "../../shared-kernel/index.js";
import { Goal } from "./goal.js";

const WS = unwrap(WorkspaceId.create("ws-goal-spec"));

function unwrap<T>(result: Result<T, DomainError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}

function pen(raw: string): Money {
  return unwrap(Money.create(raw, "PEN"));
}

function baseInput() {
  return {
    id: "goal-1",
    workspaceId: WS,
    name: "Independizarme",
    accountId: "acc-savings-1",
    targetAmount: pen("2000.00"),
    timezone: "UTC",
  };
}

describe("Goal.create (analytics-insights T9, S6)", () => {
  it("creates a goal with name, target and optional deadline", () => {
    const goal = unwrap(
      Goal.create({
        ...baseInput(),
        name: "  Viaje al año sabático  ",
        deadline: "2027-12-31",
      }),
    );
    expect(goal.name).toBe("Viaje al año sabático");
    expect(goal.accountId).toBe("acc-savings-1");
    expect(goal.targetAmount.minorUnits).toBe(200_000n);
    expect(goal.targetAmount.currency.code).toBe("PEN");
    expect(goal.deadline).toBe("2027-12-31");
    expect(goal.createdAt).toBeInstanceOf(Date);
    expect(goal.updatedAt).toBeInstanceOf(Date);
  });

  it("stores a null deadline when none is given", () => {
    const goal = unwrap(Goal.create(baseInput()));
    expect(goal.deadline).toBeNull();
  });

  it("rejects an empty or overlong name", () => {
    const empty = Goal.create({ ...baseInput(), name: "   " });
    expect(empty.ok).toBe(false);
    if (!empty.ok) {
      expect(empty.error.code).toBe("GOAL_NAME_INVALID");
    }
    const long = Goal.create({ ...baseInput(), name: "x".repeat(65) });
    expect(long.ok).toBe(false);
    if (!long.ok) {
      expect(long.error.code).toBe("GOAL_NAME_INVALID");
    }
  });

  it("rejects a zero or negative target (INV-DIN-02/03 — Money never floats)", () => {
    const zero = Goal.create({
      ...baseInput(),
      targetAmount: pen("0.00"),
    });
    expect(zero.ok).toBe(false);
    if (!zero.ok) {
      expect(zero.error.code).toBe("GOAL_TARGET_NOT_POSITIVE");
    }
    const negative = Goal.create({
      ...baseInput(),
      targetAmount: pen("-10.00"),
    });
    expect(negative.ok).toBe(false);
    if (!negative.ok) {
      expect(negative.error.code).toBe("GOAL_TARGET_NOT_POSITIVE");
    }
  });

  it("rejects a deadline that is not a real calendar day", () => {
    const bad = Goal.create({ ...baseInput(), deadline: "2027-02-30" });
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.error.code).toBe("BUSINESS_DATE_INVALID");
    }
    const malformed = Goal.create({ ...baseInput(), deadline: "31-12-2027" });
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) {
      expect(malformed.error.code).toBe("BUSINESS_DATE_INVALID");
    }
  });
});

describe("Goal.revise (analytics-insights T9, S6)", () => {
  it("edits name, target, deadline and the anchored account", () => {
    const goal = unwrap(Goal.create(baseInput()));
    const revised = goal.revise({
      name: "Compra grande",
      targetAmount: pen("3500.00"),
      deadline: "2028-06-15",
      accountId: "acc-savings-2",
      timezone: "UTC",
    });
    expect(revised.ok).toBe(true);
    expect(goal.name).toBe("Compra grande");
    expect(goal.targetAmount.minorUnits).toBe(350_000n);
    expect(goal.deadline).toBe("2028-06-15");
    expect(goal.accountId).toBe("acc-savings-2");
    expect(goal.updatedAt.getTime()).toBeGreaterThanOrEqual(
      goal.createdAt.getTime(),
    );
  });

  it("clears the deadline with an explicit null", () => {
    const goal = unwrap(
      Goal.create({ ...baseInput(), deadline: "2027-12-31" }),
    );
    const revised = goal.revise({ deadline: null, timezone: "UTC" });
    expect(revised.ok).toBe(true);
    expect(goal.deadline).toBeNull();
  });

  it("rejects a revision that changes nothing", () => {
    const goal = unwrap(Goal.create(baseInput()));
    const revised = goal.revise({ timezone: "UTC" });
    expect(revised.ok).toBe(false);
    if (!revised.ok) {
      expect(revised.error.code).toBe("GOAL_NO_CHANGES");
    }
  });

  it("rejects invalid edited values before touching state", () => {
    const goal = unwrap(Goal.create(baseInput()));
    const badDeadline = goal.revise({
      deadline: "2027-13-40",
      timezone: "UTC",
    });
    expect(badDeadline.ok).toBe(false);
    if (!badDeadline.ok) {
      expect(badDeadline.error.code).toBe("BUSINESS_DATE_INVALID");
    }
    const badTarget = goal.revise({
      targetAmount: pen("0.00"),
      timezone: "UTC",
    });
    expect(badTarget.ok).toBe(false);
    if (!badTarget.ok) {
      expect(badTarget.error.code).toBe("GOAL_TARGET_NOT_POSITIVE");
    }
    // Rejected revisions leave every field untouched.
    expect(goal.name).toBe("Independizarme");
    expect(goal.targetAmount.minorUnits).toBe(200_000n);
    expect(goal.deadline).toBeNull();
  });
});
