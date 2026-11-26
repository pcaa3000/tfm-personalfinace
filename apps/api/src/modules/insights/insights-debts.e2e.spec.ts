import { randomUUID } from "node:crypto";

import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";

import {
  api,
  bootApp,
  cleanE2eData,
  closeTestDb,
  type AccountView,
  type ApiError,
  type E2eApp,
} from "../../../test/e2e-helpers.js";

const MARKER = "|e2e-debt-";
const ALICE = { "x-dev-user": "e2e-debt-alice" };
const BOB = { "x-dev-user": "e2e-debt-bob" };

let app: E2eApp;

interface DebtBody {
  id: string;
  kind: string;
  name: string;
  currency: string;
  balance: string;
  annualRatePercent: string;
  minInstallment: string;
  linkedAccountId: string | null;
  linkedAccountName: string | null;
}

interface OptimizationBody {
  currency: string;
  state: string;
  inputs: {
    recoverableAmount: string;
    emergencyFloor: { target: string; savingsBalance: string; need: string };
    debts: Array<{ id: string }>;
    goals: Array<{ id: string }>;
  };
  reserve: { amount: string };
  debtAllocations: Array<{ debtId: string; amount: string }>;
  goalAllocations: Array<{ goalId: string; amount: string }>;
  unallocated: string;
}

beforeAll(async () => {
  app = await bootApp();
  await cleanE2eData(MARKER);
}, 30_000);

beforeEach(async () => {
  await cleanE2eData(MARKER);
});

afterAll(async () => {
  await cleanE2eData(MARKER);
  await app.close();
  await closeTestDb();
});

async function createAccount(input: {
  name: string;
  kind: string;
  currency?: string;
  headers?: Record<string, string>;
}): Promise<AccountView> {
  const res = await api<AccountView>("/api/v1/accounts", {
    method: "POST",
    headers: input.headers ?? ALICE,
    body: {
      name: input.name,
      currency: input.currency ?? "PEN",
      kind: input.kind,
      initialBalance: "0.00",
    },
  });
  expect(res.status).toBe(201);
  return res.body;
}

async function createDebt(
  body: Record<string, unknown>,
  headers: Record<string, string> = ALICE,
): Promise<{ status: number; body: DebtBody | ApiError }> {
  return api<DebtBody | ApiError>("/api/v1/insights/debts", {
    method: "POST",
    headers,
    body,
  });
}

describe("insights debts CRUD (analytics-insights T6, S6)", () => {
  it("creates, lists, revises and deletes a debt linked to a loan account", async () => {
    const loan = await createAccount({
      name: `loan-${randomUUID()}`,
      kind: "loan",
    });
    const created = await createDebt({
      kind: "auto",
      name: "Crédito auto",
      balance: "12000.00",
      annualRatePercent: 14.5,
      minInstallment: "350.00",
      currency: "PEN",
      linkedAccountId: loan.id,
    });
    expect(created.status).toBe(201);
    const debt = created.body as DebtBody;
    expect(debt.kind).toBe("auto");
    expect(debt.balance).toBe("12000.00");
    expect(debt.annualRatePercent).toBe("14.50");
    expect(debt.linkedAccountId).toBe(loan.id);
    expect(debt.linkedAccountName).toBe(loan.name);

    const list = await api<DebtBody[]>("/api/v1/insights/debts", {
      headers: ALICE,
    });
    expect(list.body.map((d) => d.id)).toEqual([debt.id]);

    const revised = await api<DebtBody | ApiError>(
      `/api/v1/insights/debts/${debt.id}`,
      {
        method: "PATCH",
        headers: ALICE,
        body: { name: "Auto nuevo", annualRatePercent: 10 },
      },
    );
    expect(revised.status).toBe(200);
    expect((revised.body as DebtBody).name).toBe("Auto nuevo");
    expect((revised.body as DebtBody).annualRatePercent).toBe("10.00");

    const removed = await api(`/api/v1/insights/debts/${debt.id}`, {
      method: "DELETE",
      headers: ALICE,
    });
    expect(removed.status).toBe(204);
    const after = await api<DebtBody[]>("/api/v1/insights/debts", {
      headers: ALICE,
    });
    expect(after.body).toEqual([]);
  });

  it("rejects linking a non-debt account and keeps stored data untouched (400)", async () => {
    const bank = await createAccount({
      name: `bank-${randomUUID()}`,
      kind: "bank",
    });
    const res = await createDebt({
      kind: "personal",
      name: "Préstamo",
      balance: "100.00",
      annualRatePercent: 5,
      minInstallment: "10.00",
      currency: "PEN",
      linkedAccountId: bank.id,
    });
    expect(res.status).toBe(400);
    expect((res.body as ApiError).code).toBe("DEBT_ACCOUNT_NOT_DEBT_KIND");
    const list = await api<DebtBody[]>("/api/v1/insights/debts", {
      headers: ALICE,
    });
    expect(list.body).toEqual([]);
  });

  it("scopes debts to the workspace — Bob never sees Alice's registry", async () => {
    await createDebt({
      kind: "other",
      name: "Alice debt",
      balance: "100.00",
      annualRatePercent: 5,
      minInstallment: "0.00",
      currency: "PEN",
    });
    const bobList = await api<DebtBody[]>("/api/v1/insights/debts", {
      headers: BOB,
    });
    expect(bobList.body).toEqual([]);
  });
});

describe("GET /api/v1/insights/optimize (analytics-insights T6, S6)", () => {
  it("answers the explicit nothing_to_optimize state with no debts and no goals", async () => {
    const res = await api<OptimizationBody>(
      "/api/v1/insights/optimize?currency=PEN",
      { headers: ALICE },
    );
    expect(res.status).toBe(200);
    expect(res.body.currency).toBe("PEN");
    expect(res.body.state).toBe("nothing_to_optimize");
    expect(res.body.debtAllocations).toEqual([]);
    expect(res.body.goalAllocations).toEqual([]);
    expect(res.body.unallocated).toBe(res.body.inputs.recoverableAmount);
  });

  it("returns a plan fed by the declared debts of the workspace", async () => {
    await createDebt({
      kind: "credit_card",
      name: "Visa",
      balance: "5000.00",
      annualRatePercent: 60,
      minInstallment: "100.00",
      currency: "PEN",
    });
    const res = await api<OptimizationBody>(
      "/api/v1/insights/optimize?currency=PEN",
      { headers: ALICE },
    );
    expect(res.status).toBe(200);
    expect(res.body.state).toBe("optimized");
    expect(res.body.inputs.debts).toHaveLength(1);
  });
});
