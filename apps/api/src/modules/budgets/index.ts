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
