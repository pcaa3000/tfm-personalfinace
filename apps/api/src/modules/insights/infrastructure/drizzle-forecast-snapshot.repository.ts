import { randomUUID } from "node:crypto";

import { and, eq } from "drizzle-orm";

import type { DrizzleDb } from "../../../drizzle/db.js";
import { forecastSnapshots } from "../../../drizzle/schema.js";
import { WorkspaceId } from "../../shared-kernel/index.js";
import type {
  ForecastSnapshot,
  ForecastSnapshotKey,
  ForecastSnapshotRepositoryPort,
} from "../application/ports/forecast-snapshot-repository.port.js";

/**
 * Drizzle adapter for {@link ForecastSnapshotRepositoryPort}
 * (analytics-insights T1, S3): the on-demand forecast cache. `find`
 * reads by the natural key (workspaceId, currency, snapshotDate,
 * lastTxHash); `save` upserts on that key — the `id` surrogate is a
 * random uuid because the row's identity is the key itself.
 */
export class DrizzleForecastSnapshotRepository
  implements ForecastSnapshotRepositoryPort
{
  constructor(private readonly db: DrizzleDb) {}

  async find(key: ForecastSnapshotKey): Promise<ForecastSnapshot | null> {
    const [row] = await this.db
      .select()
      .from(forecastSnapshots)
      .where(
        and(
          eq(forecastSnapshots.workspaceId, key.workspaceId.value),
          eq(forecastSnapshots.currency, key.currency),
          eq(
            forecastSnapshots.snapshotDate,
            new Date(`${key.snapshotDate}T00:00:00Z`),
          ),
          eq(forecastSnapshots.lastTxHash, key.lastTxHash),
        ),
      )
      .limit(1);
    if (!row) {
      return null;
    }
    const workspaceId = WorkspaceId.create(row.workspaceId);
    if (!workspaceId.ok) {
      throw workspaceId.error;
    }
    return {
      workspaceId: workspaceId.value,
      currency: row.currency,
      snapshotDate: row.snapshotDate.toISOString().slice(0, 10),
      lastTxHash: row.lastTxHash,
      payload: row.payload,
      createdAt: row.createdAt,
    };
  }

  async save(snapshot: Omit<ForecastSnapshot, "createdAt">): Promise<void> {
    const snapshotDate = new Date(`${snapshot.snapshotDate}T00:00:00Z`);
    await this.db
      .insert(forecastSnapshots)
      .values({
        id: randomUUID(),
        workspaceId: snapshot.workspaceId.value,
        currency: snapshot.currency,
        snapshotDate,
        lastTxHash: snapshot.lastTxHash,
        payload: snapshot.payload,
      })
      .onConflictDoUpdate({
        target: [
          forecastSnapshots.workspaceId,
          forecastSnapshots.currency,
          forecastSnapshots.snapshotDate,
          forecastSnapshots.lastTxHash,
        ],
        set: {
          payload: snapshot.payload,
          createdAt: new Date(),
        },
      });
  }
}
