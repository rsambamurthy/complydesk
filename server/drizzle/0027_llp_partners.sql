ALTER TABLE "people" ADD COLUMN "contribution_agreed" numeric;--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN "contribution_received" numeric;--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN "body_corporate" boolean DEFAULT false NOT NULL;