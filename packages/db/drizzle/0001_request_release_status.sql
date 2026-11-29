ALTER TABLE "request" ADD COLUMN "release_date" text;--> statement-breakpoint
ALTER TABLE "request" ADD COLUMN "waiting_for_release" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "request_season" ADD COLUMN "release_date" text;--> statement-breakpoint
ALTER TABLE "request_season" ADD COLUMN "waiting_for_release" boolean DEFAULT false NOT NULL;