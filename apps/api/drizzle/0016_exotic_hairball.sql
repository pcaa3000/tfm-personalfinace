CREATE TABLE "budget_entries" (
	"id" text PRIMARY KEY NOT NULL,
	"workspaceId" text NOT NULL,
	"type" text NOT NULL,
	"categoryId" text,
	"concept" text NOT NULL,
	"frequency" text NOT NULL,
	"currency" text NOT NULL,
	"amountMinor" bigint NOT NULL,
	"notes" text,
	"createdAt" timestamp (3) DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "budget_entries_workspaceId_idx" ON "budget_entries" USING btree ("workspaceId");