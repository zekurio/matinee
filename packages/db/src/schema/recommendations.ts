import { TITLE_KINDS, type TitleKind } from "@matinee/contracts"
import { sql } from "drizzle-orm"
import {
  check,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  uuid,
} from "drizzle-orm/pg-core"

import { createdAt, instant, inValues } from "./columns"
import { title } from "./library"
import { profile } from "./users"

/*
 * Recommendations. Every row keys a title by its kind and TMDB id, not
 * by a library title, so titles on the server and titles to ask for share
 * one space, and a title keeps its signals when a library loses it.
 *
 *   watch time ─▶ profile_title_signal ─┐
 *   TMDB ───────▶ title_features ────────┼─▶ scoring job ─▶ recommendation
 *   "not interested" ─▶ recommendation_dismissal ─┘
 */

/** A person a title credits, as recommendations weigh them. */
export type FeaturePerson = {
  /** TMDB's person id. */
  id: string
  name: string
  role: "director" | "writer" | "creator" | "actor"
}

/** A title's age rating in one country, as TMDB lists it. */
export type FeatureRating = {
  /** ISO 3166-1, like US or DE. */
  country: string
  rating: string
}

/** What a title is about at TMDB, for scoring what's like it. */
export const titleFeatures = pgTable(
  "title_features",
  {
    kind: text().$type<TitleKind>().notNull(),
    tmdbId: text().notNull(),
    genreIds: jsonb().$type<number[]>().notNull().default([]),
    keywordIds: jsonb().$type<number[]>().notNull().default([]),
    /** Directors, writers, creators, then the top of the cast in billing order. */
    people: jsonb().$type<FeaturePerson[]>().notNull().default([]),
    companyIds: jsonb().$type<number[]>().notNull().default([]),
    /** ISO 639-1, as TMDB gives it. */
    originalLanguage: text(),
    year: integer(),
    /** A film's runtime, or a show's episodes', in minutes. */
    runtimeMinutes: integer(),
    /**
     * Its age rating in each country TMDB has one for. Null for features
     * fetched before ratings were, which are fetched again.
     */
    ratings: jsonb().$type<FeatureRating[]>(),
    /** TMDB's user score, 0 to 10, and how many voted. */
    rating: doublePrecision(),
    votes: integer().notNull().default(0),
    popularity: doublePrecision().notNull().default(0),
    fetchedAt: instant().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.kind, t.tmdbId] }),
    check("title_features_kind_check", inValues(t.kind, TITLE_KINDS)),
    check(
      "title_features_bounds_check",
      sql`(${t.rating} is null or (${t.rating} >= 0 and ${t.rating} <= 10)) and ${t.votes} >= 0 and ${t.popularity} >= 0 and (${t.runtimeMinutes} is null or ${t.runtimeMinutes} >= 0)`,
    ),
  ],
)

/**
 * How much a user likes a title, from their watch time, finished plays,
 * rewatches and favorites, fading with time. Abandoned titles score
 * below zero. Rebuilt by the scoring job from `playback_session`, for
 * the titles still in a library. A row whose title has gone stays as it
 * was and fades on, so a title watched and then deleted still counts
 * toward the viewer's taste and isn't recommended to them again.
 */
export const profileTitleSignal = pgTable(
  "profile_title_signal",
  {
    profileId: uuid()
      .notNull()
      .references(() => profile.id, { onDelete: "cascade" }),
    kind: text().$type<TitleKind>().notNull(),
    tmdbId: text().notNull(),
    /** The library title the latest play was of, if it's still there. */
    titleId: uuid().references(() => title.id, { onDelete: "set null" }),
    /**
     * Its name in that library, for "Because you watched" once the title
     * has gone. Null for a row whose title went before names were kept.
     */
    name: text(),
    score: doublePrecision().notNull(),
    watchedSeconds: doublePrecision().notNull().default(0),
    /** Sittings, finished or not, marked ones included. */
    plays: integer().notNull().default(0),
    /** Files finished, counting each rewatch. */
    completions: integer().notNull().default(0),
    lastWatchedAt: instant(),
    /** Decay reference clock; managed by the scoring job, never by an `updated_at` trigger. */
    scoredAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.profileId, t.kind, t.tmdbId] }),
    index("profile_title_signal_title_idx")
      .on(t.titleId)
      .where(sql`${t.titleId} is not null`),
    // Scoring reads the other profiles' titles they like.
    index("profile_title_signal_positive_idx")
      .on(t.profileId)
      .where(sql`${t.score} > 0`),
    check("profile_title_signal_kind_check", inValues(t.kind, TITLE_KINDS)),
    check(
      "profile_title_signal_counts_check",
      sql`${t.watchedSeconds} >= 0 and ${t.plays} >= 0 and ${t.completions} >= 0`,
    ),
  ],
)

/** Why a recommendation is there, as the scoring job stored it. */
export type StoredReason =
  | {
      kind: "watched"
      /** The title it's like, which the user watched. */
      seed: { kind: TitleKind; tmdbId: string; name: string }
    }
  | { kind: "person"; personId: string; name: string }
  | { kind: "taste" }

/**
 * A title recommended to a user, best first. One on the server carries
 * its library title; the rest are titles to ask for, with what a catalog
 * card shows, so Discover reads them without asking TMDB.
 */
export const recommendation = pgTable(
  "recommendation",
  {
    profileId: uuid()
      .notNull()
      .references(() => profile.id, { onDelete: "cascade" }),
    kind: text().$type<TitleKind>().notNull(),
    tmdbId: text().notNull(),
    /** A library title the user could see when it was worked out. */
    titleId: uuid().references(() => title.id, { onDelete: "set null" }),
    score: doublePrecision().notNull(),
    reason: jsonb().$type<StoredReason>().notNull(),
    name: text().notNull(),
    year: integer(),
    /** The provider's poster URL, saved to `artwork` when a page shows it. */
    poster: text(),
    releaseDate: date({ mode: "string" }),
    /** What worked it out, like `profile-v1`, to tell versions apart. */
    algorithm: text().notNull(),
    computedAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.profileId, t.kind, t.tmdbId] }),
    index("recommendation_score_idx").on(t.profileId, t.score),
    index("recommendation_title_idx")
      .on(t.titleId)
      .where(sql`${t.titleId} is not null`),
    check("recommendation_kind_check", inValues(t.kind, TITLE_KINDS)),
  ],
)

/** A title a user marked "Not interested". */
export const recommendationDismissal = pgTable(
  "recommendation_dismissal",
  {
    profileId: uuid()
      .notNull()
      .references(() => profile.id, { onDelete: "cascade" }),
    kind: text().$type<TitleKind>().notNull(),
    tmdbId: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.profileId, t.kind, t.tmdbId] }),
    check("recommendation_dismissal_kind_check", inValues(t.kind, TITLE_KINDS)),
  ],
)

/** When each user's recommendations were last worked out, and from what. */
export const recommendationRun = pgTable("recommendation_run", {
  profileId: uuid()
    .primaryKey()
    .references(() => profile.id, { onDelete: "cascade" }),
  /** The newest watch the run saw, to tell when there's more since. */
  signalsAt: instant(),
  algorithm: text().notNull(),
  computedAt: instant().notNull(),
})

export type TitleFeaturesRow = typeof titleFeatures.$inferSelect
export type ProfileTitleSignalRow = typeof profileTitleSignal.$inferSelect
export type RecommendationRow = typeof recommendation.$inferSelect
