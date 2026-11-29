// Public API of the savings module (six real `kind="savings"` plan
// accounts, configurable percents, recommendation and mass/individual
// transfers). Other modules consume only what is exported here.
export {
  PERCENT_UNITS_TOTAL,
  DEFAULT_TARGET_PERCENT_UNITS,
  SAVINGS_TEMPLATE,
  SavingsPlan,
  percentToUnits,
  unitsToPercent,
  type SavingsAllocation,
  type SavingsAllocationInput,
  type SavingsPlanState,
  type SavingsTemplateSlot,
} from "./domain/savings-plan.js";
export { distributeMinorUnits } from "./domain/distribution.js";
export {
  Goal,
  type CreateGoalInput,
  type GoalState,
  type ReviseGoalInput,
} from "./domain/goal.js";
export {
  GOAL_REPOSITORY,
  type GoalRepositoryPort,
} from "./application/ports/goal-repository.port.js";
export {
  CreateGoalUseCase,
  type CreateGoalCommand,
} from "./application/create-goal.use-case.js";
export {
  ListGoalsUseCase,
  type ListGoalsCommand,
} from "./application/list-goals.use-case.js";
export {
  UpdateGoalUseCase,
  type UpdateGoalCommand,
} from "./application/update-goal.use-case.js";
export {
  DeleteGoalUseCase,
  type DeleteGoalCommand,
} from "./application/delete-goal.use-case.js";
export {
  toGoalView,
  type GoalView,
} from "./application/goal.view.js";
export {
  SAVINGS_PLAN_REPOSITORY,
  type SavingsPlanRepositoryPort,
} from "./application/ports/savings-plan-repository.port.js";
export {
  type SavingsAccountListerPort,
  type SavingsAccountCreatorPort,
  type SavingsAccountRef,
} from "./application/ports/savings-account-directory.port.js";
export {
  SAVINGS_ACTIVITY,
  type SavingsActivityPort,
  type MonthlySavedTotal,
} from "./application/ports/savings-activity.port.js";
export {
  SAVINGS_TRANSFER_RUNNER,
  type SavingsTransferRunnerPort,
} from "./application/ports/savings-transfer-runner.port.js";
export {
  EnsureSavingsPlanUseCase,
  type EnsureSavingsPlanCommand,
  type EnsuredSavingsPlan,
} from "./application/ensure-savings-plan.use-case.js";
export {
  UpdateSavingsPlanUseCase,
  type UpdateSavingsPlanCommand,
  type SavingsPercentUpdate,
} from "./application/update-savings-plan.use-case.js";
export {
  GetSavingsSummaryUseCase,
  AVERAGE_BASIS_MIN_MONTHS,
  type GetSavingsSummaryCommand,
  type SavingsSummaryView,
  type SavingsAccountSummaryItem,
  type SavingsRecommendationView,
} from "./application/get-savings-summary.use-case.js";
export {
  DistributeSavingsUseCase,
  type DistributeSavingsCommand,
  type DistributeSavingsView,
  type SavingsTransferView,
} from "./application/distribute-savings.use-case.js";
export {
  toSavingsPlanView,
  type SavingsPlanView,
  type SavingsPlanAccountView,
} from "./application/savings-plan.view.js";
