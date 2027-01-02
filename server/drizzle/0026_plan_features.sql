CREATE TABLE "xbrl_usage" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"obligation_id" text NOT NULL,
	"period_from" date NOT NULL,
	"form" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "subscription_payments" ADD COLUMN "quantity" integer;--> statement-breakpoint
ALTER TABLE "xbrl_usage" ADD CONSTRAINT "xbrl_usage_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "xbrl_usage_uq" ON "xbrl_usage" USING btree ("tenant_id","obligation_id","period_from");