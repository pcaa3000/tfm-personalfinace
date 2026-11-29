CREATE TABLE "insights_debts" (
	"id" text PRIMARY KEY NOT NULL,
	"workspaceId" text NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"balanceMinor" bigint NOT NULL,
	"annualRatePercentUnits" integer NOT NULL,
	"minInstallmentMinor" bigint NOT NULL,
	"currency" text NOT NULL,
	"linkedAccountId" text,
	"createdAt" timestamp (3) DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "insights_debts" ADD CONSTRAINT "insights_debts_linkedAccountId_fkey" FOREIGN KEY ("linkedAccountId") REFERENCES "public"."accounts_accounts"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "insights_debts_workspaceId_idx" ON "insights_debts" USING btree ("workspaceId");