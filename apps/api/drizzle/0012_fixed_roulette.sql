CREATE TABLE "savings_plan_allocations" (
	"id" text PRIMARY KEY NOT NULL,
	"planId" text NOT NULL,
	"accountId" text NOT NULL,
	"percentUnits" integer NOT NULL,
	"position" integer NOT NULL,
	"createdAt" timestamp (3) DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "savings_plans" (
	"id" text PRIMARY KEY NOT NULL,
	"workspaceId" text NOT NULL,
	"targetPercentUnits" integer DEFAULT 1000 NOT NULL,
	"createdAt" timestamp (3) DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "savings_plan_allocations" ADD CONSTRAINT "savings_plan_allocations_planId_fkey" FOREIGN KEY ("planId") REFERENCES "public"."savings_plans"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "savings_plan_allocations" ADD CONSTRAINT "savings_plan_allocations_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "public"."accounts_accounts"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX "savings_plan_allocations_planId_accountId_key" ON "savings_plan_allocations" USING btree ("planId","accountId");--> statement-breakpoint
CREATE UNIQUE INDEX "savings_plan_allocations_planId_position_key" ON "savings_plan_allocations" USING btree ("planId","position");--> statement-breakpoint
CREATE UNIQUE INDEX "savings_plans_workspaceId_key" ON "savings_plans" USING btree ("workspaceId");