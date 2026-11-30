import {
  CREDIT_KINDS,
  type CreditKind,
  EPISODE_ORDERS,
  type EpisodeLockableField,
  type EpisodeOrder,
  LIBRARY_KINDS,
  type LibraryKind,
  METADATA_PROVIDERS,
  type MetadataProviderId,
  type SeasonLockableField,
  TITLE_KINDS,
  TITLE_STATUSES,
  type TitleKind,
  type TitleLockableField,
  type TitleStatus,
} from "@matinee/contracts"
import { sql } from "drizzle-orm"
import {
  boolean,
  check,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core"

import { createdAt, inValues, nullableInValues } from "./columns"

export const library = pgTable(
  "library",
  {
    id: uuid().primaryKey().defaultRandom(),
    name: text().notNull(),
    kind: text().$type<LibraryKind>().notNull(),
    /** Null means titles keep the names read from folders and files. */
    metadataProvider: text().$type<MetadataProviderId>(),
    metadataLanguage: text().notNull().default("en-US"),
    /** Optional ISO 3166-1 alpha-2 country for displayed age ratings. Null derives from `metadataLanguage`. */
    ratingCountry: text(),
    lastScannedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: createdAt(),
  },
  (t) => [
    check("library_kind_check", inValues(t.kind, LIBRARY_KINDS)),
    check(
      "library_metadata_provider_check",
      nullableInValues(t.metadataProvider, METADATA_PROVIDERS),
    ),
    check(
      "library_rating_country_check",
      sql`${t.ratingCountry} is null or ${t.ratingCountry} ~ '^[A-Z]{2}$'`,
    ),
  ],
)

export const libraryFolder = pgTable(
  "library_folder",
  {
    id: uuid().primaryKey().defaultRandom(),
    libraryId: uuid()
      .notNull()
      .references(() => library.id, { onDelete: "cascade" }),
    path: text().notNull(),
    position: integer().notNull().default(0),
  },
  (t) => [
    uniqueIndex("library_folder_path").on(t.libraryId, t.path),
    check("library_folder_position_check", sql`${t.position} >= 0`),
  ],
)

/**
 * A remote image a provider pointed at, or one an admin uploaded. The id
 * is derived from the URL, so the same image is stored once, and clients
 * can only make the server fetch URLs a provider gave it.
 */
export const artwork = pgTable(
  "artwork",
  {
    /**
     * First 32 hex characters of the URL's SHA-256, or of the bytes' for an
     * upload.
     */
    id: text().primaryKey(),
    /** Null for an upload, whose only copy is on disk. */
    url: text(),
    /**
     * A BlurHash of the image, for clients to show while it loads. Null
     * until the server has downloaded and read it.
     */
    blurhash: text(),
    /** Width over height, set with `blurhash`. */
    aspectRatio: doublePrecision(),
    /**
     * The catalog showed it: a provider's image for a title or person anyone
     * signed in may browse. Other artwork is served only to viewers who see
     * a library row that uses it, so a provider URL's hash can't be used to
     * find out what a library they can't open holds.
     */
    catalog: boolean().notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    // Sweeping unused artwork goes by age.
    index("artwork_created_idx").on(t.createdAt),
    check(
      "artwork_aspect_ratio_check",
      sql`${t.aspectRatio} is null or ${t.aspectRatio} > 0`,
    ),
  ],
)

export const artworkRef = () =>
  text().references(() => artwork.id, { onDelete: "set null" })

export type ExternalIds = Record<string, string>
export type ContentRatings = Record<string, string>

/** A trailer the metadata provider lists, by its YouTube video id. */
export type YouTubeTrailer = {
  key: string
  name: string | null
  /** BCP 47. Null when it has no spoken language or the provider doesn't say. */
  language: string | null
}

/**
 * A movie or show, grouping one or more files. The scanner creates
 * it from folder and file names; a metadata refresh fills in the rest.
 */
export const title = pgTable(
  "title",
  {
    id: uuid().primaryKey().defaultRandom(),
    libraryId: uuid()
      .notNull()
      .references(() => library.id, { onDelete: "cascade" }),
    kind: text().$type<TitleKind>().notNull(),
    /** Folder or file below the library folders that forms the title. */
    path: text().notNull(),
    name: text().notNull(),
    /** Lowercase name without a leading article, for sorting. */
    sortName: text().notNull(),
    originalName: text(),
    /** BCP 47 tag of the language it was made in, from the provider. */
    originalLanguage: text(),
    year: integer(),
    overview: text(),
    tagline: text(),
    genres: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    rating: doublePrecision(),
    contentRating: text(),
    /** Age certifications by ISO 3166-1 alpha-2 country code (e.g. `{ DE: "16", US: "TV-MA" }`). */
    contentRatings: jsonb().$type<ContentRatings>().notNull().default({}),
    releaseDate: date({ mode: "string" }),
    status: text().$type<TitleStatus>(),
    /** Show episode display order (`aired`, `dvd`, `absolute`). Null means `aired`. */
    episodeOrder: text().$type<EpisodeOrder>(),
    runtimeMinutes: integer(),
    /** Production companies, in the provider's order. */
    studios: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** Custom user and admin tags, separate from provider genres. */
    tags: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    posterId: artworkRef(),
    backdropId: artworkRef(),
    logoId: artworkRef(),
    /**
     * The fields an admin set by hand, which a refresh leaves alone. An
     * image here with a null id was removed on purpose.
     */
    lockedFields: text()
      .array()
      .$type<TitleLockableField[]>()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** Provider of the last refresh. Null if the library has none. */
    provider: text().$type<MetadataProviderId>(),
    /** The match at that provider. Null when nothing matched. */
    providerId: text(),
    /** Ids from the folder name and the provider, by site. */
    externalIds: jsonb().$type<ExternalIds>().notNull().default({}),
    /** Best first: the library's metadata language, English, then none. */
    trailers: jsonb().$type<YouTubeTrailer[]>().notNull().default([]),
    /** When the newest file arrived. */
    addedAt: createdAt(),
    refreshedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("title_library_path").on(t.libraryId, t.path),
    index("title_provider_identity_idx").on(
      t.libraryId,
      t.kind,
      t.provider,
      t.providerId,
    ),
    index("title_external_ids_idx").using("gin", t.externalIds),
    index("title_sort_idx").on(t.libraryId, t.sortName),
    index("title_added_idx").on(t.libraryId, t.addedAt),
    // Genre, studio, and custom tag pages and filters ask for titles that contain one.
    index("title_genres_idx").using("gin", t.genres),
    index("title_studios_idx").using("gin", t.studios),
    index("title_tags_idx").using("gin", t.tags),
    // The year, score, and runtime filters and sorts, in a library or
    // across them.
    index("title_year_idx").on(t.libraryId, t.year),
    index("title_rating_idx").on(t.libraryId, t.rating),
    index("title_runtime_idx").on(t.libraryId, t.runtimeMinutes),
    // Serving an image checks who may see the rows that use it.
    index("title_poster_idx")
      .on(t.posterId)
      .where(sql`${t.posterId} is not null`),
    index("title_backdrop_idx")
      .on(t.backdropId)
      .where(sql`${t.backdropId} is not null`),
    index("title_logo_idx")
      .on(t.logoId)
      .where(sql`${t.logoId} is not null`),
    // Search matches names by trigrams.
    index("title_name_trgm_idx").using("gin", t.name.op("gin_trgm_ops")),
    index("title_original_name_trgm_idx")
      .using("gin", t.originalName.op("gin_trgm_ops"))
      .where(sql`${t.originalName} is not null`),
    // A scan groups titles by the top folder of their path.
    index("title_top_level_idx").on(
      t.libraryId,
      sql`split_part(${t.path}, '/', 1)`,
    ),
    check("title_kind_check", inValues(t.kind, TITLE_KINDS)),
    check("title_status_check", nullableInValues(t.status, TITLE_STATUSES)),
    check(
      "title_episode_order_check",
      nullableInValues(t.episodeOrder, EPISODE_ORDERS),
    ),
    // Not paired with `providerId`: a title the provider found no match
    // for keeps the provider with a null id.
    check(
      "title_provider_check",
      nullableInValues(t.provider, METADATA_PROVIDERS),
    ),
    check(
      "title_rating_check",
      sql`${t.rating} is null or (${t.rating} >= 0 and ${t.rating} <= 10)`,
    ),
    check(
      "title_runtime_check",
      sql`${t.runtimeMinutes} is null or ${t.runtimeMinutes} >= 0`,
    ),
  ],
)

export const season = pgTable(
  "season",
  {
    titleId: uuid()
      .notNull()
      .references(() => title.id, { onDelete: "cascade" }),
    number: integer().notNull(),
    overview: text(),
    /** Community rating out of 10, as the title's. */
    rating: doublePrecision(),
    posterId: artworkRef(),
    /** The fields an admin set by hand, which a refresh leaves alone. */
    lockedFields: text()
      .array()
      .$type<SeasonLockableField[]>()
      .notNull()
      .default(sql`'{}'::text[]`),
  },
  (t) => [
    primaryKey({ columns: [t.titleId, t.number] }),
    index("season_poster_idx")
      .on(t.posterId)
      .where(sql`${t.posterId} is not null`),
    check("season_number_check", sql`${t.number} >= 0`),
    check(
      "season_rating_check",
      sql`${t.rating} is null or (${t.rating} >= 0 and ${t.rating} <= 10)`,
    ),
  ],
)

/** Every episode the provider lists, whether or not a file exists. */
export const episode = pgTable(
  "episode",
  {
    titleId: uuid()
      .notNull()
      .references(() => title.id, { onDelete: "cascade" }),
    seasonNumber: integer().notNull(),
    episodeNumber: integer().notNull(),
    name: text(),
    overview: text(),
    airDate: date({ mode: "string" }),
    runtimeMinutes: integer(),
    /** Community rating out of 10, as the title's. */
    rating: doublePrecision(),
    stillId: artworkRef(),
    /** The fields an admin set by hand, which a refresh leaves alone. */
    lockedFields: text()
      .array()
      .$type<EpisodeLockableField[]>()
      .notNull()
      .default(sql`'{}'::text[]`),
  },
  (t) => [
    primaryKey({ columns: [t.titleId, t.seasonNumber, t.episodeNumber] }),
    index("episode_still_idx")
      .on(t.stillId)
      .where(sql`${t.stillId} is not null`),
    check("episode_season_number_check", sql`${t.seasonNumber} >= 0`),
    check("episode_number_check", sql`${t.episodeNumber} >= 0`),
    check(
      "episode_runtime_check",
      sql`${t.runtimeMinutes} is null or ${t.runtimeMinutes} >= 0`,
    ),
    check(
      "episode_rating_check",
      sql`${t.rating} is null or (${t.rating} >= 0 and ${t.rating} <= 10)`,
    ),
  ],
)

/**
 * Someone in the cast or crew of a title. One the provider knows is kept
 * once by its id there, and shared across libraries; one it doesn't, by
 * name.
 */
export const person = pgTable(
  "person",
  {
    id: uuid().primaryKey().defaultRandom(),
    /** The provider that knows the person. Null with `providerId`. */
    provider: text().$type<MetadataProviderId>(),
    /** The person's id at that provider. */
    providerId: text(),
    name: text().notNull(),
    photoId: artworkRef(),
    createdAt: createdAt(),
    updatedAt: createdAt(),
  },
  (t) => [
    uniqueIndex("person_provider_identity")
      .on(t.provider, t.providerId)
      .where(sql`${t.provider} is not null`),
    uniqueIndex("person_name_unmatched")
      .on(sql`lower(${t.name})`)
      .where(sql`${t.provider} is null`),
    index("person_name_lower_idx").on(sql`lower(${t.name})`),
    // Search matches names by trigrams.
    index("person_name_trgm_idx").using("gin", t.name.op("gin_trgm_ops")),
    index("person_photo_idx")
      .on(t.photoId)
      .where(sql`${t.photoId} is not null`),
    check(
      "person_provider_check",
      nullableInValues(t.provider, METADATA_PROVIDERS),
    ),
    check(
      "person_provider_pair_check",
      sql`(${t.provider} is null) = (${t.providerId} is null)`,
    ),
  ],
)

/**
 * The cast and crew the provider lists for a title. A refresh replaces
 * them all, like episodes.
 */
export const credit = pgTable(
  "credit",
  {
    titleId: uuid()
      .notNull()
      .references(() => title.id, { onDelete: "cascade" }),
    /** Billing order: cast first, then crew. */
    position: integer().notNull(),
    personId: uuid()
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    kind: text().$type<CreditKind>().notNull(),
    /** The character, or the crew member's jobs. */
    role: text(),
  },
  (t) => [
    primaryKey({ columns: [t.titleId, t.position] }),
    // A person's page finds their credits.
    index("credit_person_idx").on(t.personId),
    check("credit_kind_check", inValues(t.kind, CREDIT_KINDS)),
    check("credit_position_check", sql`${t.position} >= 0`),
  ],
)

export type LibraryRow = typeof library.$inferSelect
export type TitleRow = typeof title.$inferSelect
export type SeasonRow = typeof season.$inferSelect
export type EpisodeRow = typeof episode.$inferSelect
export type PersonRow = typeof person.$inferSelect
export type CreditRow = typeof credit.$inferSelect
