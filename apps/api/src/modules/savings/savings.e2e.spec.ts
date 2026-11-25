import { randomUUID } from "node:crypto";

import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import { inArray, like } from "drizzle-orm";

import {
  api,
  bootApp,
  cleanE2eData,
  closeTestDb,
  db,
  type AccountView,
  type ApiError,
  type E2eApp,
  type TxView,
} from "../../../test/e2e-helpers.js";
import { savingsPlans, workspaces } from "../../drizzle/schema.js";

const MARKER = "|e2e-sav-";
const ALICE = { "x-dev-user": "e2e-sav-alice" };

let app: E2eApp;

interface SavingsSummaryBody {
  currency: string;
  targetPercent: number;
  accounts: {
    accountId: string;
    name: string;
    percent: number;
    balanceMinor: string;
    suggestedThisMonthMinor: string;
    transferredThisMonthMinor: string;
  }[];
  excludedAccounts: { accountId: string; name: string; currency: string }[];
  recommendation: {
    recommendedPercent: number;
    recommendedMinor: string;
    basis: string;
    monthsWithData: number;
  };
}

interface DistributeBody {
  distributionId: string;
  transfers: {
    transactionId: string;
    destinationAccountId: string;
    amountMinor: string;
  }[];
}

/** savings_* rows are keyed by workspaceId with no cascade — remove them per marker. */
async function cleanSavingsRows(): Promise<void> {
  const owned = await db
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(like(workspaces.identityKey, `%${MARKER}%`));
  const ids = owned.map((w) => w.id);
  if (ids.length > 0) {
    // allocations cascade via the planId FK.
    await db
      .delete(savingsPlans)
      .where(inArray(savingsPlans.workspaceId, ids));
  }
}

async function getSummary(): Promise<SavingsSummaryBody> {
  const res = await api<SavingsSummaryBody>("/api/v1/savings/summary", {
    headers: ALICE,
  });
  expect(res.status).toBe(200);
  return res.body;
}

async function createSourceAccount(): Promise<AccountView> {
  const res = await api<AccountView>("/api/v1/accounts", {
    method: "POST",
    headers: ALICE,
    body: {
      name: `checking-${randomUUID()}`,
      currency: "PEN",
      kind: "bank",
      initialBalance: "0.00",
    },
  });
  expect(res.status).toBe(201);
  return res.body;
}

beforeAll(async () => {
  app = await bootApp();
  await cleanE2eData(MARKER);
  await cleanSavingsRows();
}, 30_000);

beforeEach(async () => {
  await cleanE2eData(MARKER);
  await cleanSavingsRows();
});

afterAll(async () => {
  await cleanE2eData(MARKER);
  await cleanSavingsRows();
  await app.close();
  await closeTestDb();
});

