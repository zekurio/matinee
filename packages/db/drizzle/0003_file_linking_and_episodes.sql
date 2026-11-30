ALTER TABLE "title" ADD COLUMN "episode_order" text;--> statement-breakpoint
ALTER TABLE "media_item" ADD COLUMN "episode_end_number" integer;--> statement-breakpoint
ALTER TABLE "media_item" ADD COLUMN "part_number" integer;--> statement-breakpoint
ALTER TABLE "media_item" ADD COLUMN "link_locked" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "title" ADD CONSTRAINT "title_episode_order_check" CHECK ("title"."episode_order" is null or "title"."episode_order" in ('aired', 'dvd', 'absolute'));--> statement-breakpoint
ALTER TABLE "media_item" ADD CONSTRAINT "media_item_episode_end_check" CHECK ("media_item"."episode_end_number" is null or ("media_item"."episode_number" is not null and "media_item"."episode_end_number" > "media_item"."episode_number"));--> statement-breakpoint
ALTER TABLE "media_item" ADD CONSTRAINT "media_item_part_check" CHECK ("media_item"."part_number" is null or "media_item"."part_number" >= 1);