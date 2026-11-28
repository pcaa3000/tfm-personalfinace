import type { WorkspaceId } from "../../shared-kernel/index.js";
import type { BudgetEntry } from "../domain/budget-entry.js";
import type { BudgetEntryRepositoryPort } from "./ports/budget-entry-repository.port.js";

/** In-memory fake of {@link BudgetEntryRepositoryPort} for use-case specs. */
export class InMemoryBudgetEntryRepository implements BudgetEntryRepositoryPort {
  private readonly rows = new Map<string, BudgetEntry>();

  async save(entry: BudgetEntry): Promise<void> {
    this.rows.set(entry.id, entry);
  }

  async list(workspaceId: WorkspaceId): Promise<BudgetEntry[]> {
    return [...this.rows.values()]
      .filter((entry) => entry.workspaceId.equals(workspaceId))
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }

  async findById(
    workspaceId: WorkspaceId,
    entryId: string,
  ): Promise<BudgetEntry | null> {
    const entry = this.rows.get(entryId);
    if (!entry || !entry.workspaceId.equals(workspaceId)) {
      return null;
    }
    return entry;
  }

  async remove(entry: BudgetEntry): Promise<void> {
    this.rows.delete(entry.id);
  }

  count(): number {
    return this.rows.size;
  }
}