describe("GET /api/v1/savings/summary — bootstrap (S1+S2+S3+S5)", () => {
  it("creates the six template savings accounts and the plan, idempotently", async () => {
    const first = await getSummary();
    expect(first.currency).toBe("PEN");
    expect(first.targetPercent).toBe(10);
    expect(first.accounts.map((a) => a.name)).toEqual([
      "Cuenta Independencia Financiera",
      "Cuenta Millonaria",
      "Cuenta Año Sabático",
      "Cuenta de las Compras Grandes",
      "Cuenta de Generosidad",
      "Cuenta Impuestos",
    ]);
    expect(first.accounts.map((a) => a.percent)).toEqual([
      40, 30, 10, 10, 5, 5,
    ]);
    expect(
      first.accounts.every(
        (a) => a.balanceMinor === "0" && a.transferredThisMonthMinor === "0",
      ),
    ).toBe(true);
    expect(first.recommendation.basis).toBe("reference");
    expect(first.recommendation.recommendedPercent).toBe(10);

    const listed = await api<AccountView[]>("/api/v1/accounts", {
      headers: ALICE,
    });
    const savingsAccounts = listed.body.filter((a) => a.kind === "savings");
    expect(savingsAccounts).toHaveLength(6);
    expect(savingsAccounts.every((a) => a.currency === "PEN")).toBe(true);

    const second = await getSummary();
    expect(second.accounts.map((a) => a.accountId)).toEqual(
      first.accounts.map((a) => a.accountId),
    );
    const relisted = await api<AccountView[]>("/api/v1/accounts", {
      headers: ALICE,
    });
    expect(relisted.body.filter((a) => a.kind === "savings")).toHaveLength(6);
  });

  it("recommends 10% of the month's confirmed income (reference basis)", async () => {
    const source = await createSourceAccount();
    const today = new Date().toISOString().slice(0, 10);
    const thisMonth = today.slice(0, 7);

    // Income in a previous month must not feed this month's recommendation.
    const past = await api<TxView>("/api/v1/transactions", {
      method: "POST",
      headers: ALICE,
      body: {
        type: "income",
        amount: "3000.00",
        currency: "PEN",
        businessDate: "2026-01-10",
        timezone: "UTC",
        concept: "Old salary",
        accountId: source.id,
        idempotencyKey: `inc-${randomUUID()}`,
      },
    });
    expect(past.status).toBe(201);

    const current = await api<TxView>("/api/v1/transactions", {
      method: "POST",
      headers: ALICE,
      body: {
        type: "income",
        amount: "2000.00",
        currency: "PEN",
        businessDate: `${thisMonth}-15`,
        timezone: "UTC",
        concept: "Salary",
        accountId: source.id,
        idempotencyKey: `inc-${randomUUID()}`,
      },
    });
    expect(current.status).toBe(201);

    const summary = await getSummary();
    expect(summary.recommendation.basis).toBe("reference");
    expect(summary.recommendation.recommendedMinor).toBe("20000");
    expect(
      summary.accounts.map((a) => a.suggestedThisMonthMinor),
    ).toEqual(["8000", "6000", "2000", "2000", "1000", "1000"]);
  });
});

describe("PATCH /api/v1/savings/plan (S4)", () => {
  it("rejects percents that do not sum 100 and accepts a valid plan", async () => {
    const summary = await getSummary();
    const ids = summary.accounts.map((a) => a.accountId);

    const bad = await api<ApiError>("/api/v1/savings/plan", {
      method: "PATCH",
      headers: ALICE,
      body: {
        percentages: ids.map((accountId, i) => ({
          accountId,
          percent: [40, 30, 10, 10, 5, 4][i],
        })),
      },
    });
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe("SAVINGS_PERCENTS_SUM_INVALID");

    const good = await api<{ targetPercent: number }>(
      "/api/v1/savings/plan",
      {
        method: "PATCH",
        headers: ALICE,
        body: {
          targetPercent: 20,
          percentages: ids.map((accountId, i) => ({
            accountId,
            percent: [50, 20, 10, 10, 5, 5][i],
          })),
        },
      },
    );
    expect(good.status).toBe(200);
    expect(good.body.targetPercent).toBe(20);

    const after = await getSummary();
    expect(after.targetPercent).toBe(20);
    expect(after.accounts.map((a) => a.percent)).toEqual([
      50, 20, 10, 10, 5, 5,
    ]);
  });
});

