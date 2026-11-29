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

const MARKER = "|e2e-goal-";
const ALICE = { "x-dev-user": "e2e-goal-alice" };

let app: E2eApp;

interface GoalBody {
  id: string;
  name: string;
  accountId: string;
  accountName: string;
  currency: string;
  target: string;
  deadline: string | null;
  progress: string;
  remaining: string;
  progressPercent: number;
  reached: boolean;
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
  initialBalance?: string;
}): Promise<AccountView> {
  const res = await api<AccountView>("/api/v1/accounts", {
    method: "POST",
    headers: ALICE,
    body: {
      name: input.name,
      currency: input.currency ?? "PEN",
      kind: input.kind,
      initialBalance: input.initialBalance ?? "0.00",
    },
  });
  expect(res.status).toBe(201);
  return res.body;
}

async function createGoal(body: {
  name: string;
  accountId: string;
  target: string;
  deadline?: string;
}): Promise<{ status: number; body: GoalBody | ApiError }> {
  return api<GoalBody | ApiError>("/api/v1/savings/goals", {
    method: "POST",
    headers: ALICE,
    body,
  });
}

describe("POST /api/v1/savings/goals (analytics-insights T9, S6)", () => {
  it("creates a goal anchored to a kind=\"savings\" account (201)", async () => {
    const account = await createAccount({
      name: `sav-${randomUUID()}`,
      kind: "savings",
      initialBalance: "1000.00",
    });
    const res = await createGoal({
      name: "Viaje",
      accountId: account.id,
      target: "2000.00",
      deadline: "2027-12-31",
    });
    expect(res.status).toBe(201);
    const goal = res.body as GoalBody;
    expect(goal.name).toBe("Viaje");
    expect(goal.accountId).toBe(account.id);
    expect(goal.accountName).toBe(account.name);
    expect(goal.currency).toBe("PEN");
    expect(goal.target).toBe("2000.00");
    expect(goal.deadline).toBe("2027-12-31");
    // Progress = anchored account balance vs target.
    expect(goal.progress).toBe("1000.00");
    expect(goal.remaining).toBe("1000.00");
    expect(goal.progressPercent).toBe(50);
    expect(goal.reached).toBe(false);
  });

  it("rejects anchoring to a non-savings account (400 GOAL_ACCOUNT_NOT_SAVINGS)", async () => {
    const bank = await createAccount({
      name: `bank-${randomUUID()}`,
      kind: "bank",
    });
    const res = await createGoal({
      name: "Viaje",
      accountId: bank.id,
      target: "2000.00",
    });
    expect(res.status).toBe(400);
    expect((res.body as ApiError).code).toBe("GOAL_ACCOUNT_NOT_SAVINGS");
    // Nothing was persisted.
    const list = await api<GoalBody[]>("/api/v1/savings/goals", {
      headers: ALICE,
    });
    expect(list.body).toEqual([]);
  });

  it("rejects an unknown or cross-workspace account (404 GOAL_ACCOUNT_NOT_FOUND)", async () => {
    const res = await createGoal({
      name: "Viaje",
      accountId: "acc-ghost",
      target: "2000.00",
    });
    expect(res.status).toBe(404);
    expect((res.body as ApiError).code).toBe("GOAL_ACCOUNT_NOT_FOUND");
  });

  it("rejects a malformed body and an unreal deadline (400)", async () => {
    const account = await createAccount({
      name: `sav-${randomUUID()}`,
      kind: "savings",
    });
    const empty = await api<ApiError>("/api/v1/savings/goals", {
      method: "POST",
      headers: ALICE,
      body: {},
    });
    expect(empty.status).toBe(400);
    expect(empty.body.code).toBe("INVALID_BODY");

    const badDay = await createGoal({
      name: "Viaje",
      accountId: account.id,
      target: "2000.00",
      deadline: "2027-02-30",
    });
    expect(badDay.status).toBe(400);
    expect((badDay.body as ApiError).code).toBe("BUSINESS_DATE_INVALID");
  });
});

describe("PATCH/DELETE /api/v1/savings/goals/:id (T9, S6)", () => {
  it("edits name/target/deadline and re-anchors to another savings account", async () => {
    const first = await createAccount({
      name: `sav-a-${randomUUID()}`,
      kind: "savings",
    });
    const second = await createAccount({
      name: `sav-b-${randomUUID()}`,
      kind: "savings",
    });
    const created = await createGoal({
      name: "Viaje",
      accountId: first.id,
      target: "2000.00",
    });
    const id = (created.body as GoalBody).id;

    const res = await api<GoalBody>(`/api/v1/savings/goals/${id}`, {
      method: "PATCH",
      headers: ALICE,
      body: {
        name: "Independizarme",
        target: "5000.00",
        deadline: "2028-05-01",
        accountId: second.id,
      },
    });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe("Independizarme");
    expect(res.body.target).toBe("5000.00");
    expect(res.body.deadline).toBe("2028-05-01");
    expect(res.body.accountId).toBe(second.id);
  });

  it("rejects re-anchoring to a non-savings account on the edit path too", async () => {
    const savings = await createAccount({
      name: `sav-${randomUUID()}`,
      kind: "savings",
    });
    const bank = await createAccount({
      name: `bank-${randomUUID()}`,
      kind: "bank",
    });
    const created = await createGoal({
      name: "Viaje",
      accountId: savings.id,
      target: "2000.00",
    });
    const id = (created.body as GoalBody).id;

    const res = await api<ApiError>(`/api/v1/savings/goals/${id}`, {
      method: "PATCH",
      headers: ALICE,
      body: { accountId: bank.id },
    });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("GOAL_ACCOUNT_NOT_SAVINGS");
    // The stored goal still points at the savings account.
    const list = await api<GoalBody[]>("/api/v1/savings/goals", {
      headers: ALICE,
    });
    expect(list.body[0]?.accountId).toBe(savings.id);
  });

  it("deletes a goal (204) and answers 404 on repeats or missing ids", async () => {
    const savings = await createAccount({
      name: `sav-${randomUUID()}`,
      kind: "savings",
    });
    const created = await createGoal({
      name: "Viaje",
      accountId: savings.id,
      target: "2000.00",
    });
    const id = (created.body as GoalBody).id;

    const del = await api(`/api/v1/savings/goals/${id}`, {
      method: "DELETE",
      headers: ALICE,
    });
    expect(del.status).toBe(204);
    const list = await api<GoalBody[]>("/api/v1/savings/goals", {
      headers: ALICE,
    });
    expect(list.body).toEqual([]);

    const again = await api<ApiError>(`/api/v1/savings/goals/${id}`, {
      method: "DELETE",
      headers: ALICE,
    });
    expect(again.status).toBe(404);
    expect(again.body.code).toBe("GOAL_NOT_FOUND");

    const patchMissing = await api<ApiError>(
      `/api/v1/savings/goals/${id}`,
      {
        method: "PATCH",
        headers: ALICE,
        body: { name: "X" },
      },
    );
    expect(patchMissing.status).toBe(404);
    expect(patchMissing.body.code).toBe("GOAL_NOT_FOUND");
  });
});
