CREATE TABLE "insights_forecast_snapshots" (
	"id" text PRIMARY KEY NOT NULL,
	"workspaceId" text NOT NULL,
	"currency" text NOT NULL,
	"snapshotDate" date NOT NULL,
	"lastTxHash" text NOT NULL,
	"payload" jsonb NOT NULL,
	"createdAt" timestamp (3) DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "insights_forecast_snapshots_workspaceId_idx" ON "insights_forecast_snapshots" USING btree ("workspaceId");--> statement-breakpoint
CREATE UNIQUE INDEX "insights_forecast_snapshots_key" ON "insights_forecast_snapshots" USING btree ("workspaceId","currency","snapshotDate","lastTxHash");