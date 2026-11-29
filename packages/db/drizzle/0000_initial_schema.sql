-- Trigram indexes on names, for search.
CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
CREATE TABLE "access_group" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"everyone" boolean DEFAULT false NOT NULL,
	"provider_group" text,
	"all_libraries" boolean DEFAULT false NOT NULL,
	"max_bitrate" integer,
	"transcode" boolean DEFAULT true NOT NULL,
	"downloads" boolean DEFAULT false NOT NULL,
	"requests" text DEFAULT 'off' NOT NULL,
	"request_limit" jsonb,
	"max_streams" integer,
	"api_tokens" boolean DEFAULT false NOT NULL,
	"manages" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "access_group_requests_check" CHECK ("access_group"."requests" in ('off', 'ask', 'add')),
	CONSTRAINT "access_group_limits_check" CHECK (("access_group"."max_bitrate" is null or "access_group"."max_bitrate" > 0) and ("access_group"."max_streams" is null or "access_group"."max_streams" > 0))
);
--> statement-breakpoint
CREATE TABLE "access_group_library" (
	"group_id" uuid NOT NULL,
	"library_id" uuid NOT NULL,
	CONSTRAINT "access_group_library_group_id_library_id_pk" PRIMARY KEY("group_id","library_id")
);
--> statement-breakpoint
CREATE TABLE "access_group_member" (
	"group_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"source" text NOT NULL,
	CONSTRAINT "access_group_member_group_id_user_id_source_pk" PRIMARY KEY("group_id","user_id","source"),
	CONSTRAINT "access_group_member_source_check" CHECK ("access_group_member"."source" in ('manual', 'provider'))
);
--> statement-breakpoint
CREATE TABLE "invite_group" (
	"invite_id" uuid NOT NULL,
	"group_id" uuid NOT NULL,
	CONSTRAINT "invite_group_invite_id_group_id_pk" PRIMARY KEY("invite_id","group_id")
);
--> statement-breakpoint
CREATE TABLE "detached_watch_state" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"keys" text[] NOT NULL,
	"position_seconds" double precision,
	"completed" boolean DEFAULT false NOT NULL,
	"progress_at" timestamp with time zone,
	"favorite" boolean DEFAULT false NOT NULL,
	"session_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"detached_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "detached_watch_state_position_check" CHECK ("detached_watch_state"."position_seconds" is null or "detached_watch_state"."position_seconds" >= 0)
);
--> statement-breakpoint
CREATE TABLE "favorite" (
	"user_id" uuid NOT NULL,
	"title_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "favorite_user_id_title_id_pk" PRIMARY KEY("user_id","title_id")
);
--> statement-breakpoint
CREATE TABLE "favorite_item" (
	"user_id" uuid NOT NULL,
	"media_item_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "favorite_item_user_id_media_item_id_pk" PRIMARY KEY("user_id","media_item_id")
);
--> statement-breakpoint
CREATE TABLE "favorite_season" (
	"user_id" uuid NOT NULL,
	"title_id" uuid NOT NULL,
	"season_number" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "favorite_season_user_id_title_id_season_number_pk" PRIMARY KEY("user_id","title_id","season_number"),
	CONSTRAINT "favorite_season_number_check" CHECK ("favorite_season"."season_number" >= 0)
);
--> statement-breakpoint
CREATE TABLE "playback_session" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"media_item_id" uuid,
	"title_id" uuid,
	"title_kind" text,
	"position_seconds" double precision DEFAULT 0 NOT NULL,
	"watched_seconds" double precision DEFAULT 0 NOT NULL,
	"completed" boolean DEFAULT false NOT NULL,
	"marked" boolean DEFAULT false NOT NULL,
	"precision" text DEFAULT 'time' NOT NULL,
	"paused" boolean DEFAULT false NOT NULL,
	"method" text DEFAULT 'direct' NOT NULL,
	"audio_converted" boolean DEFAULT false NOT NULL,
	"video_codec" text,
	"audio_codec" text,
	"video_encoder" text,
	"hardware_encoding" boolean DEFAULT false NOT NULL,
	"hardware_decoding" boolean DEFAULT false NOT NULL,
	"tone_mapper" text,
	"audio_encoder" text,
	"quality" text,
	"encode_seconds" double precision DEFAULT 0 NOT NULL,
	"client" text,
	"auth_session_id" uuid,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"left_at" timestamp with time zone,
	CONSTRAINT "playback_session_title_kind_check" CHECK ("playback_session"."title_kind" is null or "playback_session"."title_kind" in ('movie', 'show')),
	CONSTRAINT "playback_session_precision_check" CHECK ("playback_session"."precision" in ('time', 'day', 'none')),
	CONSTRAINT "playback_session_method_check" CHECK ("playback_session"."method" in ('direct', 'remux', 'transcode')),
	CONSTRAINT "playback_session_quality_check" CHECK ("playback_session"."quality" is null or "playback_session"."quality" in ('original', '2160p-40', '1080p-20', '1080p-10', '720p-6', '720p-4', '480p-2', '360p-1')),
	CONSTRAINT "playback_session_durations_check" CHECK ("playback_session"."position_seconds" >= 0 and "playback_session"."watched_seconds" >= 0 and "playback_session"."encode_seconds" >= 0)
);
--> statement-breakpoint
CREATE TABLE "track_pick" (
	"user_id" uuid NOT NULL,
	"media_item_id" uuid NOT NULL,
	"audio_stream_index" integer,
	"audio_picked_at" timestamp with time zone,
	"subtitle_track_id" text,
	"subtitle_picked_at" timestamp with time zone,
	CONSTRAINT "track_pick_user_id_media_item_id_pk" PRIMARY KEY("user_id","media_item_id"),
	CONSTRAINT "track_pick_audio_index_check" CHECK ("track_pick"."audio_stream_index" is null or "track_pick"."audio_stream_index" >= 0)
);
--> statement-breakpoint
CREATE TABLE "watch_progress" (
	"user_id" uuid NOT NULL,
	"media_item_id" uuid NOT NULL,
	"position_seconds" double precision NOT NULL,
	"completed" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "watch_progress_user_id_media_item_id_pk" PRIMARY KEY("user_id","media_item_id"),
	CONSTRAINT "watch_progress_position_check" CHECK ("watch_progress"."position_seconds" >= 0)
);
--> statement-breakpoint
CREATE TABLE "api_token" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token_hash" text NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"permissions" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone,
	CONSTRAINT "api_token_tokenHash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "auth_challenge" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"purpose" text NOT NULL,
	"challenge" text NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "device_authorization" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"device_code_hash" text NOT NULL,
	"user_code" text NOT NULL,
	"device_name" text,
	"platform" text NOT NULL,
	"user_id" uuid,
	"last_polled_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "device_authorization_deviceCodeHash_unique" UNIQUE("device_code_hash"),
	CONSTRAINT "device_authorization_userCode_unique" UNIQUE("user_code"),
	CONSTRAINT "device_authorization_platform_check" CHECK ("device_authorization"."platform" in ('android', 'androidtv', 'ios', 'linux', 'macos', 'tizen', 'tvos', 'windows'))
);
--> statement-breakpoint
CREATE TABLE "invite" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token_hash" text NOT NULL,
	"label" text,
	"created_by" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invite_tokenHash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "oidc_account" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"issuer" text NOT NULL,
	"subject" text NOT NULL,
	"label" text,
	"picture" text,
	"groups" text[],
	"refresh_token" text,
	"synced_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "passkey" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"credential_id" text NOT NULL,
	"public_key" text NOT NULL,
	"counter" integer DEFAULT 0 NOT NULL,
	"transports" text[],
	"device_type" text NOT NULL,
	"backed_up" boolean DEFAULT false NOT NULL,
	"name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone,
	CONSTRAINT "passkey_credentialId_unique" UNIQUE("credential_id"),
	CONSTRAINT "passkey_counter_check" CHECK ("passkey"."counter" >= 0)
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token_hash" text NOT NULL,
	"user_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"client" text DEFAULT 'web' NOT NULL,
	"client_name" text,
	"device_name" text,
	"platform" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "session_tokenHash_unique" UNIQUE("token_hash"),
	CONSTRAINT "session_client_check" CHECK ("session"."client" in ('web', 'app')),
	CONSTRAINT "session_platform_check" CHECK ("session"."platform" is null or "session"."platform" in ('android', 'androidtv', 'ios', 'linux', 'macos', 'tizen', 'tvos', 'windows'))
);
--> statement-breakpoint
CREATE TABLE "scheduled_task" (
	"id" text PRIMARY KEY NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone NOT NULL,
	"result" text NOT NULL,
	"error" text,
	CONSTRAINT "scheduled_task_id_check" CHECK ("scheduled_task"."id" in ('dispatch-requests', 'poll-requests', 'reconcile-requests', 'scan-libraries', 'refresh-metadata', 'probe-media', 'prefetch-artwork', 'prepare-discover', 'recommend-titles', 'prepare-subtitles', 'make-trickplay', 'find-segments', 'clean-transcodes', 'clean-sessions', 'forget-detached-watch-state', 'forget-browsed-pages', 'sync-oidc-accounts')),
	CONSTRAINT "scheduled_task_result_check" CHECK ("scheduled_task"."result" in ('completed', 'failed', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "artwork" (
	"id" text PRIMARY KEY NOT NULL,
	"url" text,
	"blurhash" text,
	"aspect_ratio" double precision,
	"catalog" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "artwork_aspect_ratio_check" CHECK ("artwork"."aspect_ratio" is null or "artwork"."aspect_ratio" > 0)
);
--> statement-breakpoint
CREATE TABLE "credit" (
	"title_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"person_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"role" text,
	CONSTRAINT "credit_title_id_position_pk" PRIMARY KEY("title_id","position"),
	CONSTRAINT "credit_kind_check" CHECK ("credit"."kind" in ('actor', 'creator', 'director', 'writer')),
	CONSTRAINT "credit_position_check" CHECK ("credit"."position" >= 0)
);
--> statement-breakpoint
CREATE TABLE "episode" (
	"title_id" uuid NOT NULL,
	"season_number" integer NOT NULL,
	"episode_number" integer NOT NULL,
	"name" text,
	"overview" text,
	"air_date" date,
	"runtime_minutes" integer,
	"rating" double precision,
	"still_id" text,
	"locked_fields" text[] DEFAULT '{}'::text[] NOT NULL,
	CONSTRAINT "episode_title_id_season_number_episode_number_pk" PRIMARY KEY("title_id","season_number","episode_number"),
	CONSTRAINT "episode_season_number_check" CHECK ("episode"."season_number" >= 0),
	CONSTRAINT "episode_number_check" CHECK ("episode"."episode_number" >= 0),
	CONSTRAINT "episode_runtime_check" CHECK ("episode"."runtime_minutes" is null or "episode"."runtime_minutes" >= 0),
	CONSTRAINT "episode_rating_check" CHECK ("episode"."rating" is null or ("episode"."rating" >= 0 and "episode"."rating" <= 10))
);
--> statement-breakpoint
CREATE TABLE "library" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"metadata_provider" text,
	"metadata_language" text DEFAULT 'en-US' NOT NULL,
	"last_scanned_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "library_kind_check" CHECK ("library"."kind" in ('movies', 'shows')),
	CONSTRAINT "library_metadata_provider_check" CHECK ("library"."metadata_provider" is null or "library"."metadata_provider" in ('tmdb', 'tvdb'))
);
--> statement-breakpoint
CREATE TABLE "library_folder" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"library_id" uuid NOT NULL,
	"path" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "library_folder_position_check" CHECK ("library_folder"."position" >= 0)
);
--> statement-breakpoint
CREATE TABLE "person" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" text,
	"provider_id" text,
	"name" text NOT NULL,
	"photo_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "person_provider_check" CHECK ("person"."provider" is null or "person"."provider" in ('tmdb', 'tvdb')),
	CONSTRAINT "person_provider_pair_check" CHECK (("person"."provider" is null) = ("person"."provider_id" is null))
);
--> statement-breakpoint
CREATE TABLE "season" (
	"title_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"overview" text,
	"rating" double precision,
	"poster_id" text,
	"locked_fields" text[] DEFAULT '{}'::text[] NOT NULL,
	CONSTRAINT "season_title_id_number_pk" PRIMARY KEY("title_id","number"),
	CONSTRAINT "season_number_check" CHECK ("season"."number" >= 0),
	CONSTRAINT "season_rating_check" CHECK ("season"."rating" is null or ("season"."rating" >= 0 and "season"."rating" <= 10))
);
--> statement-breakpoint
CREATE TABLE "title" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"library_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"path" text NOT NULL,
	"name" text NOT NULL,
	"sort_name" text NOT NULL,
	"original_name" text,
	"original_language" text,
	"year" integer,
	"overview" text,
	"tagline" text,
	"genres" text[] DEFAULT '{}'::text[] NOT NULL,
	"rating" double precision,
	"content_rating" text,
	"release_date" date,
	"status" text,
	"runtime_minutes" integer,
	"studios" text[] DEFAULT '{}'::text[] NOT NULL,
	"poster_id" text,
	"backdrop_id" text,
	"logo_id" text,
	"locked_fields" text[] DEFAULT '{}'::text[] NOT NULL,
	"provider" text,
	"provider_id" text,
	"external_ids" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"trailers" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	"refreshed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "title_kind_check" CHECK ("title"."kind" in ('movie', 'show')),
	CONSTRAINT "title_status_check" CHECK ("title"."status" is null or "title"."status" in ('continuing', 'ended', 'unreleased')),
	CONSTRAINT "title_provider_check" CHECK ("title"."provider" is null or "title"."provider" in ('tmdb', 'tvdb')),
	CONSTRAINT "title_rating_check" CHECK ("title"."rating" is null or ("title"."rating" >= 0 and "title"."rating" <= 10)),
	CONSTRAINT "title_runtime_check" CHECK ("title"."runtime_minutes" is null or "title"."runtime_minutes" >= 0)
);
--> statement-breakpoint
CREATE TABLE "media_item" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"library_id" uuid NOT NULL,
	"folder_id" uuid NOT NULL,
	"path" text NOT NULL,
	"relative_path" text NOT NULL,
	"title" text NOT NULL,
	"title_id" uuid,
	"role" text DEFAULT 'main' NOT NULL,
	"edition" text,
	"season_number" integer,
	"episode_number" integer,
	"container" text NOT NULL,
	"size_bytes" bigint NOT NULL,
	"modified_at" timestamp with time zone NOT NULL,
	"file_created_at" timestamp with time zone,
	"duration_seconds" double precision,
	"probe" jsonb,
	"probed_at" timestamp with time zone,
	"probe_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "media_item_role_check" CHECK ("media_item"."role" in ('main', 'trailer', 'featurette', 'behind_the_scenes', 'deleted_scene', 'interview', 'scene', 'short', 'sample', 'other')),
	CONSTRAINT "media_item_size_check" CHECK ("media_item"."size_bytes" >= 0),
	CONSTRAINT "media_item_duration_check" CHECK ("media_item"."duration_seconds" is null or "media_item"."duration_seconds" >= 0),
	CONSTRAINT "media_item_season_check" CHECK ("media_item"."season_number" is null or "media_item"."season_number" >= 0),
	CONSTRAINT "media_item_episode_check" CHECK ("media_item"."episode_number" is null or "media_item"."episode_number" >= 0)
);
--> statement-breakpoint
CREATE TABLE "media_segments" (
	"media_item_id" uuid PRIMARY KEY NOT NULL,
	"size_bytes" bigint NOT NULL,
	"modified_at" timestamp with time zone NOT NULL,
	"version" integer NOT NULL,
	"segments" jsonb NOT NULL,
	"peers" integer NOT NULL,
	"analyzed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "media_segments_bounds_check" CHECK ("media_segments"."size_bytes" >= 0 and "media_segments"."version" > 0 and "media_segments"."peers" >= 0)
);
--> statement-breakpoint
CREATE TABLE "subtitle_file" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"media_item_id" uuid NOT NULL,
	"path" text NOT NULL,
	"format" text NOT NULL,
	"language" text,
	"title" text,
	"forced" boolean DEFAULT false NOT NULL,
	"sdh" boolean DEFAULT false NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trickplay" (
	"media_item_id" uuid PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"size_bytes" bigint NOT NULL,
	"modified_at" timestamp with time zone NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"columns" integer NOT NULL,
	"rows" integer NOT NULL,
	"count" integer NOT NULL,
	"interval_seconds" double precision NOT NULL,
	"keyframes_only" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trickplay_size_check" CHECK ("trickplay"."size_bytes" >= 0),
	CONSTRAINT "trickplay_dimensions_check" CHECK ("trickplay"."width" > 0 and "trickplay"."height" > 0 and "trickplay"."columns" > 0 and "trickplay"."rows" > 0 and "trickplay"."count" >= 0 and "trickplay"."interval_seconds" > 0)
);
--> statement-breakpoint
CREATE TABLE "recommendation" (
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"tmdb_id" text NOT NULL,
	"title_id" uuid,
	"score" double precision NOT NULL,
	"reason" jsonb NOT NULL,
	"name" text NOT NULL,
	"year" integer,
	"poster" text,
	"release_date" text,
	"algorithm" text NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recommendation_user_id_kind_tmdb_id_pk" PRIMARY KEY("user_id","kind","tmdb_id"),
	CONSTRAINT "recommendation_kind_check" CHECK ("recommendation"."kind" in ('movie', 'show'))
);
--> statement-breakpoint
CREATE TABLE "recommendation_dismissal" (
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"tmdb_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recommendation_dismissal_user_id_kind_tmdb_id_pk" PRIMARY KEY("user_id","kind","tmdb_id"),
	CONSTRAINT "recommendation_dismissal_kind_check" CHECK ("recommendation_dismissal"."kind" in ('movie', 'show'))
);
--> statement-breakpoint
CREATE TABLE "recommendation_impression" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"tmdb_id" text NOT NULL,
	"surface" text NOT NULL,
	"rail" text NOT NULL,
	"position" integer NOT NULL,
	"score" double precision NOT NULL,
	"algorithm" text NOT NULL,
	"day" date NOT NULL,
	"shown_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recommendation_impression_kind_check" CHECK ("recommendation_impression"."kind" in ('movie', 'show')),
	CONSTRAINT "recommendation_impression_surface_check" CHECK ("recommendation_impression"."surface" in ('home', 'discover')),
	CONSTRAINT "recommendation_impression_position_check" CHECK ("recommendation_impression"."position" >= 0)
);
--> statement-breakpoint
CREATE TABLE "recommendation_run" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"signals_at" timestamp with time zone,
	"algorithm" text NOT NULL,
	"computed_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "title_features" (
	"kind" text NOT NULL,
	"tmdb_id" text NOT NULL,
	"genre_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"keyword_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"people" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"company_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"original_language" text,
	"year" integer,
	"runtime_minutes" integer,
	"ratings" jsonb,
	"rating" double precision,
	"votes" integer DEFAULT 0 NOT NULL,
	"popularity" double precision DEFAULT 0 NOT NULL,
	"fetched_at" timestamp with time zone NOT NULL,
	CONSTRAINT "title_features_kind_tmdb_id_pk" PRIMARY KEY("kind","tmdb_id"),
	CONSTRAINT "title_features_kind_check" CHECK ("title_features"."kind" in ('movie', 'show')),
	CONSTRAINT "title_features_bounds_check" CHECK (("title_features"."rating" is null or ("title_features"."rating" >= 0 and "title_features"."rating" <= 10)) and "title_features"."votes" >= 0 and "title_features"."popularity" >= 0 and ("title_features"."runtime_minutes" is null or "title_features"."runtime_minutes" >= 0))
);
--> statement-breakpoint
CREATE TABLE "user_title_signal" (
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"tmdb_id" text NOT NULL,
	"title_id" uuid,
	"name" text,
	"score" double precision NOT NULL,
	"watched_seconds" double precision DEFAULT 0 NOT NULL,
	"plays" integer DEFAULT 0 NOT NULL,
	"completions" integer DEFAULT 0 NOT NULL,
	"last_watched_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_title_signal_user_id_kind_tmdb_id_pk" PRIMARY KEY("user_id","kind","tmdb_id"),
	CONSTRAINT "user_title_signal_kind_check" CHECK ("user_title_signal"."kind" in ('movie', 'show')),
	CONSTRAINT "user_title_signal_counts_check" CHECK ("user_title_signal"."watched_seconds" >= 0 and "user_title_signal"."plays" >= 0 and "user_title_signal"."completions" >= 0)
);
--> statement-breakpoint
CREATE TABLE "fulfilment_connection" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"source" text NOT NULL,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"options" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"default_movies" boolean DEFAULT false NOT NULL,
	"default_shows" boolean DEFAULT false NOT NULL,
	"api_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fulfilment_connection_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "fulfilment_connection_folder" (
	"connection_id" uuid NOT NULL,
	"folder" text NOT NULL,
	"library_id" uuid NOT NULL,
	CONSTRAINT "fulfilment_connection_folder_connection_id_folder_pk" PRIMARY KEY("connection_id","folder")
);
--> statement-breakpoint
CREATE TABLE "fulfilment_rule" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"connection_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"match_users" boolean DEFAULT false NOT NULL,
	"genres" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"languages" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"keywords" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fulfilment_rule_position_check" CHECK ("fulfilment_rule"."position" >= 0)
);
--> statement-breakpoint
CREATE TABLE "fulfilment_rule_user" (
	"rule_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	CONSTRAINT "fulfilment_rule_user_rule_id_user_id_pk" PRIMARY KEY("rule_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "provider_cache" (
	"key" text PRIMARY KEY NOT NULL,
	"body" jsonb NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "request" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"library_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"provider" text NOT NULL,
	"provider_id" text NOT NULL,
	"external_ids" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"name" text NOT NULL,
	"year" integer,
	"poster_id" text,
	"status" text DEFAULT 'asked' NOT NULL,
	"decline_reason" text,
	"decline_note" text,
	"declined_by" uuid,
	"declined_at" timestamp with time zone,
	"fulfilment_state" text,
	"fulfilment_error" text,
	"remote_ref" jsonb,
	"connection_id" uuid,
	"options" jsonb,
	"sent_at" timestamp with time zone,
	"arrived_at" timestamp with time zone,
	"approved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "request_kind_check" CHECK ("request"."kind" in ('movie', 'show')),
	CONSTRAINT "request_provider_check" CHECK ("request"."provider" in ('tmdb', 'tvdb')),
	CONSTRAINT "request_status_check" CHECK ("request"."status" in ('asked', 'approved', 'declined')),
	CONSTRAINT "request_decline_reason_check" CHECK ("request"."decline_reason" is null or "request"."decline_reason" in ('notFound')),
	CONSTRAINT "request_fulfilment_state_check" CHECK ("request"."fulfilment_state" is null or "request"."fulfilment_state" in ('queued', 'sent', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "request_follower" (
	"request_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "request_follower_request_id_user_id_pk" PRIMARY KEY("request_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "request_season" (
	"request_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"arrived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "request_season_request_id_number_pk" PRIMARY KEY("request_id","number"),
	CONSTRAINT "request_season_number_check" CHECK ("request_season"."number" >= 0)
);
--> statement-breakpoint
CREATE TABLE "setting" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"username" text NOT NULL,
	"display_name" text,
	"role" text DEFAULT 'user' NOT NULL,
	"playback_preferences" jsonb,
	"access_override" jsonb,
	"access_override_source" text DEFAULT 'manual' NOT NULL,
	"avatar_id" text,
	"avatar_source" text DEFAULT 'provider' NOT NULL,
	"avatar_url" text,
	"show_specials" boolean DEFAULT true NOT NULL,
	"share_favorites" boolean DEFAULT false NOT NULL,
	"share_stats" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_role_check" CHECK ("user"."role" in ('admin', 'user')),
	CONSTRAINT "user_access_override_source_check" CHECK ("user"."access_override_source" in ('manual', 'provider')),
	CONSTRAINT "user_avatar_source_check" CHECK ("user"."avatar_source" in ('provider', 'upload', 'none'))
);
--> statement-breakpoint
ALTER TABLE "access_group_library" ADD CONSTRAINT "access_group_library_group_id_access_group_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."access_group"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "access_group_library" ADD CONSTRAINT "access_group_library_library_id_library_id_fk" FOREIGN KEY ("library_id") REFERENCES "public"."library"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "access_group_member" ADD CONSTRAINT "access_group_member_group_id_access_group_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."access_group"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "access_group_member" ADD CONSTRAINT "access_group_member_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invite_group" ADD CONSTRAINT "invite_group_invite_id_invite_id_fk" FOREIGN KEY ("invite_id") REFERENCES "public"."invite"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invite_group" ADD CONSTRAINT "invite_group_group_id_access_group_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."access_group"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "detached_watch_state" ADD CONSTRAINT "detached_watch_state_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "favorite" ADD CONSTRAINT "favorite_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "favorite" ADD CONSTRAINT "favorite_title_id_title_id_fk" FOREIGN KEY ("title_id") REFERENCES "public"."title"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "favorite_item" ADD CONSTRAINT "favorite_item_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "favorite_item" ADD CONSTRAINT "favorite_item_media_item_id_media_item_id_fk" FOREIGN KEY ("media_item_id") REFERENCES "public"."media_item"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "favorite_season" ADD CONSTRAINT "favorite_season_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "favorite_season" ADD CONSTRAINT "favorite_season_title_id_title_id_fk" FOREIGN KEY ("title_id") REFERENCES "public"."title"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "playback_session" ADD CONSTRAINT "playback_session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "playback_session" ADD CONSTRAINT "playback_session_media_item_id_media_item_id_fk" FOREIGN KEY ("media_item_id") REFERENCES "public"."media_item"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "playback_session" ADD CONSTRAINT "playback_session_title_id_title_id_fk" FOREIGN KEY ("title_id") REFERENCES "public"."title"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "track_pick" ADD CONSTRAINT "track_pick_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "track_pick" ADD CONSTRAINT "track_pick_media_item_id_media_item_id_fk" FOREIGN KEY ("media_item_id") REFERENCES "public"."media_item"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "watch_progress" ADD CONSTRAINT "watch_progress_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "watch_progress" ADD CONSTRAINT "watch_progress_media_item_id_media_item_id_fk" FOREIGN KEY ("media_item_id") REFERENCES "public"."media_item"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_token" ADD CONSTRAINT "api_token_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_authorization" ADD CONSTRAINT "device_authorization_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invite" ADD CONSTRAINT "invite_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oidc_account" ADD CONSTRAINT "oidc_account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "passkey" ADD CONSTRAINT "passkey_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit" ADD CONSTRAINT "credit_title_id_title_id_fk" FOREIGN KEY ("title_id") REFERENCES "public"."title"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit" ADD CONSTRAINT "credit_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "episode" ADD CONSTRAINT "episode_title_id_title_id_fk" FOREIGN KEY ("title_id") REFERENCES "public"."title"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "episode" ADD CONSTRAINT "episode_still_id_artwork_id_fk" FOREIGN KEY ("still_id") REFERENCES "public"."artwork"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_folder" ADD CONSTRAINT "library_folder_library_id_library_id_fk" FOREIGN KEY ("library_id") REFERENCES "public"."library"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person" ADD CONSTRAINT "person_photo_id_artwork_id_fk" FOREIGN KEY ("photo_id") REFERENCES "public"."artwork"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "season" ADD CONSTRAINT "season_title_id_title_id_fk" FOREIGN KEY ("title_id") REFERENCES "public"."title"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "season" ADD CONSTRAINT "season_poster_id_artwork_id_fk" FOREIGN KEY ("poster_id") REFERENCES "public"."artwork"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "title" ADD CONSTRAINT "title_library_id_library_id_fk" FOREIGN KEY ("library_id") REFERENCES "public"."library"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "title" ADD CONSTRAINT "title_poster_id_artwork_id_fk" FOREIGN KEY ("poster_id") REFERENCES "public"."artwork"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "title" ADD CONSTRAINT "title_backdrop_id_artwork_id_fk" FOREIGN KEY ("backdrop_id") REFERENCES "public"."artwork"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "title" ADD CONSTRAINT "title_logo_id_artwork_id_fk" FOREIGN KEY ("logo_id") REFERENCES "public"."artwork"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_item" ADD CONSTRAINT "media_item_library_id_library_id_fk" FOREIGN KEY ("library_id") REFERENCES "public"."library"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_item" ADD CONSTRAINT "media_item_folder_id_library_folder_id_fk" FOREIGN KEY ("folder_id") REFERENCES "public"."library_folder"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_item" ADD CONSTRAINT "media_item_title_id_title_id_fk" FOREIGN KEY ("title_id") REFERENCES "public"."title"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_segments" ADD CONSTRAINT "media_segments_media_item_id_media_item_id_fk" FOREIGN KEY ("media_item_id") REFERENCES "public"."media_item"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subtitle_file" ADD CONSTRAINT "subtitle_file_media_item_id_media_item_id_fk" FOREIGN KEY ("media_item_id") REFERENCES "public"."media_item"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trickplay" ADD CONSTRAINT "trickplay_media_item_id_media_item_id_fk" FOREIGN KEY ("media_item_id") REFERENCES "public"."media_item"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recommendation" ADD CONSTRAINT "recommendation_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recommendation" ADD CONSTRAINT "recommendation_title_id_title_id_fk" FOREIGN KEY ("title_id") REFERENCES "public"."title"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recommendation_dismissal" ADD CONSTRAINT "recommendation_dismissal_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recommendation_impression" ADD CONSTRAINT "recommendation_impression_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recommendation_run" ADD CONSTRAINT "recommendation_run_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_title_signal" ADD CONSTRAINT "user_title_signal_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_title_signal" ADD CONSTRAINT "user_title_signal_title_id_title_id_fk" FOREIGN KEY ("title_id") REFERENCES "public"."title"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fulfilment_connection_folder" ADD CONSTRAINT "fulfilment_connection_folder_connection_id_fulfilment_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."fulfilment_connection"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fulfilment_connection_folder" ADD CONSTRAINT "fulfilment_connection_folder_library_id_library_id_fk" FOREIGN KEY ("library_id") REFERENCES "public"."library"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fulfilment_rule" ADD CONSTRAINT "fulfilment_rule_connection_id_fulfilment_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."fulfilment_connection"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fulfilment_rule_user" ADD CONSTRAINT "fulfilment_rule_user_rule_id_fulfilment_rule_id_fk" FOREIGN KEY ("rule_id") REFERENCES "public"."fulfilment_rule"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fulfilment_rule_user" ADD CONSTRAINT "fulfilment_rule_user_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request" ADD CONSTRAINT "request_library_id_library_id_fk" FOREIGN KEY ("library_id") REFERENCES "public"."library"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request" ADD CONSTRAINT "request_poster_id_artwork_id_fk" FOREIGN KEY ("poster_id") REFERENCES "public"."artwork"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request" ADD CONSTRAINT "request_declined_by_user_id_fk" FOREIGN KEY ("declined_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request" ADD CONSTRAINT "request_connection_id_fulfilment_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."fulfilment_connection"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_follower" ADD CONSTRAINT "request_follower_request_id_request_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."request"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_follower" ADD CONSTRAINT "request_follower_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_season" ADD CONSTRAINT "request_season_request_id_request_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."request"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "access_group_name_lower" ON "access_group" USING btree (lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "access_group_everyone" ON "access_group" USING btree ("everyone") WHERE "access_group"."everyone";--> statement-breakpoint
CREATE INDEX "access_group_library_library_idx" ON "access_group_library" USING btree ("library_id");--> statement-breakpoint
CREATE INDEX "access_group_member_user_idx" ON "access_group_member" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "invite_group_group_idx" ON "invite_group" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "detached_watch_state_keys_idx" ON "detached_watch_state" USING gin ("keys");--> statement-breakpoint
CREATE INDEX "detached_watch_state_detached_idx" ON "detached_watch_state" USING btree ("detached_at");--> statement-breakpoint
CREATE INDEX "detached_watch_state_user_idx" ON "detached_watch_state" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "favorite_recent_idx" ON "favorite" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "favorite_title_idx" ON "favorite" USING btree ("title_id");--> statement-breakpoint
CREATE INDEX "favorite_item_recent_idx" ON "favorite_item" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "favorite_item_media_idx" ON "favorite_item" USING btree ("media_item_id");--> statement-breakpoint
CREATE INDEX "favorite_season_recent_idx" ON "favorite_season" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "favorite_season_title_idx" ON "favorite_season" USING btree ("title_id");--> statement-breakpoint
CREATE INDEX "playback_session_started_idx" ON "playback_session" USING btree ("started_at");--> statement-breakpoint
CREATE INDEX "playback_session_user_started_idx" ON "playback_session" USING btree ("user_id","started_at");--> statement-breakpoint
CREATE INDEX "playback_session_user_updated_idx" ON "playback_session" USING btree ("user_id","updated_at");--> statement-breakpoint
CREATE INDEX "playback_session_item_idx" ON "playback_session" USING btree ("media_item_id") WHERE "playback_session"."media_item_id" is not null;--> statement-breakpoint
CREATE INDEX "playback_session_title_idx" ON "playback_session" USING btree ("title_id") WHERE "playback_session"."title_id" is not null;--> statement-breakpoint
CREATE INDEX "playback_session_open_idx" ON "playback_session" USING btree ("updated_at") WHERE "playback_session"."ended_at" is null;--> statement-breakpoint
CREATE INDEX "playback_session_open_user_idx" ON "playback_session" USING btree ("user_id","updated_at") WHERE "playback_session"."ended_at" is null;--> statement-breakpoint
CREATE INDEX "track_pick_item_idx" ON "track_pick" USING btree ("media_item_id");--> statement-breakpoint
CREATE INDEX "watch_progress_recent_idx" ON "watch_progress" USING btree ("user_id","updated_at");--> statement-breakpoint
CREATE INDEX "watch_progress_item_idx" ON "watch_progress" USING btree ("media_item_id");--> statement-breakpoint
CREATE INDEX "api_token_user_idx" ON "api_token" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "auth_challenge_expires_idx" ON "auth_challenge" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "device_authorization_expires_idx" ON "device_authorization" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "device_authorization_user_idx" ON "device_authorization" USING btree ("user_id") WHERE "device_authorization"."user_id" is not null;--> statement-breakpoint
CREATE INDEX "invite_created_by_idx" ON "invite" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "invite_expires_idx" ON "invite" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "oidc_account_issuer_subject" ON "oidc_account" USING btree ("issuer","subject");--> statement-breakpoint
CREATE UNIQUE INDEX "oidc_account_user_id" ON "oidc_account" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "passkey_user_idx" ON "passkey" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "session_user_idx" ON "session" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "session_expires_idx" ON "session" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "artwork_created_idx" ON "artwork" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "credit_person_idx" ON "credit" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "episode_still_idx" ON "episode" USING btree ("still_id") WHERE "episode"."still_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "library_folder_path" ON "library_folder" USING btree ("library_id","path");--> statement-breakpoint
CREATE UNIQUE INDEX "person_provider_identity" ON "person" USING btree ("provider","provider_id") WHERE "person"."provider" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "person_name_unmatched" ON "person" USING btree (lower("name")) WHERE "person"."provider" is null;--> statement-breakpoint
CREATE INDEX "person_name_lower_idx" ON "person" USING btree (lower("name"));--> statement-breakpoint
CREATE INDEX "person_name_trgm_idx" ON "person" USING gin ("name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "person_photo_idx" ON "person" USING btree ("photo_id") WHERE "person"."photo_id" is not null;--> statement-breakpoint
CREATE INDEX "season_poster_idx" ON "season" USING btree ("poster_id") WHERE "season"."poster_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "title_library_path" ON "title" USING btree ("library_id","path");--> statement-breakpoint
CREATE INDEX "title_provider_identity_idx" ON "title" USING btree ("library_id","kind","provider","provider_id");--> statement-breakpoint
CREATE INDEX "title_external_ids_idx" ON "title" USING gin ("external_ids");--> statement-breakpoint
CREATE INDEX "title_sort_idx" ON "title" USING btree ("library_id","sort_name");--> statement-breakpoint
CREATE INDEX "title_added_idx" ON "title" USING btree ("library_id","added_at");--> statement-breakpoint
CREATE INDEX "title_genres_idx" ON "title" USING gin ("genres");--> statement-breakpoint
CREATE INDEX "title_studios_idx" ON "title" USING gin ("studios");--> statement-breakpoint
CREATE INDEX "title_year_idx" ON "title" USING btree ("library_id","year");--> statement-breakpoint
CREATE INDEX "title_rating_idx" ON "title" USING btree ("library_id","rating");--> statement-breakpoint
CREATE INDEX "title_runtime_idx" ON "title" USING btree ("library_id","runtime_minutes");--> statement-breakpoint
CREATE INDEX "title_poster_idx" ON "title" USING btree ("poster_id") WHERE "title"."poster_id" is not null;--> statement-breakpoint
CREATE INDEX "title_backdrop_idx" ON "title" USING btree ("backdrop_id") WHERE "title"."backdrop_id" is not null;--> statement-breakpoint
CREATE INDEX "title_logo_idx" ON "title" USING btree ("logo_id") WHERE "title"."logo_id" is not null;--> statement-breakpoint
CREATE INDEX "title_name_trgm_idx" ON "title" USING gin ("name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "title_original_name_trgm_idx" ON "title" USING gin ("original_name" gin_trgm_ops) WHERE "title"."original_name" is not null;--> statement-breakpoint
CREATE INDEX "title_top_level_idx" ON "title" USING btree ("library_id",split_part("path", '/', 1));--> statement-breakpoint
CREATE UNIQUE INDEX "media_item_library_path" ON "media_item" USING btree ("library_id","path");--> statement-breakpoint
CREATE INDEX "media_item_title_idx" ON "media_item" USING btree ("library_id","title");--> statement-breakpoint
CREATE INDEX "media_item_title_id_idx" ON "media_item" USING btree ("title_id","season_number","episode_number");--> statement-breakpoint
CREATE INDEX "media_item_unprobed_idx" ON "media_item" USING btree ("library_id") WHERE "media_item"."probed_at" is null;--> statement-breakpoint
CREATE INDEX "media_item_folder_idx" ON "media_item" USING btree ("folder_id");--> statement-breakpoint
CREATE INDEX "media_item_path_pattern_idx" ON "media_item" USING btree ("library_id","path" text_pattern_ops);--> statement-breakpoint
CREATE INDEX "media_item_top_level_idx" ON "media_item" USING btree ("library_id",split_part("relative_path", '/', 1));--> statement-breakpoint
CREATE INDEX "media_item_title_trgm_idx" ON "media_item" USING gin ("title" gin_trgm_ops);--> statement-breakpoint
CREATE UNIQUE INDEX "subtitle_file_item_path" ON "subtitle_file" USING btree ("media_item_id","path");--> statement-breakpoint
CREATE INDEX "recommendation_score_idx" ON "recommendation" USING btree ("user_id","score");--> statement-breakpoint
CREATE INDEX "recommendation_title_idx" ON "recommendation" USING btree ("title_id") WHERE "recommendation"."title_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "recommendation_impression_daily_idx" ON "recommendation_impression" USING btree ("user_id","kind","tmdb_id","surface","day");--> statement-breakpoint
CREATE INDEX "recommendation_impression_shown_idx" ON "recommendation_impression" USING btree ("shown_at");--> statement-breakpoint
CREATE INDEX "user_title_signal_title_idx" ON "user_title_signal" USING btree ("title_id") WHERE "user_title_signal"."title_id" is not null;--> statement-breakpoint
CREATE INDEX "user_title_signal_positive_idx" ON "user_title_signal" USING btree ("user_id") WHERE "user_title_signal"."score" > 0;--> statement-breakpoint
CREATE UNIQUE INDEX "fulfilment_default_movies" ON "fulfilment_connection" USING btree ("default_movies") WHERE "fulfilment_connection"."default_movies";--> statement-breakpoint
CREATE UNIQUE INDEX "fulfilment_default_shows" ON "fulfilment_connection" USING btree ("default_shows") WHERE "fulfilment_connection"."default_shows";--> statement-breakpoint
CREATE INDEX "fulfilment_connection_folder_library_idx" ON "fulfilment_connection_folder" USING btree ("library_id");--> statement-breakpoint
CREATE INDEX "fulfilment_rule_connection_idx" ON "fulfilment_rule" USING btree ("connection_id");--> statement-breakpoint
CREATE INDEX "fulfilment_rule_user_user_idx" ON "fulfilment_rule_user" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "provider_cache_fetched_idx" ON "provider_cache" USING btree ("fetched_at");--> statement-breakpoint
CREATE UNIQUE INDEX "request_identity" ON "request" USING btree ("library_id","provider","provider_id");--> statement-breakpoint
CREATE INDEX "request_queue_idx" ON "request" USING btree ("status","fulfilment_state");--> statement-breakpoint
CREATE INDEX "request_arrival_idx" ON "request" USING btree ("arrived_at");--> statement-breakpoint
CREATE INDEX "request_external_ids_idx" ON "request" USING gin ("external_ids");--> statement-breakpoint
CREATE INDEX "request_poster_idx" ON "request" USING btree ("poster_id") WHERE "request"."poster_id" is not null;--> statement-breakpoint
CREATE INDEX "request_declined_by_idx" ON "request" USING btree ("declined_by") WHERE "request"."declined_by" is not null;--> statement-breakpoint
CREATE INDEX "request_connection_idx" ON "request" USING btree ("connection_id") WHERE "request"."connection_id" is not null;--> statement-breakpoint
CREATE INDEX "request_follower_user_idx" ON "request_follower" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "request_season_pending_idx" ON "request_season" USING btree ("request_id") WHERE "request_season"."arrived_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "user_username_lower" ON "user" USING btree (lower("username"));--> statement-breakpoint
-- Moves updated_at on an UPDATE that leaves it as it was. One that sets
-- it keeps its value.
CREATE FUNCTION "set_updated_at"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.updated_at IS NOT DISTINCT FROM OLD.updated_at THEN
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "access_group_set_updated_at" BEFORE UPDATE ON "access_group" FOR EACH ROW EXECUTE FUNCTION "set_updated_at"();--> statement-breakpoint
CREATE TRIGGER "fulfilment_connection_set_updated_at" BEFORE UPDATE ON "fulfilment_connection" FOR EACH ROW EXECUTE FUNCTION "set_updated_at"();--> statement-breakpoint
CREATE TRIGGER "fulfilment_rule_set_updated_at" BEFORE UPDATE ON "fulfilment_rule" FOR EACH ROW EXECUTE FUNCTION "set_updated_at"();--> statement-breakpoint
CREATE TRIGGER "library_set_updated_at" BEFORE UPDATE ON "library" FOR EACH ROW EXECUTE FUNCTION "set_updated_at"();--> statement-breakpoint
CREATE TRIGGER "person_set_updated_at" BEFORE UPDATE ON "person" FOR EACH ROW EXECUTE FUNCTION "set_updated_at"();--> statement-breakpoint
CREATE TRIGGER "request_set_updated_at" BEFORE UPDATE ON "request" FOR EACH ROW EXECUTE FUNCTION "set_updated_at"();--> statement-breakpoint
CREATE TRIGGER "setting_set_updated_at" BEFORE UPDATE ON "setting" FOR EACH ROW EXECUTE FUNCTION "set_updated_at"();--> statement-breakpoint
CREATE TRIGGER "user_set_updated_at" BEFORE UPDATE ON "user" FOR EACH ROW EXECUTE FUNCTION "set_updated_at"();--> statement-breakpoint
CREATE TRIGGER "user_title_signal_set_updated_at" BEFORE UPDATE ON "user_title_signal" FOR EACH ROW EXECUTE FUNCTION "set_updated_at"();--> statement-breakpoint
-- The built-in group every account starts in.
INSERT INTO "access_group" ("name", "everyone", "all_libraries", "downloads", "api_tokens") VALUES ('Everyone', true, true, true, true);
