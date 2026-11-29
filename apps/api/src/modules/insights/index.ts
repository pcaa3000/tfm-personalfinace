// Public API of the insights module (analytics & liquidity radar).
// Other modules consume use cases and read models exposed here; internal
// layers (domain/, application/, infrastructure/) are not importable.
export {
  resolveLookbackWindow,
  resolveCompletedMonthsWindow,
  shiftCalendarMonths,
  type CompletedMonthsWindow,
  type LookbackWindow,
} from "./domain/lookback-window.js";
export {
  assessCategoryElasticity,
  ELASTICITY_FLEXIBLE_MIN_CV_HUNDREDTHS,
  ELASTICITY_RIGID_MAX_CV_HUNDREDTHS,
  type CategoryElasticity,
  type CategoryElasticityAssessment,
  type CategoryMonthSample,
  type ElasticityConfidence,
} from "./domain/category-elasticity.js";
export {
  RECURRING_FLOWS_QUERY,
  type RecurringFlowLine,
  type RecurringFlowsQueryPort,
} from "./application/ports/recurring-flows-query.port.js";
export {
  FORECAST_SNAPSHOT_REPOSITORY,
  type ForecastSnapshot,
  type ForecastSnapshotKey,
  type ForecastSnapshotRepositoryPort,
} from "./application/ports/forecast-snapshot-repository.port.js";
export {
  DEFAULT_LOOKBACK_MONTHS,
  MAX_LOOKBACK_MONTHS,
  GetRecurringFlowsUseCase,
  type GetRecurringFlowsCommand,
} from "./application/get-recurring-flows.use-case.js";
export {
  FIXED_MAX_AMOUNT_RATIO_PERCENT,
  FIXED_MIN_OCCURRENCES,
  toRecurringFlowsView,
  type RecurringFlowCadence,
  type RecurringFlowGroupView,
  type RecurringFlowsView,
} from "./application/recurring-flows.view.js";
export {
  LEDGER_HEAD_QUERY,
  type LedgerHead,
  type LedgerHeadQueryPort,
} from "./application/ports/ledger-head-query.port.js";
export {
  FORECAST_TRAJECTORIES,
  addDaysUtc,
  dayDiffUtc,
  deriveForecastSeed,
  runMonteCarloForecast,
  type ForecastDayBandMinor,
  type ForecastFixedFlowInput,
  type ForecastVariableGroupInput,
  type MonteCarloForecastInput,
  type MonteCarloForecastResult,
  type ProjectedFixedFlow,
} from "./domain/forecast-engine.js";
export {
  DEFAULT_HORIZON_DAYS,
  FORECAST_HEAD_HASH_INPUT_PREFIX,
  FORECAST_HORIZON_DAYS,
  GetForecastUseCase,
  type GetForecastCommand,
} from "./application/get-forecast.use-case.js";
export {
  deriveZeroCrossing,
  formatRatio,
  toForecastView,
  type FixedFlowProjectionView,
  type ForecastDayView,
  type ForecastResponse,
  type ForecastView,
  type ForecastZeroCrossingView,
  type VariableGroupForecastView,
} from "./application/forecast.view.js";
export {
  DELIVERY_CATEGORY_KEY,
  DUPLICATE_MAX_DAYS_APART,
  PRICE_INCREASE_HIGH_DELTA_PERCENT,
  PRICE_INCREASE_MEDIUM_DELTA_PERCENT,
  PRICE_INCREASE_MIN_DELTA_PERCENT,
  PRICE_INCREASE_MIN_OCCURRENCES,
  RESTAURANT_CATEGORY_KEY,
  RESTAURANT_DELIVERY_INCOME_THRESHOLD_PERCENT,
  SPIKE_MIN_OCCURRENCES,
  VEHICLE_INSTALLMENT_ATTENTION_THRESHOLD_PERCENT,
  VEHICLE_INSTALLMENT_HIGH_THRESHOLD_PERCENT,
  toAnomaliesView,
  type AnomaliesView,
  type AnomalyDebtInput,
  type AnomalySeverity,
  type AnomalyType,
  type AnomalyView,
  type DuplicateChargeAnomalyView,
  type PriceIncreaseClassification,
  type RestaurantDeliveryCategoryEvidence,
  type RestaurantDeliveryIncomeRatioAnomalyView,
  type SpendingSpikeAnomalyView,
  type SubscriptionPriceIncreaseAnomalyView,
  type VehicleInstallmentIncomeRatioAnomalyView,
} from "./application/anomalies.view.js";
export {
  GetAnomaliesUseCase,
  type GetAnomaliesCommand,
} from "./application/get-anomalies.use-case.js";
export {
  INSIGHT_NARRATOR,
  type InsightNarratorPort,
} from "./application/ports/insight-narrator.port.js";
export {
  DEFAULT_INSIGHT_LOCALE,
  INSIGHT_LOCALES,
  allowedNarrativeNumbers,
  narrativeNumberTokens,
  narrativeNumbersFromInput,
  renderForecastNarrativeTemplate,
  toForecastNarrativeInput,
  type ForecastNarrativeInput,
  type InsightLocale,
  type NarrativeDayBands,
  type NarrativeFixedFlow,
  type NarrativeLowPoint,
  type NarrativeVariableGroup,
} from "./application/forecast-narrative.view.js";
export {
  GetForecastExplanationUseCase,
  type ExplanationSource,
  type ForecastExplanation,
  type ForecastExplanationResponse,
  type GetForecastExplanationCommand,
} from "./application/get-forecast-explanation.use-case.js";
export {
  Debt,
  DEBT_KINDS,
  DEBT_RATE_MAX_UNITS,
  type CreateDebtInput,
  type DebtKind,
  type DebtState,
  type ReviseDebtInput,
} from "./domain/debt.js";
export {
  optimizeSavingsSurplus,
  type DebtAllocationResult,
  type GoalAllocationResult,
  type OptimizationPlan,
  type OptimizeSurplusInput,
  type OptimizerDebtInput,
  type OptimizerGoalInput,
} from "./domain/debt-optimizer.js";
export {
  DEBT_REPOSITORY,
  type DebtRepositoryPort,
} from "./application/ports/debt-repository.port.js";
export {
  DEBT_ACCOUNT_LISTER,
  LINKABLE_DEBT_ACCOUNT_KINDS,
  type DebtAccountListerPort,
  type DebtAccountRef,
} from "./application/ports/debt-account-directory.port.js";
export {
  debtAccountNameOf,
  formatPercentUnits,
  toDebtView,
  type DebtView,
} from "./application/debt.view.js";
export {
  CreateDebtUseCase,
  type CreateDebtCommand,
} from "./application/create-debt.use-case.js";
export {
  UpdateDebtUseCase,
  type UpdateDebtCommand,
} from "./application/update-debt.use-case.js";
export {
  ListDebtsUseCase,
  type ListDebtsCommand,
} from "./application/list-debts.use-case.js";
export {
  DeleteDebtUseCase,
  type DeleteDebtCommand,
} from "./application/delete-debt.use-case.js";
export {
  toOptimizationView,
  type OptimizationDebtAllocationView,
  type OptimizationDebtInputView,
  type OptimizationGoalAllocationView,
  type OptimizationGoalInputView,
  type OptimizationGoalLine,
  type OptimizationView,
} from "./application/optimization.view.js";
export {
  GetOptimizationUseCase,
  type GetOptimizationCommand,
} from "./application/get-optimization.use-case.js";
export {
  CATEGORY_MONTHLY_TOTALS_QUERY,
  type CategoryMonthlyTotalsQueryPort,
  type CategoryMonthTotalRow,
} from "./application/ports/category-monthly-totals.port.js";
export {
  toElasticityView,
  type CategoryElasticityView,
  type ElasticityMonthView,
  type ElasticityView,
} from "./application/elasticity.view.js";
export {
  GetElasticityUseCase,
  type GetElasticityCommand,
} from "./application/get-elasticity.use-case.js";
export {
  CADENCE_STEP_DAYS,
  monthlyEquivalentMinor,
  type FixedFlowCadence,
} from "./domain/cadence.js";
export {
  evaluateScenario,
  expectedMonthlyVariableMinor,
  SCENARIO_MAX_CUTS,
  SCENARIO_MAX_HORIZON_MONTHS,
  SCENARIO_MAX_INSTALLMENTS,
  SCENARIO_MAX_PLANS,
  type ResolvedCategoryCut,
  type ResolvedInstallmentPlan,
  type ScenarioBaseline,
  type ScenarioCategoryCutInput,
  type ScenarioEngineInput,
  type ScenarioEvaluationResult,
  type ScenarioInstallmentPayment,
  type ScenarioInstallmentPlanInput,
  type ScenarioMonthAttribution,
  type ScenarioMonthResult,
} from "./domain/scenario-engine.js";
export {
  toScenarioView,
  type ResolvedCutView,
  type ResolvedPlanView,
  type ScenarioAttributionView,
  type ScenarioBaselineView,
  type ScenarioEvaluationView,
  type ScenarioMonthView,
  type ScenarioPaymentView,
} from "./application/scenario.view.js";
export {
  DEFAULT_SCENARIO_HORIZON_MONTHS,
  EvaluateScenarioUseCase,
  type EvaluateScenarioCommand,
  type ScenarioCategoryCutCommand,
  type ScenarioInstallmentPlanCommand,
} from "./application/evaluate-scenario.use-case.js";
