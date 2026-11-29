import { request } from "../ledger/api";

/**
 * Client for the `/api/v1/budgets/*` surface (annual-budget T6, S1/S3 —
 * docs/04 "Presupuestos"). The view types mirror the API shapes
 * one-to-one: money arrives as decimal strings (INV-DIN-03), never
 * floats — display formats them through `formatReportAmount`. Each
 * entry also carries its own monthly/annual normalizations
 * (`monthlyAmount`/`annualAmount`, INV-PRB-02) so the page can subtotal
 * without re-implementing the rounding policy.
 */

export type BudgetEntryType = "income" | "expense" | "saving" | "debt";
export type BudgetFrequency = "monthly" | "annual";

export interface BudgetEntryView {
  readonly id: string;
  readonly type: BudgetEntryType;
  readonly categoryId: string | null;
  readonly concept: string;
  readonly frequency: BudgetFrequency;
  readonly currency: string;
  /** Declared amount as a decimal string (e.g. "1200.00"). */
  readonly amount: string;
  /** Monthly-equivalent decimal string (annual/12 half-up server-side). */
  readonly monthlyAmount: string;
  /** Annual-equivalent decimal string (monthly×12). */
  readonly annualAmount: string;
  readonly notes: string | null;
}

export interface BudgetTypeTotalsView {
  readonly monthly: string;
  readonly annual: string;
}

export interface BudgetCurrencySummaryView {
  readonly currency: string;
  readonly totals: {
    readonly income: BudgetTypeTotalsView;
    readonly expense: BudgetTypeTotalsView;
    readonly saving: BudgetTypeTotalsView;
    readonly debt: BudgetTypeTotalsView;
  };
}

/**
 * `GET /summary` — one group per currency, totals per type with both
 * normalizations; currencies never mix by construction (INV-PRB-02).
 */
export interface BudgetSummaryView {
  readonly currencies: readonly BudgetCurrencySummaryView[];
}

/** `GET /api/v1/budgets/entries` — workspace entries in creation order. */
export function fetchBudgetEntries(): Promise<BudgetEntryView[]> {
  return request<BudgetEntryView[]>("/budgets/entries");
}

/** `GET /api/v1/budgets/summary` — normalized per-currency totals. */
export function fetchBudgetSummary(): Promise<BudgetSummaryView> {
  return request<BudgetSummaryView>("/budgets/summary");
}

export interface CreateBudgetEntryInput {
  readonly type: BudgetEntryType;
  readonly categoryId: string | null;
  readonly concept: string;
  readonly frequency: BudgetFrequency;
  readonly currency: string;
  /** Decimal string in the entry currency. */
  readonly amount: string;
  readonly notes: string | null;
}

/** `POST /api/v1/budgets/entries` — 201 with the created entry view. */
export function createBudgetEntry(
  input: CreateBudgetEntryInput,
): Promise<BudgetEntryView> {
  return request<BudgetEntryView>("/budgets/entries", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export interface UpdateBudgetEntryInput {
  readonly type?: BudgetEntryType;
  readonly categoryId?: string | null;
  readonly concept?: string;
  readonly frequency?: BudgetFrequency;
  readonly currency?: string;
  readonly amount?: string;
  readonly notes?: string | null;
}

/** `PATCH /api/v1/budgets/entries/:id` — partial revision; null clears. */
export function updateBudgetEntry(
  id: string,
  input: UpdateBudgetEntryInput,
): Promise<BudgetEntryView> {
  return request<BudgetEntryView>(`/budgets/entries/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

/** `DELETE /api/v1/budgets/entries/:id` — hard delete, 204. */
export function deleteBudgetEntry(id: string): Promise<void> {
  return request<void>(`/budgets/entries/${id}`, { method: "DELETE" });
}

// --- Statistical projection (projected-budget T4, S8) ----------------

/**
 * Wire shape of one proposed entry in the statistical projection
 * (mirrors `budget-projection.view.ts` in the API): source, confidence
 * and sample size travel with every proposal — statistical
 * transparency is part of the contract (S6).
 */
export interface BudgetProjectionEntryView {
  readonly type: "income" | "expense";
  readonly categoryId: string | null;
  readonly concept: string;
  readonly frequency: BudgetFrequency;
  readonly currency: string;
  /** Proposed amount as a decimal string in the projection currency. */
  readonly amount: string;
  readonly source: "recurring" | "category_average";
  readonly confidence: "low" | "medium" | "high";
  readonly sampleSize: number;
}

/**
 * `GET /api/v1/budgets/projection` — a reviewable proposal, never
 * persisted server-side (INV-PRB-10). `insufficientData` means zero
 * observed months; `warnings` carries `savings_debt_not_projected`
 * (INV-PRB-09) plus optional `high_uncategorized_ratio` /
 * `short_history` / `insufficient_data`.
 */
export interface BudgetProjectionView {
  readonly currency: string;
  readonly windowMonths: number;
  readonly window: { readonly from: string; readonly to: string };
  readonly insufficientData: boolean;
  readonly uncategorizedRatioPercent: number;
  readonly warnings: readonly string[];
  readonly entries: readonly BudgetProjectionEntryView[];
}

/**
 * Fetches the statistical projection proposal for one currency. The
 * `months` window is optional — the server applies its 6-month default
 * and owns the 3–12 clamp.
 */
export function fetchBudgetProjection(input: {
  readonly currency: string;
  readonly months?: number;
}): Promise<BudgetProjectionView> {
  const params = new URLSearchParams({ currency: input.currency });
  if (input.months !== undefined) {
    params.set("months", String(input.months));
  }
  return request<BudgetProjectionView>(`/budgets/projection?${params}`);
}
