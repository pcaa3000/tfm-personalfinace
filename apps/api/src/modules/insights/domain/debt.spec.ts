import { describe, expect, it } from "vitest";

import {
  DomainError,
  Money,
  WorkspaceId,
  type Result,
} from "../../shared-kernel/index.js";
import { Debt, DEBT_KINDS } from "./debt.js";

function unwrap<T>(result: Result<T, DomainError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}

const ws = unwrap(WorkspaceId.create("ws-debt-1"));

function pen(raw: string): Money {
  return unwrap(Money.create(raw, "PEN"));
}

function createInput(overrides: Record<string, unknown> = {}) {
  return {
    id: "debt-1",
    workspaceId: ws,
    kind: "credit_card",
    name: "Visa BCP",
    balance: pen("5000.00"),
    annualRatePercentUnits: 2499,
    minInstallment: pen("200.00"),
    linkedAccountId: null,
    ...overrides,
  };
}

describe("Debt.create (analytics-insights T6, S6)", () => {
  it("creates a debt with every declared field", () => {
    const debt = unwrap(Debt.create(createInput()));
    expect(debt.id).toBe("debt-1");
    expect(debt.kind).toBe("credit_card");
    expect(debt.name).toBe("Visa BCP");
    expect(debt.balance.toDecimalString()).toBe("5000.00");
    expect(debt.balance.currency.code).toBe("PEN");
    expect(debt.annualRatePercentUnits).toBe(2499);
    expect(debt.minInstallment.toDecimalString()).toBe("200.00");
    expect(debt.linkedAccountId).toBeNull();
    expect(debt.createdAt).toBeInstanceOf(Date);
    expect(debt.updatedAt.getTime()).toBe(debt.createdAt.getTime());
  });

  it("accepts every kind of the L3 taxonomy", () => {
    for (const kind of DEBT_KINDS) {
      const debt = Debt.create(createInput({ kind }));
      expect(debt.ok).toBe(true);
    }
    expect(DEBT_KINDS).toEqual([
      "credit_card",
      "mortgage",
      "education",
      "auto",
      "business",
      "personal",
      "travel",
      "other",
    ]);
  });

  it("trims the name and accepts a zero rate / zero minimum installment", () => {
    const debt = unwrap(
      Debt.create(
        createInput({
          name: "  Hipoteca  ",
          annualRatePercentUnits: 0,
          minInstallment: pen("0.00"),
        }),
      ),
    );
    expect(debt.name).toBe("Hipoteca");
  });

  it("rejects an unknown kind (DEBT_KIND_INVALID)", () => {
    const result = Debt.create(createInput({ kind: "crypto" }));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("DEBT_KIND_INVALID");
    }
  });

  it("rejects a blank or overlong name (DEBT_NAME_INVALID)", () => {
    for (const name of ["", "   ", "x".repeat(65)]) {
      const result = Debt.create(createInput({ name }));
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("DEBT_NAME_INVALID");
      }
    }
  });

  it("rejects a non-positive balance (DEBT_BALANCE_NOT_POSITIVE)", () => {
    for (const raw of ["0.00", "-10.00"]) {
      const result = Debt.create(createInput({ balance: pen(raw) }));
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("DEBT_BALANCE_NOT_POSITIVE");
      }
    }
  });

  it("rejects rate units outside the 0..10_000 0.01-unit scale (DEBT_RATE_INVALID)", () => {
    for (const annualRatePercentUnits of [-1, 10_001, 24.5]) {
      const result = Debt.create(createInput({ annualRatePercentUnits }));
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("DEBT_RATE_INVALID");
      }
    }
  });

  it("rejects a negative minimum installment (DEBT_MIN_INSTALLMENT_INVALID)", () => {
    const result = Debt.create(
      createInput({ minInstallment: pen("-0.01") }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("DEBT_MIN_INSTALLMENT_INVALID");
    }
  });

  it("rejects a minimum installment in another currency (DEBT_CURRENCY_MISMATCH)", () => {
    const usd = unwrap(Money.create("10.00", "USD"));
    const result = Debt.create(createInput({ minInstallment: usd }));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("DEBT_CURRENCY_MISMATCH");
    }
  });
});

describe("Debt.revise (analytics-insights T6, S6)", () => {
  it("applies changed fields and bumps updatedAt", () => {
    const debt = unwrap(Debt.create(createInput()));
    const revised = debt.revise({
      name: "Visa Interbank",
      annualRatePercentUnits: 0,
    });
    expect(revised.ok).toBe(true);
    expect(debt.name).toBe("Visa Interbank");
    expect(debt.annualRatePercentUnits).toBe(0);
    expect(debt.updatedAt.getTime()).toBeGreaterThanOrEqual(
      debt.createdAt.getTime(),
    );
  });

  it("links and unlinks the account through the revision", () => {
    const debt = unwrap(Debt.create(createInput()));
    expect(
      debt.revise({ linkedAccountId: "acc-loan-1" }).ok,
    ).toBe(true);
    expect(debt.linkedAccountId).toBe("acc-loan-1");
    expect(debt.revise({ linkedAccountId: null }).ok).toBe(true);
    expect(debt.linkedAccountId).toBeNull();
  });

  it("rejects a no-op revision (DEBT_NO_CHANGES)", () => {
    const debt = unwrap(Debt.create(createInput()));
    const same = debt.revise({
      name: "Visa BCP",
      balance: pen("5000.00"),
      linkedAccountId: null,
    });
    expect(same.ok).toBe(false);
    if (!same.ok) {
      expect(same.error.code).toBe("DEBT_NO_CHANGES");
    }
    const empty = debt.revise({});
    expect(empty.ok).toBe(false);
    if (!empty.ok) {
      expect(empty.error.code).toBe("DEBT_NO_CHANGES");
    }
  });

  it("rejects invalid revised values", () => {
    const debt = unwrap(Debt.create(createInput()));
    const badKind = debt.revise({ kind: "crypto" });
    expect(badKind.ok).toBe(false);
    if (!badKind.ok) {
      expect(badKind.error.code).toBe("DEBT_KIND_INVALID");
    }
    const badBalance = debt.revise({ balance: pen("0.00") });
    expect(badBalance.ok).toBe(false);
    if (!badBalance.ok) {
      expect(badBalance.error.code).toBe("DEBT_BALANCE_NOT_POSITIVE");
    }
  });
});
