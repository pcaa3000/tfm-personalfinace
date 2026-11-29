import type { Clock } from "../../ledger/index.js";
import {
  CurrencyCode,
  DomainError,
  ok,
  type DomainError as DomainErrorType,
  type Result,
} from "../../shared-kernel/index.js";
import type { WorkspaceId } from "../../shared-kernel/index.js";
import type { CategoryMonthlyTotalsQueryPort } from "./ports/category-monthly-totals.port.js";
import { toElasticityView, type ElasticityView } from "./elasticity.view.js";
import { resolveCompletedMonthsWindow } from "../domain/lookback-window.js";
import {
  DEFAULT_LOOKBACK_MONTHS,
  MAX_LOOKBACK_MONTHS,
} from "./get-recurring-flows.use-case.js";

export interface GetElasticityCommand {
  readonly workspaceId: WorkspaceId;
  readonly currency: string;
  /** Workspace timezone resolved server-side; never client input. */
  readonly timezone: string;
  /** Lookback depth in complete calendar months; defaults to 12. */
  readonly lookbackMonths?: number;
}

/**
 * Category elasticity surface (analytics-insights T7, S7): classifies
 * the expense categories of one workspace+currency as rigid vs
 * flexible from the last `lookbackMonths` COMPLETE calendar months
 * (see resolveCompletedMonthsWindow — the running month never counts).
 * A read over confirmed ledger rows, never a mutation — docs/04 holds
 * trivially for every insights read endpoint.
 */
export class GetElasticityUseCase {
  constructor(
    private readonly query: CategoryMonthlyTotalsQueryPort,
    private readonly clock: Clock,
  ) {}

  async execute(
    command: GetElasticityCommand,
  ): Promise<Result<ElasticityView, DomainErrorType>> {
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

    const window = resolveCompletedMonthsWindow(
      this.clock.now(),
      command.timezone,
      lookbackMonths,
    );
    if (!window.ok) {
      return window;
    }

    const rows = await this.query.expenseTotalsPerCategoryMonth(
      command.workspaceId,
      currency.value.code,
      window.value.from,
      window.value.to,
    );
    return ok(
      toElasticityView(
        currency.value.code,
        window.value,
        lookbackMonths,
        rows,
      ),
    );
  }
}
