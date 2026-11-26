CREATE TABLE "savings_goals" (
	"id" text PRIMARY KEY NOT NULL,
	"workspaceId" text NOT NULL,
	"name" text NOT NULL,
	"accountId" text NOT NULL,
	"targetAmountMinor" bigint NOT NULL,
	"currency" text NOT NULL,
	"deadline" date,
	"createdAt" timestamp (3) DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "savings_goals" ADD CONSTRAINT "savings_goals_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "public"."accounts_accounts"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "savings_goals_workspaceId_idx" ON "savings_goals" USING btree ("workspaceId");