import type { TFunction } from "i18next";

import type { ActionPlanCopy } from "./ActionPlanSection";
import type { CriticalAlertHighlightCopy } from "./CriticalAlertHighlight";
import {
  composeDiagnosisAlertDetail,
  type DiagnosisAlertDetailArgs,
  type DiagnosisAlertsCopy,
  type ExpenseDistributionCopy,
} from "./DistributionAlertsSection";
import type { HeroSectionCopy } from "./HeroSection";
import type { IndicatorGridCopy } from "./IndicatorGrid";
import type {
  ProjectionChartDescriptionArgs,
  ProjectionSectionCopy,
} from "./ProjectionSection";

/**
 * financial-diagnosis T3–T7 integration — centralized localized copy.
 * The presentational sections are copy-driven; this module builds the
 * complete copy objects from the i18n resources once, so the page
 * passes localized strings down instead of each component defaulting
 * to its module-local Spanish placeholders. Function-valued copy
 * (aria descriptions, probe labels, plan step titles) is implemented
 * here with i18next interpolation so both locales stay complete.
 */

export interface DiagnosisCopy {
  readonly hero: HeroSectionCopy;
  readonly indicators: IndicatorGridCopy;
  readonly projection: ProjectionSectionCopy;
  readonly distribution: ExpenseDistributionCopy;
  readonly alerts: DiagnosisAlertsCopy;
  readonly criticalBanner: CriticalAlertHighlightCopy;
  readonly plan: ActionPlanCopy;
}

function projectionChartDescription(
  t: TFunction,
  { currentBalance, finalBalances, driversAvailable }: ProjectionChartDescriptionArgs,
): string {
  const scenarios = t("diagnosis.projection.chartDescScenarios", {
    currentBalance,
    optimal: finalBalances.optimal,
    medium: finalBalances.medium,
    bad: finalBalances.bad,
  });
  const drivers = t(
    driversAvailable
      ? "diagnosis.projection.chartDescDrivers"
      : "diagnosis.projection.chartDescNoDrivers",
  );
  return `${drivers} ${scenarios}`;
}