describe("POST /api/v1/savings/distribute (S6)", () => {
  it("records one transfer per savings account, parts summing exactly", async () => {
    const summary = await getSummary();
    const source = await createSourceAccount();

    const res = await api<DistributeBody>("/api/v1/savings/distribute", {
      method: "POST",
      headers: ALICE,
      body: { sourceAccountId: source.id, amountMinor: 101 },
    });
    expect(res.status).toBe(201);
    expect(res.body.transfers).toHaveLength(6);
    expect(res.body.transfers.map((t) => t.amountMinor)).toEqual([
      "41", "30", "10", "10", "5", "5",
    ]);
    expect(res.body.transfers.map((t) => t.destinationAccountId)).toEqual(
      summary.accounts.map((a) => a.accountId),
    );

    const ledger = await api<TxView[]>(
      "/api/v1/transactions?type=transfer",
      { headers: ALICE },
    );
    expect(ledger.body).toHaveLength(6);
    expect(
      ledger.body.reduce((sum, t) => sum + Math.round(Number(t.amount) * 100), 0),
    ).toBe(101);

    const after = await getSummary();
    expect(
      after.accounts.map((a) => a.transferredThisMonthMinor),
    ).toEqual(["41", "30", "10", "10", "5", "5"]);
    expect(
      after.accounts.map((a) => a.balanceMinor),
    ).toEqual(["41", "30", "10", "10", "5", "5"]);
  });

  it("rejects a savings plan account as source and a non-positive amount", async () => {
    const summary = await getSummary();

    const fromSavings = await api<ApiError>("/api/v1/savings/distribute", {
      method: "POST",
      headers: ALICE,
      body: {
        sourceAccountId: summary.accounts[0]!.accountId,
        amountMinor: 100,
      },
    });
    expect(fromSavings.status).toBe(400);
    expect(fromSavings.body.code).toBe("SAVINGS_SOURCE_IS_PLAN_ACCOUNT");

    const source = await createSourceAccount();
    const zero = await api<ApiError>("/api/v1/savings/distribute", {
      method: "POST",
      headers: ALICE,
      body: { sourceAccountId: source.id, amountMinor: 0 },
    });
    expect(zero.status).toBe(400);
  });

  it("counts individual POST /transactions transfers in the monthly totals", async () => {
    const summary = await getSummary();
    const source = await createSourceAccount();
    const target = summary.accounts[1]!; // Cuenta Millonaria

    const transfer = await api<TxView>("/api/v1/transactions", {
      method: "POST",
      headers: ALICE,
      body: {
        type: "transfer",
        amount: "75.50",
        currency: "PEN",
        businessDate: new Date().toISOString().slice(0, 10),
        timezone: "UTC",
        concept: "Individual saving",
        accountId: source.id,
        destinationAccountId: target.accountId,
        idempotencyKey: `tr-${randomUUID()}`,
      },
    });
    expect(transfer.status).toBe(201);

    const after = await getSummary();
    expect(after.accounts[1]?.transferredThisMonthMinor).toBe("7550");
    expect(after.accounts[1]?.balanceMinor).toBe("7550");
  });
});

describe("expenses and investments from savings accounts (S7)", () => {
  it("records a purchase paid from a savings account and reduces its balance", async () => {
    const summary = await getSummary();
    const target = summary.accounts[0]!; // Cuenta Independencia Financiera
    const source = await createSourceAccount();

    const fund = await api<DistributeBody>("/api/v1/savings/distribute", {
      method: "POST",
      headers: ALICE,
      body: { sourceAccountId: source.id, amountMinor: 1000 },
    });
    expect(fund.status).toBe(201);

    const purchase = await api<TxView>("/api/v1/transactions", {
      method: "POST",
      headers: ALICE,
      body: {
        type: "expense",
        amount: "4.00",
        currency: "PEN",
        businessDate: new Date().toISOString().slice(0, 10),
        timezone: "UTC",
        concept: "Investment from savings",
        accountId: target.accountId,
        idempotencyKey: `exp-${randomUUID()}`,
      },
    });
    expect(purchase.status).toBe(201);
    expect(purchase.body.type).toBe("expense");

    const after = await getSummary();
    // 40% of 1000 = 400 funded; 400 - 400 = 0 remaining on account[0].
    expect(after.accounts[0]?.balanceMinor).toBe("0");
    // Transfers-in monthly total is unaffected by the expense.
    expect(after.accounts[0]?.transferredThisMonthMinor).toBe("400");
  });
});
