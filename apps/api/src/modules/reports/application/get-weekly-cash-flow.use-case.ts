import type { Clock } from "../../ledger/index.js";
import {
  ok,
  type DomainError,
  type Result,
} from "../../shared-kernel/index.js";
import type { PeriodCloseRepositoryPort } from "./ports/period-close-repository.port.js";
import type { WeeklyCashFlowReportQueryPort } from "./ports/weekly-cash-flow-report.port.js";
import {
  resolveReportPeriod,
  type ResolveReportPeriodInput,
} from "./resolve-report-period.js";
import {
  toWeeklyCashFlowView,
  type WeeklyCashFlowView,
} from "./weekly-cash-flow.view.js";

export type GetWeeklyCashFlowCommand = ResolveReportPeriodInput;

/**
 * Weekly income/expense cash flow for one currency and period
 * (financial-diagnosis T12, S18): the shared period resolution (running
 * month → provisional rolling 30-day window, finished month → closed or
 * provisional full month) bucketed into Monday–Sunday weeks by
 * `businessDate`, restricted to confirmed, non-voided income/expense
 * rows (INV-TRX-01) — transfers never participate, exactly like the
 * monthly cash-flow report. One currency per request, never
 * consolidated (INV-DIN-02/06).
 */
export class GetWeeklyCashFlowUseCase {
  constructor(
    private readonly closes: Pick<
      PeriodCloseRepositoryPort,
      "findActiveByPeriod"
    >,
    private readonly query: WeeklyCashFlowReportQueryPort,
    private readonly clock: Clock,
  ) {}

  async execute(
    command: GetWeeklyCashFlowCommand,
  ): Promise<Result<WeeklyCashFlowView, DomainError>> {
    const period = await resolveReportPeriod(
      this.closes,
      this.clock,
      command,
    );
    if (!period.ok) {
      return period;
    }

    const rows = await this.query.dailyTotals(
      command.workspaceId,
      period.value.currency,
      period.value.from,
      period.value.to,
    );
    return ok(toWeeklyCashFlowView(period.value, rows));
  }
}
