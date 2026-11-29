ALTER TABLE "access_group" ADD COLUMN "provider_groups" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
UPDATE "access_group" SET "provider_groups" = ARRAY[btrim("provider_group")] WHERE "provider_group" IS NOT NULL AND btrim("provider_group") <> '';--> statement-breakpoint
ALTER TABLE "access_group" DROP COLUMN "provider_group";