export function buildDiagnosisCopy(t: TFunction): DiagnosisCopy {
  const hero: HeroSectionCopy = {
    eyebrow: t("diagnosis.hero.eyebrow"),
    narrative: {
      insufficient: {
        headline: t("diagnosis.hero.narrative.insufficient.headline"),
        lede: t("diagnosis.hero.narrative.insufficient.lede"),
      },
      risk: {
        headline: t("diagnosis.hero.narrative.risk.headline"),
        lede: t("diagnosis.hero.narrative.risk.lede"),
      },
      fragile: {
        headline: t("diagnosis.hero.narrative.fragile.headline"),
        lede: t("diagnosis.hero.narrative.fragile.lede"),
      },
      good: {
        headline: t("diagnosis.hero.narrative.good.headline"),
        lede: t("diagnosis.hero.narrative.good.lede"),
      },
      solid: {
        headline: t("diagnosis.hero.narrative.solid.headline"),
        lede: t("diagnosis.hero.narrative.solid.lede"),
      },
    },
    scoreCaption: t("diagnosis.hero.scoreCaption"),
    scoreNote: t("diagnosis.hero.scoreNote"),
    scoreTotal: t("diagnosis.hero.scoreTotal"),
    scaleAriaLabel: t("diagnosis.hero.scaleAriaLabel"),
    bands: {
      risk: t("diagnosis.hero.bands.risk"),
      fragile: t("diagnosis.hero.bands.fragile"),
      good: t("diagnosis.hero.bands.good"),
      solid: t("diagnosis.hero.bands.solid"),
    },
    insufficientScore: t("diagnosis.hero.insufficientScore"),
    partialScoreNote: t("diagnosis.hero.partialScoreNote"),
    currencyNoteLead: t("diagnosis.hero.currencyNoteLead"),
    currencyNoteBody: t("diagnosis.hero.currencyNoteBody"),
    currencyControlAriaLabel: t("diagnosis.hero.currencyControlAriaLabel"),
    factsAriaLabel: t("diagnosis.hero.factsAriaLabel"),
    factLabels: {
      income: t("diagnosis.hero.facts.income"),
      essential: t("diagnosis.hero.facts.essential"),
      variable: t("diagnosis.hero.facts.variable"),
    },
  };

  const indicators: IndicatorGridCopy = {
    sectionAriaLabel: t("diagnosis.indicators.sectionAriaLabel"),
    titles: {
      netFlow: t("diagnosis.indicators.titles.netFlow"),
      liquidity: t("diagnosis.indicators.titles.liquidity"),
      variableExpenses: t("diagnosis.indicators.titles.variableExpenses"),
      debt: t("diagnosis.indicators.titles.debt"),
      savingsRate: t("diagnosis.indicators.titles.savingsRate"),
      budgetDiscipline: t("diagnosis.indicators.titles.budgetDiscipline"),
    },
    statusLabels: {
      ok: t("diagnosis.indicators.status.ok"),
      warn: t("diagnosis.indicators.status.warn"),
      bad: t("diagnosis.indicators.status.bad"),
      unknown: t("diagnosis.indicators.status.unknown"),
    },
    notes: {
      netFlow: t("diagnosis.indicators.notes.netFlow"),
      liquidity: t("diagnosis.indicators.notes.liquidity"),
      variableExpenses: t("diagnosis.indicators.notes.variableExpenses"),
      debt: t("diagnosis.indicators.notes.debt"),
      savingsRate: t("diagnosis.indicators.notes.savingsRate"),
      budgetDiscipline: t("diagnosis.indicators.notes.budgetDiscipline"),
    },
    insufficientValue: t("diagnosis.indicators.insufficientValue"),
    insufficientNote: t("diagnosis.indicators.insufficientNote"),
  };

  const scenarioNames = {
    optimal: t("diagnosis.projection.scenarioNames.optimal"),
    medium: t("diagnosis.projection.scenarioNames.medium"),
    bad: t("diagnosis.projection.scenarioNames.bad"),
  };
  const projection: ProjectionSectionCopy = {
    title: t("diagnosis.projection.title"),
    hint: t("diagnosis.projection.hint"),
    tag: t("diagnosis.projection.tag"),
    statisticalNote: t("diagnosis.projection.statisticalNote"),
    loadingLabel: t("diagnosis.projection.loadingLabel"),
    errorTitle: t("diagnosis.projection.errorTitle"),
    emptyTitle: t("diagnosis.projection.emptyTitle"),
    emptyBody: t("diagnosis.projection.emptyBody"),
    insufficientScenariosTitle: t(
      "diagnosis.projection.insufficientScenariosTitle",
    ),
    insufficientScenariosBody: t(
      "diagnosis.projection.insufficientScenariosBody",
    ),
    insufficientDrivers: t("diagnosis.projection.insufficientDrivers"),
    chartAriaLabel: t("diagnosis.projection.chartAriaLabel"),
    currentBalanceLabel: t("diagnosis.projection.currentBalanceLabel"),
    projectionLabel: t("diagnosis.projection.projectionLabel"),
    driverChartLabel: t("diagnosis.projection.driverChartLabel"),
    linesLegendLabel: t("diagnosis.projection.linesLegendLabel"),
    barsLegendLabel: t("diagnosis.projection.barsLegendLabel"),
    realBalanceLabel: t("diagnosis.projection.realBalanceLabel"),
    incomeLabel: t("diagnosis.projection.incomeLabel"),
    expenseLabel: t("diagnosis.projection.expenseLabel"),
    netFlowNote: t("diagnosis.projection.netFlowNote"),
    scenarioCardsAriaLabel: t("diagnosis.projection.scenarioCardsAriaLabel"),
    projectedIncomeLabel: t("diagnosis.projection.projectedIncomeLabel"),
    projectedExpenseLabel: t("diagnosis.projection.projectedExpenseLabel"),
    unavailableLabel: t("diagnosis.projection.unavailableLabel"),
    netFlowLabel: t("diagnosis.projection.netFlowLabel"),
    finalBalanceLabel: t("diagnosis.projection.finalBalanceLabel"),
    statisticalBandNoun: t("diagnosis.projection.statisticalBandNoun"),
    scenarioNames,
    horizonLabel: (days) =>
      t("diagnosis.projection.horizonLabel", { days }),
    chartDescription: (args) => projectionChartDescription(t, args),
    mobileChartDescription: (args) =>
      `${t("diagnosis.projection.mobileChartDescPrefix")} ${projectionChartDescription(t, args)}`,
    currentProbeLabel: (balance) =>
      t("diagnosis.projection.currentProbeLabel", { balance }),
    scenarioProbeLabel: ({ scenarioLabel, sourceBand, date, balance }) =>
      t("diagnosis.projection.scenarioProbeLabel", {
        scenarioLabel: scenarioLabel.toLowerCase(),
        sourceBand,
        date,
        balance,
      }),
    driverBarLabel: ({ weekLabel, kindLabel, amount, isPartial }) =>
      t(
        isPartial
          ? "diagnosis.projection.driverBarPartialLabel"
          : "diagnosis.projection.driverBarLabel",
        {
          weekLabel,
          kindLabel: kindLabel.toLowerCase(),
          amount,
        },
      ),
  };

  const distribution: ExpenseDistributionCopy = {
    title: t("diagnosis.distribution.title"),
    hint: t("diagnosis.distribution.hint"),
    emptyTitle: t("diagnosis.distribution.emptyTitle"),
    emptyBody: t("diagnosis.distribution.emptyBody"),
    insufficientTitle: t("diagnosis.distribution.insufficientTitle"),
    insufficientBody: t("diagnosis.distribution.insufficientBody"),
    totalCaption: t("diagnosis.distribution.totalCaption"),
    barsAriaLabel: t("diagnosis.distribution.barsAriaLabel"),
  };

  // One shared detail-text implementation (T14): the alerts panel and
  // the critical highlight speak the same localized sentences. The
  // evidence-aware branching lives in composeDiagnosisAlertDetail
  // (T15); this renderer only supplies the localized templates.
  const alertDetailText = (args: DiagnosisAlertDetailArgs) =>
    composeDiagnosisAlertDetail(args, {
      duplicateCluster: ({ occurrences, amount, label, firstDate, lastDate }) =>
        t("diagnosis.alerts.detailRich.duplicate_charge", {
          occurrences,
          amount,
          label,
          firstDate,
          lastDate,
        }),
      duplicateConsolidated: ({ occurrences, clusterCount, label }) =>
        t("diagnosis.alerts.detailRich.duplicate_charge_consolidated", {
          occurrences,
          clusterCount,
          label,
        }),
      duplicateClusterLine: ({ amount, occurrences, firstDate, lastDate }) =>
        t("diagnosis.alerts.detailRich.duplicate_charge_cluster_line", {
          amount,
          occurrences,
          firstDate,
          lastDate,
          count: occurrences,
        }),
      priceIncrease: (classification, params) =>
        t(
          `diagnosis.alerts.detailRich.price_increase_${classification}`,
          params,
        ),
      spendingSpike: (params) =>
        t("diagnosis.alerts.detailRich.spending_spike", params),
      restaurantDeliveryRatio: (params) =>
        t("diagnosis.alerts.detailRich.restaurant_delivery_income_ratio", params),
      restaurantDeliveryCategoryLine: ({ label, total, occurrences }) =>
        t("diagnosis.alerts.detailRich.restaurant_delivery_category_line", {
          label,
          total,
          occurrences,
          count: occurrences,
        }),
      vehicleInstallmentRatio: (band, params) =>
        t(
          `diagnosis.alerts.detailRich.vehicle_installment_${band}`,
          params,
        ),
      monthClosedWorse: (params) =>
        t("diagnosis.alerts.detailRich.month_closed_worse", params),
      projectedZeroBalance: ({ date, daysAhead }) =>
        daysAhead === 0
          ? t("diagnosis.alerts.detailRich.projected_zero_balance_today", {
              date,
            })
          : t("diagnosis.alerts.detailRich.projected_zero_balance", {
              date,
              daysAhead,
              count: daysAhead,
            }),
      categoryFragment: (category) =>
        t("diagnosis.alerts.detailCategory", { category }),
      fallbackBase: (type) =>
        t(`diagnosis.alerts.detail.${type}`, {
          defaultValue: t("diagnosis.alerts.detail.default"),
        }),
      amountFragment: (amount) =>
        t("diagnosis.alerts.detailAmount", { amount }),
      dateFragment: (date) => t("diagnosis.alerts.detailDate", { date }),
    });

  const alerts: DiagnosisAlertsCopy = {
    title: t("diagnosis.alerts.title"),
    hint: t("diagnosis.alerts.hint"),
    emptyTitle: t("diagnosis.alerts.emptyTitle"),
    emptyBody: t("diagnosis.alerts.emptyBody"),
    severityLabels: {
      critical: t("diagnosis.alerts.severity.critical"),
      attention: t("diagnosis.alerts.severity.attention"),
      opportunity: t("diagnosis.alerts.severity.opportunity"),
    },
    indicatorLabels: {
      net_flow_deficit: t("diagnosis.alerts.indicatorLabels.net_flow_deficit"),
      liquidity_below_safe_floor: t(
        "diagnosis.alerts.indicatorLabels.liquidity_below_safe_floor",
      ),
      month_closed_worse: t("diagnosis.alerts.indicatorLabels.month_closed_worse"),
      projected_zero_balance: t(
        "diagnosis.alerts.indicatorLabels.projected_zero_balance",
      ),
    },
    detailText: alertDetailText,
  };

  const criticalBanner: CriticalAlertHighlightCopy = {
    ariaLabel: t("diagnosis.criticalBanner.ariaLabel"),
    severityLabel: t("diagnosis.alerts.severity.critical"),
    multipleCountText: (count) =>
      t("diagnosis.criticalBanner.multipleCount", { count }),
    ctaLabel: t("diagnosis.criticalBanner.ctaLabel"),
    detailText: alertDetailText,
    indicatorLabels: {
      net_flow_deficit: t("diagnosis.alerts.indicatorLabels.net_flow_deficit"),
      liquidity_below_safe_floor: t(
        "diagnosis.alerts.indicatorLabels.liquidity_below_safe_floor",
      ),
      month_closed_worse: t("diagnosis.alerts.indicatorLabels.month_closed_worse"),
      projected_zero_balance: t(
        "diagnosis.alerts.indicatorLabels.projected_zero_balance",
      ),
    },
  };

  const plan: ActionPlanCopy = {
    title: t("diagnosis.plan.title"),
    hint: t("diagnosis.plan.hint"),
    emptyTitle: t("diagnosis.plan.emptyTitle"),
    emptyBody: t("diagnosis.plan.emptyBody"),
    listAriaLabel: t("diagnosis.plan.listAriaLabel"),
    stepCountLabel: (count) =>
      count === 1
        ? t("diagnosis.plan.stepCountOne")
        : t("diagnosis.plan.stepCountOther", { count }),
    horizonLabels: {
      today: t("diagnosis.plan.horizon.today"),
      this_week: t("diagnosis.plan.horizon.this_week"),
      this_month: t("diagnosis.plan.horizon.this_month"),
    },
    cadenceLabels: {
      weekly: t("diagnosis.plan.cadence.weekly"),
      biweekly: t("diagnosis.plan.cadence.biweekly"),
      monthly: t("diagnosis.plan.cadence.monthly"),
      quarterly: t("diagnosis.plan.cadence.quarterly"),
    },
    impactText: ({ action, formattedAmount }) =>
      action.kind === "debt_interest"
        ? t("diagnosis.plan.impact.debtInterest", { amount: formattedAmount })
        : t("diagnosis.plan.impact.monthlySavings", { amount: formattedAmount }),
    steps: {
      debt_interest: {
        title: ({ action, formatAmount }) => {
          if (action.evidence.type !== "debt_interest") {
            return action.objectLabel;
          }
          return t("diagnosis.plan.steps.debtInterest.title", {
            payment: formatAmount(action.evidence.paymentAmount),
            object: action.objectLabel,
          });
        },
        explanation: ({ action, formattedAmount, formatPercent }) => {
          if (action.evidence.type !== "debt_interest") {
            return "";
          }
          return t("diagnosis.plan.steps.debtInterest.explanation", {
            amount: formattedAmount,
            rate: formatPercent(action.evidence.annualRatePercent),
          });
        },
        actionLabel: () => t("diagnosis.plan.steps.debtInterest.actionLabel"),
      },
      avoidable_expense: {
        title: ({ action }) =>
          t("diagnosis.plan.steps.avoidableExpense.title", {
            object: action.objectLabel,
          }),
        explanation: ({ action, formatAmount }) => {
          if (action.evidence.type !== "avoidable_expense") {
            return "";
          }
          return t("diagnosis.plan.steps.avoidableExpense.explanation", {
            total: formatAmount(action.evidence.total),
            count: action.evidence.operationCount,
            object: action.objectLabel,
          });
        },
        actionLabel: () =>
          t("diagnosis.plan.steps.avoidableExpense.actionLabel"),
      },
      recurring_fixed_charge: {
        title: ({ action }) =>
          t("diagnosis.plan.steps.recurringFixedCharge.title", {
            object: action.objectLabel,
          }),
        explanation: ({
          action,
          formattedAmount,
          formatAmount,
          cadenceLabel,
        }) => {
          if (action.evidence.type !== "recurring_fixed_charge") {
            return "";
          }
          return t("diagnosis.plan.steps.recurringFixedCharge.explanation", {
            typical: formatAmount(action.evidence.typicalAmount),
            cadence: cadenceLabel(action.evidence.cadence),
            amount: formattedAmount,
          });
        },
        actionLabel: () =>
          t("diagnosis.plan.steps.recurringFixedCharge.actionLabel"),
      },
      restaurant_delivery_ratio: {
        title: ({ action, formatPercent }) => {
          if (action.evidence.type !== "restaurant_delivery_ratio") {
            return action.objectLabel;
          }
          return t("diagnosis.plan.steps.restaurantDeliveryRatio.title", {
            object: action.objectLabel,
            thresholdPercent: formatPercent(action.evidence.thresholdPercent),
          });
        },
        explanation: ({ action, formattedAmount, formatAmount, formatPercent }) => {
          if (action.evidence.type !== "restaurant_delivery_ratio") {
            return "";
          }
          return t("diagnosis.plan.steps.restaurantDeliveryRatio.explanation", {
            combined: formatAmount(action.evidence.combinedTotal),
            income: formatAmount(action.evidence.income),
            count: action.evidence.lookbackMonths,
            ratioPercent: formatPercent(action.evidence.ratioPercent),
            amount: formattedAmount,
          });
        },
        actionLabel: () =>
          t("diagnosis.plan.steps.restaurantDeliveryRatio.actionLabel"),
      },
    },
  };

  return {
    hero,
    indicators,
    projection,
    distribution,
    alerts,
    criticalBanner,
    plan,
  };
}
