import type { WorkspaceId } from "../../../shared-kernel/index.js";
import type { RecurringFlowLine } from "../../../insights/index.js";

/**
 * Narrow read port of the budget projection (projected-budget T3, S2 —
 * INV-PRB-06): the confirmed income/expense lines of one
 * workspace+currency inside the completed-months window. Structurally
 * identical to the insights liquidity-radar query — the composition
 * root wires the same split-agnostic drizzle adapter — but owned here
 * so the budgets module never depends on an insights application use
 * case. The line shape is reused from the insights public barrel
 * (cross-module consumption through index.ts only, per depcruise).
 */
export interface ProjectionFlowLinesPort {
  confirmedFlowLines(
    workspaceId: WorkspaceId,
    currency: string,
    from: string,
    to: string,
  ): Promise<RecurringFlowLine[]>;
}

export const PROJECTION_FLOW_LINES = Symbol("PROJECTION_FLOW_LINES");
