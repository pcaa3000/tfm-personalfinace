import type { Clock } from "../../ledger/index.js";
import {
  CurrencyCode,
  DomainError,
  ok,
  type DomainError as DomainErrorType,
  type Result,
} from "../../shared-kernel/index.js";
import type { WorkspaceId } from "../../shared-kernel/index.js";
import type { RecurringFlowsQueryPort } from "./ports/recurring-flows-query.port.js";
import type { DebtRepositoryPort } from "./ports/debt-repository.port.js";
import {
  toAnomaliesView,
  type AnomaliesView,
  type AnomalyDebtInput,
} from "./anomalies.view.js";
import { resolveLookbackWindow } from "../domain/lookback-window.js";
import {
  DEFAULT_LOOKBACK_MONTHS,
  MAX_LOOKBACK_MONTHS,
} from "./get-recurring-flows.use-case.js";

export interface GetAnomaliesCommand {
  readonly workspaceId: WorkspaceId;
  readonly currency: string;
  /** Workspace timezone resolved server-side; never client input. */
  readonly timezone: string;
  /** Lookback depth in calendar months; defaults to 12. */
  readonly lookbackMonths?: number;
}

/**
 * Anomaly surface (analytics-insights T4, S4): runs the three
 * deterministic detectors — subscription price increases, duplicate
 * charges and impulsive spending spikes — over the confirmed expense
 * lines of one workspace+currency inside the rolling lookback window.
 * Reuses the T1 flow-line universe and window resolution; anomalies
 * are flagged and returned, never removed from the ledger (docs/04).
 */
export class GetAnomaliesUseCase {
  constructor(
    private readonly query: RecurringFlowsQueryPort,
    private readonly clock: Clock,
    /**
     * Declared-debt registry feeding the vehicle-installment burden
     * detector (financial-diagnosis T16, S23). Optional only so the
     * composition root can wire it in a follow-up edit — when absent
     * the detector receives no debts and stays silent rather than
     * fabricating evidence.
     */
    private readonly debts?: DebtRepositoryPort,
  ) {}

  async execute(
    command: GetAnomaliesCommand,
  ): Promise<Result<AnomaliesView, DomainErrorType>> {
    const currency = CurrencyCode.create(command.currency);
    if (!currency.ok) {
      return currency;
    }

    const lookbackMonths = command.lookbackMonths ?? DEFAULT_LOOKBACK_MONTHS;
    if (
      !Number.isInteger(lookbackMonths) ||
      lookbackMonths < 1 ||
      lookbackMonths > MAX_LOOKBACK_MONTHS
    ) {
      return {
        ok: false,
        error: new DomainError(
          "LOOKBACK_INVALID",
          `lookbackMonths must be an integer between 1 and ${MAX_LOOKBACK_MONTHS}`,
        ),
      };
    }

    const window = resolveLookbackWindow(
      this.clock.now(),
      command.timezone,
      lookbackMonths,
    );
    if (!window.ok) {
      return window;
    }

    const [lines, debts] = await Promise.all([
      this.query.confirmedFlowLines(
        command.workspaceId,
        currency.value.code,
        window.value.from,
        window.value.to,
      ),
      this.debts?.list(command.workspaceId) ?? Promise.resolve([]),
    ]);
    const debtInputs: AnomalyDebtInput[] = debts.map((debt) => ({
      id: debt.id,
      kind: debt.kind,
      name: debt.name,
      installmentMinor: debt.minInstallment.minorUnits,
      currency: debt.minInstallment.currency.code,
    }));
    return ok(
      toAnomaliesView(
        currency.value.code,
        window.value,
        lookbackMonths,
        lines,
        debtInputs,
      ),
    );
  }
}
