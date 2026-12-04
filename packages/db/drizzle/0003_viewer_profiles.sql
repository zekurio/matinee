CREATE TABLE "profile" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"is_primary" boolean DEFAULT false NOT NULL,
	"name" text NOT NULL,
	"avatar_id" text,
	"avatar_source" text DEFAULT 'none' NOT NULL,
	"avatar_url" text,
	"pin_hash" text,
	"pin_failures" integer DEFAULT 0 NOT NULL,
	"pin_locked_until" timestamp with time zone,
	"playback_preferences" jsonb,
	"show_specials" boolean DEFAULT true NOT NULL,
	"limits" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "profile_pin_failures_check" CHECK ("profile"."pin_failures" >= 0),
	CONSTRAINT "profile_avatar_source_check" CHECK ("profile"."avatar_source" in ('provider', 'upload', 'none'))
);--> statement-breakpoint
ALTER TABLE "profile" ADD CONSTRAINT "profile_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "profile_primary_user_idx" ON "profile" USING btree ("user_id") WHERE "profile"."is_primary";--> statement-breakpoint
CREATE INDEX "profile_user_idx" ON "profile" USING btree ("user_id");--> statement-breakpoint
CREATE TRIGGER "profile_set_updated_at" BEFORE UPDATE ON "profile" FOR EACH ROW EXECUTE FUNCTION "set_updated_at"();--> statement-breakpoint
-- Every account gets its primary profile, which takes over its name, picture, and preferences.
INSERT INTO "profile" ("user_id", "is_primary", "name", "avatar_id", "avatar_source", "avatar_url", "playback_preferences", "show_specials", "created_at")
SELECT "id", true, coalesce(nullif(btrim("display_name"), ''), "username"), "avatar_id", "avatar_source", "avatar_url", "playback_preferences", "show_specials", "created_at"
FROM "user";--> statement-breakpoint
CREATE TABLE "session_profile_unlock" (
	"session_id" uuid NOT NULL,
	"profile_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "session_profile_unlock_session_id_profile_id_pk" PRIMARY KEY("session_id","profile_id")
);--> statement-breakpoint
ALTER TABLE "session_profile_unlock" ADD CONSTRAINT "session_profile_unlock_session_id_session_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."session"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_profile_unlock" ADD CONSTRAINT "session_profile_unlock_profile_id_profile_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profile"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "session_profile_unlock_profile_idx" ON "session_profile_unlock" USING btree ("profile_id");--> statement-breakpoint
CREATE INDEX "session_profile_unlock_expires_idx" ON "session_profile_unlock" USING btree ("expires_at");--> statement-breakpoint
-- What each account watched, favorited, and was recommended moves to its primary profile.
ALTER TABLE "detached_watch_state" ADD COLUMN "profile_id" uuid;--> statement-breakpoint
UPDATE "detached_watch_state" SET "profile_id" = "profile"."id" FROM "profile" WHERE "profile"."user_id" = "detached_watch_state"."user_id" AND "profile"."is_primary";--> statement-breakpoint
ALTER TABLE "detached_watch_state" ALTER COLUMN "profile_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "detached_watch_state" DROP CONSTRAINT "detached_watch_state_user_id_user_id_fk";--> statement-breakpoint
DROP INDEX "detached_watch_state_user_idx";--> statement-breakpoint
ALTER TABLE "detached_watch_state" DROP COLUMN "user_id";--> statement-breakpoint
ALTER TABLE "detached_watch_state" ADD CONSTRAINT "detached_watch_state_profile_id_profile_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profile"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "detached_watch_state_profile_idx" ON "detached_watch_state" USING btree ("profile_id");--> statement-breakpoint
ALTER TABLE "favorite" ADD COLUMN "profile_id" uuid;--> statement-breakpoint
UPDATE "favorite" SET "profile_id" = "profile"."id" FROM "profile" WHERE "profile"."user_id" = "favorite"."user_id" AND "profile"."is_primary";--> statement-breakpoint
ALTER TABLE "favorite" ALTER COLUMN "profile_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "favorite" DROP CONSTRAINT "favorite_user_id_user_id_fk";--> statement-breakpoint
DROP INDEX "favorite_recent_idx";--> statement-breakpoint
ALTER TABLE "favorite" DROP CONSTRAINT "favorite_user_id_title_id_pk";--> statement-breakpoint
ALTER TABLE "favorite" DROP COLUMN "user_id";--> statement-breakpoint
ALTER TABLE "favorite" ADD CONSTRAINT "favorite_profile_id_title_id_pk" PRIMARY KEY("profile_id","title_id");--> statement-breakpoint
ALTER TABLE "favorite" ADD CONSTRAINT "favorite_profile_id_profile_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profile"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "favorite_recent_idx" ON "favorite" USING btree ("profile_id","created_at");--> statement-breakpoint
ALTER TABLE "favorite_item" ADD COLUMN "profile_id" uuid;--> statement-breakpoint
UPDATE "favorite_item" SET "profile_id" = "profile"."id" FROM "profile" WHERE "profile"."user_id" = "favorite_item"."user_id" AND "profile"."is_primary";--> statement-breakpoint
ALTER TABLE "favorite_item" ALTER COLUMN "profile_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "favorite_item" DROP CONSTRAINT "favorite_item_user_id_user_id_fk";--> statement-breakpoint
DROP INDEX "favorite_item_recent_idx";--> statement-breakpoint
ALTER TABLE "favorite_item" DROP CONSTRAINT "favorite_item_user_id_media_item_id_pk";--> statement-breakpoint
ALTER TABLE "favorite_item" DROP COLUMN "user_id";--> statement-breakpoint
ALTER TABLE "favorite_item" ADD CONSTRAINT "favorite_item_profile_id_media_item_id_pk" PRIMARY KEY("profile_id","media_item_id");--> statement-breakpoint
ALTER TABLE "favorite_item" ADD CONSTRAINT "favorite_item_profile_id_profile_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profile"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "favorite_item_recent_idx" ON "favorite_item" USING btree ("profile_id","created_at");--> statement-breakpoint
ALTER TABLE "favorite_season" ADD COLUMN "profile_id" uuid;--> statement-breakpoint
UPDATE "favorite_season" SET "profile_id" = "profile"."id" FROM "profile" WHERE "profile"."user_id" = "favorite_season"."user_id" AND "profile"."is_primary";--> statement-breakpoint
ALTER TABLE "favorite_season" ALTER COLUMN "profile_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "favorite_season" DROP CONSTRAINT "favorite_season_user_id_user_id_fk";--> statement-breakpoint
DROP INDEX "favorite_season_recent_idx";--> statement-breakpoint
ALTER TABLE "favorite_season" DROP CONSTRAINT "favorite_season_user_id_title_id_season_number_pk";--> statement-breakpoint
ALTER TABLE "favorite_season" DROP COLUMN "user_id";--> statement-breakpoint
ALTER TABLE "favorite_season" ADD CONSTRAINT "favorite_season_profile_id_title_id_season_number_pk" PRIMARY KEY("profile_id","title_id","season_number");--> statement-breakpoint
ALTER TABLE "favorite_season" ADD CONSTRAINT "favorite_season_profile_id_profile_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profile"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "favorite_season_recent_idx" ON "favorite_season" USING btree ("profile_id","created_at");--> statement-breakpoint
ALTER TABLE "track_pick" ADD COLUMN "profile_id" uuid;--> statement-breakpoint
UPDATE "track_pick" SET "profile_id" = "profile"."id" FROM "profile" WHERE "profile"."user_id" = "track_pick"."user_id" AND "profile"."is_primary";--> statement-breakpoint
ALTER TABLE "track_pick" ALTER COLUMN "profile_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "track_pick" DROP CONSTRAINT "track_pick_user_id_user_id_fk";--> statement-breakpoint
ALTER TABLE "track_pick" DROP CONSTRAINT "track_pick_user_id_media_item_id_pk";--> statement-breakpoint
ALTER TABLE "track_pick" DROP COLUMN "user_id";--> statement-breakpoint
ALTER TABLE "track_pick" ADD CONSTRAINT "track_pick_profile_id_media_item_id_pk" PRIMARY KEY("profile_id","media_item_id");--> statement-breakpoint
ALTER TABLE "track_pick" ADD CONSTRAINT "track_pick_profile_id_profile_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profile"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "watch_progress" ADD COLUMN "profile_id" uuid;--> statement-breakpoint
UPDATE "watch_progress" SET "profile_id" = "profile"."id" FROM "profile" WHERE "profile"."user_id" = "watch_progress"."user_id" AND "profile"."is_primary";--> statement-breakpoint
ALTER TABLE "watch_progress" ALTER COLUMN "profile_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "watch_progress" DROP CONSTRAINT "watch_progress_user_id_user_id_fk";--> statement-breakpoint
DROP INDEX "watch_progress_recent_idx";--> statement-breakpoint
ALTER TABLE "watch_progress" DROP CONSTRAINT "watch_progress_user_id_media_item_id_pk";--> statement-breakpoint
ALTER TABLE "watch_progress" DROP COLUMN "user_id";--> statement-breakpoint
ALTER TABLE "watch_progress" ADD CONSTRAINT "watch_progress_profile_id_media_item_id_pk" PRIMARY KEY("profile_id","media_item_id");--> statement-breakpoint
ALTER TABLE "watch_progress" ADD CONSTRAINT "watch_progress_profile_id_profile_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profile"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "watch_progress_recent_idx" ON "watch_progress" USING btree ("profile_id","updated_at");--> statement-breakpoint
ALTER TABLE "recommendation" ADD COLUMN "profile_id" uuid;--> statement-breakpoint
UPDATE "recommendation" SET "profile_id" = "profile"."id" FROM "profile" WHERE "profile"."user_id" = "recommendation"."user_id" AND "profile"."is_primary";--> statement-breakpoint
ALTER TABLE "recommendation" ALTER COLUMN "profile_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "recommendation" DROP CONSTRAINT "recommendation_user_id_user_id_fk";--> statement-breakpoint
DROP INDEX "recommendation_score_idx";--> statement-breakpoint
ALTER TABLE "recommendation" DROP CONSTRAINT "recommendation_user_id_kind_tmdb_id_pk";--> statement-breakpoint
ALTER TABLE "recommendation" DROP COLUMN "user_id";--> statement-breakpoint
ALTER TABLE "recommendation" ADD CONSTRAINT "recommendation_profile_id_kind_tmdb_id_pk" PRIMARY KEY("profile_id","kind","tmdb_id");--> statement-breakpoint
ALTER TABLE "recommendation" ADD CONSTRAINT "recommendation_profile_id_profile_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profile"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "recommendation_score_idx" ON "recommendation" USING btree ("profile_id","score");--> statement-breakpoint
ALTER TABLE "recommendation_dismissal" ADD COLUMN "profile_id" uuid;--> statement-breakpoint
UPDATE "recommendation_dismissal" SET "profile_id" = "profile"."id" FROM "profile" WHERE "profile"."user_id" = "recommendation_dismissal"."user_id" AND "profile"."is_primary";--> statement-breakpoint
ALTER TABLE "recommendation_dismissal" ALTER COLUMN "profile_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "recommendation_dismissal" DROP CONSTRAINT "recommendation_dismissal_user_id_user_id_fk";--> statement-breakpoint
ALTER TABLE "recommendation_dismissal" DROP CONSTRAINT "recommendation_dismissal_user_id_kind_tmdb_id_pk";--> statement-breakpoint
ALTER TABLE "recommendation_dismissal" DROP COLUMN "user_id";--> statement-breakpoint
ALTER TABLE "recommendation_dismissal" ADD CONSTRAINT "recommendation_dismissal_profile_id_kind_tmdb_id_pk" PRIMARY KEY("profile_id","kind","tmdb_id");--> statement-breakpoint
ALTER TABLE "recommendation_dismissal" ADD CONSTRAINT "recommendation_dismissal_profile_id_profile_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profile"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recommendation_impression" ADD COLUMN "profile_id" uuid;--> statement-breakpoint
UPDATE "recommendation_impression" SET "profile_id" = "profile"."id" FROM "profile" WHERE "profile"."user_id" = "recommendation_impression"."user_id" AND "profile"."is_primary";--> statement-breakpoint
ALTER TABLE "recommendation_impression" ALTER COLUMN "profile_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "recommendation_impression" DROP CONSTRAINT "recommendation_impression_user_id_user_id_fk";--> statement-breakpoint
DROP INDEX "recommendation_impression_daily_idx";--> statement-breakpoint
ALTER TABLE "recommendation_impression" DROP COLUMN "user_id";--> statement-breakpoint
ALTER TABLE "recommendation_impression" ADD CONSTRAINT "recommendation_impression_profile_id_profile_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profile"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "recommendation_impression_daily_idx" ON "recommendation_impression" USING btree ("profile_id","kind","tmdb_id","surface","day");--> statement-breakpoint
ALTER TABLE "recommendation_run" ADD COLUMN "profile_id" uuid;--> statement-breakpoint
UPDATE "recommendation_run" SET "profile_id" = "profile"."id" FROM "profile" WHERE "profile"."user_id" = "recommendation_run"."user_id" AND "profile"."is_primary";--> statement-breakpoint
ALTER TABLE "recommendation_run" ALTER COLUMN "profile_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "recommendation_run" DROP CONSTRAINT "recommendation_run_user_id_user_id_fk";--> statement-breakpoint
ALTER TABLE "recommendation_run" DROP CONSTRAINT "recommendation_run_pkey";--> statement-breakpoint
ALTER TABLE "recommendation_run" DROP COLUMN "user_id";--> statement-breakpoint
ALTER TABLE "recommendation_run" ADD CONSTRAINT "recommendation_run_pkey" PRIMARY KEY("profile_id");--> statement-breakpoint
ALTER TABLE "recommendation_run" ADD CONSTRAINT "recommendation_run_profile_id_profile_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profile"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_title_signal" ADD COLUMN "profile_id" uuid;--> statement-breakpoint
-- Without the trigger, so the signals keep the times their decay counts from.
ALTER TABLE "user_title_signal" DISABLE TRIGGER "user_title_signal_set_updated_at";--> statement-breakpoint
UPDATE "user_title_signal" SET "profile_id" = "profile"."id" FROM "profile" WHERE "profile"."user_id" = "user_title_signal"."user_id" AND "profile"."is_primary";--> statement-breakpoint
ALTER TABLE "user_title_signal" ENABLE TRIGGER "user_title_signal_set_updated_at";--> statement-breakpoint
ALTER TABLE "user_title_signal" ALTER COLUMN "profile_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "user_title_signal" DROP CONSTRAINT "user_title_signal_user_id_user_id_fk";--> statement-breakpoint
DROP INDEX "user_title_signal_positive_idx";--> statement-breakpoint
ALTER TABLE "user_title_signal" DROP CONSTRAINT "user_title_signal_user_id_kind_tmdb_id_pk";--> statement-breakpoint
ALTER TABLE "user_title_signal" DROP COLUMN "user_id";--> statement-breakpoint
ALTER TABLE "user_title_signal" ADD CONSTRAINT "user_title_signal_profile_id_kind_tmdb_id_pk" PRIMARY KEY("profile_id","kind","tmdb_id");--> statement-breakpoint
ALTER TABLE "user_title_signal" ADD CONSTRAINT "user_title_signal_profile_id_profile_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profile"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "user_title_signal_positive_idx" ON "user_title_signal" USING btree ("profile_id") WHERE "user_title_signal"."score" > 0;--> statement-breakpoint
-- Plays and asks keep their account, for limits across its profiles, and name the profile too.
ALTER TABLE "playback_session" ADD COLUMN "profile_id" uuid;--> statement-breakpoint
UPDATE "playback_session" SET "profile_id" = "profile"."id" FROM "profile" WHERE "profile"."user_id" = "playback_session"."user_id" AND "profile"."is_primary";--> statement-breakpoint
ALTER TABLE "playback_session" ALTER COLUMN "profile_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "playback_session" ADD CONSTRAINT "playback_session_profile_id_profile_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profile"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_follower" ADD COLUMN "profile_id" uuid;--> statement-breakpoint
UPDATE "request_follower" SET "profile_id" = "profile"."id" FROM "profile" WHERE "profile"."user_id" = "request_follower"."user_id" AND "profile"."is_primary";--> statement-breakpoint
ALTER TABLE "request_follower" ALTER COLUMN "profile_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "request_follower" ADD CONSTRAINT "request_follower_profile_id_profile_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profile"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "playback_session_profile_started_idx" ON "playback_session" USING btree ("profile_id","started_at");--> statement-breakpoint
CREATE INDEX "playback_session_profile_updated_idx" ON "playback_session" USING btree ("profile_id","updated_at");--> statement-breakpoint
CREATE INDEX "playback_session_open_profile_idx" ON "playback_session" USING btree ("profile_id","updated_at") WHERE "playback_session"."ended_at" is null;--> statement-breakpoint
ALTER TABLE "request_follower" DROP CONSTRAINT "request_follower_request_id_user_id_pk";--> statement-breakpoint
ALTER TABLE "request_follower" ADD CONSTRAINT "request_follower_request_id_profile_id_pk" PRIMARY KEY("request_id","profile_id");--> statement-breakpoint
CREATE INDEX "request_follower_profile_idx" ON "request_follower" USING btree ("profile_id","created_at");--> statement-breakpoint
-- Sessions, device sign-ins, and API tokens learn about profiles.
ALTER TABLE "session" ADD COLUMN "scope" text DEFAULT 'full' NOT NULL;--> statement-breakpoint
ALTER TABLE "session" ADD COLUMN "pinned_profile_id" uuid;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_pinned_profile_id_profile_id_fk" FOREIGN KEY ("pinned_profile_id") REFERENCES "public"."profile"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "session_pinned_profile_idx" ON "session" USING btree ("pinned_profile_id") WHERE "session"."pinned_profile_id" is not null;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_scope_check" CHECK ("session"."scope" in ('full', 'device'));--> statement-breakpoint
ALTER TABLE "session" DROP CONSTRAINT "session_platform_check";--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_platform_check" CHECK ("session"."platform" is null or "session"."platform" in ('android', 'androidtv', 'ios', 'linux', 'macos', 'tizen', 'tvos', 'web', 'windows'));--> statement-breakpoint
ALTER TABLE "device_authorization" ADD COLUMN "profile_id" uuid;--> statement-breakpoint
ALTER TABLE "device_authorization" ADD COLUMN "pin" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "device_authorization" ADD COLUMN "scope" text DEFAULT 'full' NOT NULL;--> statement-breakpoint
ALTER TABLE "device_authorization" ADD COLUMN "ip" text;--> statement-breakpoint
ALTER TABLE "device_authorization" ADD CONSTRAINT "device_authorization_profile_id_profile_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profile"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "device_authorization_profile_idx" ON "device_authorization" USING btree ("profile_id") WHERE "device_authorization"."profile_id" is not null;--> statement-breakpoint
ALTER TABLE "device_authorization" ADD CONSTRAINT "device_authorization_scope_check" CHECK ("device_authorization"."scope" in ('full', 'device'));--> statement-breakpoint
ALTER TABLE "device_authorization" DROP CONSTRAINT "device_authorization_platform_check";--> statement-breakpoint
ALTER TABLE "device_authorization" ADD CONSTRAINT "device_authorization_platform_check" CHECK ("device_authorization"."platform" in ('android', 'androidtv', 'ios', 'linux', 'macos', 'tizen', 'tvos', 'web', 'windows'));--> statement-breakpoint
ALTER TABLE "api_token" ADD COLUMN "profile_id" uuid;--> statement-breakpoint
ALTER TABLE "api_token" ADD CONSTRAINT "api_token_profile_id_profile_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profile"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "api_token_profile_idx" ON "api_token" USING btree ("profile_id") WHERE "api_token"."profile_id" is not null;--> statement-breakpoint
ALTER TABLE "access_group" ADD COLUMN "max_profiles" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "access_group" ADD CONSTRAINT "access_group_max_profiles_check" CHECK ("access_group"."max_profiles" >= 0);--> statement-breakpoint
-- The primary profile holds these now.
ALTER TABLE "user" DROP COLUMN "playback_preferences";--> statement-breakpoint
ALTER TABLE "user" DROP COLUMN "show_specials";
