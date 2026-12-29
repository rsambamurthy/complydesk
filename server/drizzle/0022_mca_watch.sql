CREATE TABLE "watch_items" (
	"id" text PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"key" text NOT NULL,
	"title" text NOT NULL,
	"url" text,
	"issued_on" date,
	"via" text NOT NULL,
	"found_by" text,
	"page_url" text,
	"storage_key" text,
	"content_type" text,
	"text" text,
	"status" text DEFAULT 'NEW' NOT NULL,
	"analysis" jsonb,
	"model" text,
	"error" text,
	"actions" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"analysed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX "watch_items_key_ux" ON "watch_items" USING btree ("key");--> statement-breakpoint
CREATE INDEX "watch_items_status_ix" ON "watch_items" USING btree ("status","created_at");