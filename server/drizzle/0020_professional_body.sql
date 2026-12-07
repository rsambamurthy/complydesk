ALTER TABLE "tenants" ADD COLUMN "professional_body" text;--> statement-breakpoint
UPDATE "roles" SET "name" = 'Executive' WHERE "key" = 'CS_EXECUTIVE' AND "name" = 'CS Executive';
