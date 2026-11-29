// Public API of the budgets module (annual planning budget — docs/04
// "Presupuestos"): typed projected entries, CRUD use cases and the
// per-currency monthly/annual summary. Other modules consume only what
// is exported here.
export {
  BudgetEntry,
  BUDGET_ENTRY_TYPES,
  BUDGET_FREQUENCIES,
  type BudgetEntryType,
  type BudgetFrequency,
  type BudgetEntryState,
  type CreateBudgetEntryInput,
  type ReviseBudgetEntryInput,
} from "./domain/budget-entry.js";
export {
  monthlyEquivalentMinor,
  annualEquivalentMinor,
  summarizeBudget,
  type BudgetCurrencySummary,
  type BudgetSummaryTotals,
  type BudgetTypeTotals,
} from "./domain/budget-summary.js";
export {
  BUDGET_ENTRY_REPOSITORY,
  type BudgetEntryRepositoryPort,
} from "./application/ports/budget-entry-repository.port.js";
export {
  CreateBudgetEntryUseCase,
  type CreateBudgetEntryCommand,
} from "./application/create-entry.use-case.js";
export {
  ListBudgetEntriesUseCase,
  type ListBudgetEntriesCommand,
} from "./application/list-entries.use-case.js";
export {
  UpdateBudgetEntryUseCase,
  type UpdateBudgetEntryCommand,
} from "./application/update-entry.use-case.js";
export {
  DeleteBudgetEntryUseCase,
  type DeleteBudgetEntryCommand,
} from "./application/delete-entry.use-case.js";
export {
  GetBudgetSummaryUseCase,
  type GetBudgetSummaryCommand,
} from "./application/get-summary.use-case.js";
export {
  toBudgetEntryView,
  type BudgetEntryView,
} from "./application/budget-entry.view.js";
export {
  toBudgetSummaryView,
  type BudgetSummaryView,
  type BudgetCurrencySummaryView,
  type BudgetTypeTotalsView,
} from "./application/budget-summary.view.js";
export {
  composeBudgetProjection,
  PROJECTION_UNCATEGORIZED_WARNING_PERCENT,
  type BudgetProjection,
  type BudgetProjectionEntry,
  type BudgetProjectionConfidence,
  type BudgetProjectionSource,
  type ComposeBudgetProjectionInput,
  type ProjectionCategoryMonth,
  type ProjectionFixedFlow,
} from "./domain/budget-projection.js";
export {
  GetBudgetProjectionUseCase,
  DEFAULT_PROJECTION_MONTHS,
  MIN_PROJECTION_MONTHS,
  MAX_PROJECTION_MONTHS,
  type GetBudgetProjectionCommand,
} from "./application/get-projection.use-case.js";
export {
  toBudgetProjectionView,
  type BudgetProjectionView,
  type BudgetProjectionEntryView,
} from "./application/budget-projection.view.js";
export {
  PROJECTION_FLOW_LINES,
  type ProjectionFlowLinesPort,
} from "./application/ports/projection-flow-lines.port.js";
export {
  PROJECTION_CATEGORY_TOTALS,
  type ProjectionCategoryTotalsPort,
} from "./application/ports/projection-category-totals.port.js";
