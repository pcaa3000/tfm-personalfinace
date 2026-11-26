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
import {
  toRecurringFlowsView,
  type RecurringFlowsView,
} from "./recurring-flows.view.js";
import { resolveLookbackWindow } from "../domain/lookback-window.js";

export interface GetRecurringFlowsCommand {
  readonly workspaceId: WorkspaceId;
  readonly currency: string;
  /** Workspace timezone resolved server-side; never client input. */
  readonly timezone: string;
  /** Lookback depth in calendar months; defaults to 12. */
  readonly lookbackMonths?: number;
}

/** Default lookback for the liquidity radar (T1, S1): 12 months. */
export const DEFAULT_LOOKBACK_MONTHS = 12;
/** Upper bound — deeper windows are rejected, never silently clamped. */
export const MAX_LOOKBACK_MONTHS = 120;

/**
 * Liquidity radar (analytics-insights T1, S1): scans the confirmed
 * income/expense flows of one workspace+currency over the rolling
 * lookback window and classifies each merchant/category group fixed vs
 * variable via periodicity + amount stability (see
 * recurring-flows.view.ts for the deterministic policy).
 */
export class GetRecurringFlowsUseCase {
  constructor(
    private readonly query: RecurringFlowsQueryPort,
    private readonly clock: Clock,
  ) {}

  async execute(
    command: GetRecurringFlowsCommand,
  ): Promise<Result<RecurringFlowsView, DomainErrorType>> {
    const currency = CurrencyCode.create(command.currency);
    if (!currency.ok) {
      return currency;
    }

    const lookbackMonths =
      command.lookbackMonths ?? DEFAULT_LOOKBACK_MONTHS;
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

    const lines = await this.query.confirmedFlowLines(
      command.workspaceId,
      currency.value.code,
      window.value.from,
      window.value.to,
    );
    return ok(
      toRecurringFlowsView(
        currency.value.code,
        window.value,
        lookbackMonths,
        lines,
      ),
    );
  }
}
