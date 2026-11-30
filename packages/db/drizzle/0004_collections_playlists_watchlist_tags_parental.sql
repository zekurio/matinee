CREATE TABLE "watchlist_entry" (
	"user_id" uuid NOT NULL,
	"title_id" uuid NOT NULL,
	"status" text,
	"score" integer,
	"dismissed_from_home_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "watchlist_entry_user_id_title_id_pk" PRIMARY KEY("user_id","title_id"),
	CONSTRAINT "watchlist_entry_status_check" CHECK ("watchlist_entry"."status" is null or "watchlist_entry"."status" in ('planned', 'watching', 'rewatching', 'completed', 'dropped')),
	CONSTRAINT "watchlist_entry_score_check" CHECK ("watchlist_entry"."score" is null or ("watchlist_entry"."score" >= 1 and "watchlist_entry"."score" <= 10))
);
--> statement-breakpoint
CREATE TABLE "collection" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"sort_name" text NOT NULL,
	"overview" text,
	"poster_id" text,
	"backdrop_id" text,
	"tmdb_collection_id" integer,
	"auto_generated" boolean DEFAULT false NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "collection_tmdbCollectionId_unique" UNIQUE("tmdb_collection_id")
);
--> statement-breakpoint
CREATE TABLE "collection_item" (
	"collection_id" uuid NOT NULL,
	"title_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "collection_item_collection_id_title_id_pk" PRIMARY KEY("collection_id","title_id"),
	CONSTRAINT "collection_item_position_check" CHECK ("collection_item"."position" >= 0)
);
--> statement-breakpoint
CREATE TABLE "playlist" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"owner_id" uuid NOT NULL,
	"is_public" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "playlist_item" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"playlist_id" uuid NOT NULL,
	"media_item_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"added_by" uuid,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "playlist_item_position_check" CHECK ("playlist_item"."position" >= 0)
);
--> statement-breakpoint
ALTER TABLE "access_group" ADD COLUMN "parental" jsonb;--> statement-breakpoint
ALTER TABLE "title" ADD COLUMN "tags" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "watchlist_entry" ADD CONSTRAINT "watchlist_entry_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "watchlist_entry" ADD CONSTRAINT "watchlist_entry_title_id_title_id_fk" FOREIGN KEY ("title_id") REFERENCES "public"."title"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collection" ADD CONSTRAINT "collection_poster_id_artwork_id_fk" FOREIGN KEY ("poster_id") REFERENCES "public"."artwork"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collection" ADD CONSTRAINT "collection_backdrop_id_artwork_id_fk" FOREIGN KEY ("backdrop_id") REFERENCES "public"."artwork"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collection" ADD CONSTRAINT "collection_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collection_item" ADD CONSTRAINT "collection_item_collection_id_collection_id_fk" FOREIGN KEY ("collection_id") REFERENCES "public"."collection"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collection_item" ADD CONSTRAINT "collection_item_title_id_title_id_fk" FOREIGN KEY ("title_id") REFERENCES "public"."title"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "playlist" ADD CONSTRAINT "playlist_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "playlist_item" ADD CONSTRAINT "playlist_item_playlist_id_playlist_id_fk" FOREIGN KEY ("playlist_id") REFERENCES "public"."playlist"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "playlist_item" ADD CONSTRAINT "playlist_item_media_item_id_media_item_id_fk" FOREIGN KEY ("media_item_id") REFERENCES "public"."media_item"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "playlist_item" ADD CONSTRAINT "playlist_item_added_by_user_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "watchlist_entry_user_status_idx" ON "watchlist_entry" USING btree ("user_id","status","updated_at");--> statement-breakpoint
CREATE INDEX "watchlist_entry_title_idx" ON "watchlist_entry" USING btree ("title_id");--> statement-breakpoint
CREATE INDEX "collection_sort_idx" ON "collection" USING btree ("sort_name");--> statement-breakpoint
CREATE INDEX "collection_poster_idx" ON "collection" USING btree ("poster_id") WHERE "collection"."poster_id" is not null;--> statement-breakpoint
CREATE INDEX "collection_backdrop_idx" ON "collection" USING btree ("backdrop_id") WHERE "collection"."backdrop_id" is not null;--> statement-breakpoint
CREATE INDEX "collection_item_position_idx" ON "collection_item" USING btree ("collection_id","position");--> statement-breakpoint
CREATE INDEX "collection_item_title_idx" ON "collection_item" USING btree ("title_id");--> statement-breakpoint
CREATE INDEX "playlist_owner_idx" ON "playlist" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "playlist_public_idx" ON "playlist" USING btree ("is_public") WHERE "playlist"."is_public";--> statement-breakpoint
CREATE INDEX "playlist_item_position_idx" ON "playlist_item" USING btree ("playlist_id","position");--> statement-breakpoint
CREATE INDEX "playlist_item_media_idx" ON "playlist_item" USING btree ("media_item_id");--> statement-breakpoint
CREATE INDEX "title_tags_idx" ON "title" USING gin ("tags");