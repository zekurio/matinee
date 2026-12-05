import {
  type CatalogRef,
  FULFILMENT_STATES,
  type FulfilmentState,
  type FulfilmentValues,
  METADATA_PROVIDERS,
  REQUEST_STATUSES,
  type RemoteRef,
  type RequestStatus,
  TITLE_KINDS,
} from "@matinee/contracts"
import { sql } from "drizzle-orm"
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core"

import { createdAt, inValues, instant, nullableInValues } from "./columns"
import { artworkRef, library } from "./library"
import { profile, user } from "./users"

export const fulfilmentConnection = pgTable(
  "fulfilment_connection",
  {
    id: uuid().primaryKey().defaultRandom(),
    name: text().notNull(),
    slug: text().notNull(),
    source: text().notNull(),
    /**
     * How to reach it and how it behaves, parsed by its source's schema.
     * Never returned without redaction.
     */
    settings: jsonb().$type<FulfilmentValues>().notNull().default({}),
    /**
     * What a request is sent with, like the quality and the folder,
     * parsed by its source's schema. Override rules change them per title.
     */
    options: jsonb().$type<FulfilmentValues>().notNull().default({}),
    /** Requests for films go through it. At most one connection is. */
    defaultMovies: boolean().notNull().default(false),
    /** Requests for shows go through it. At most one connection is. */
    defaultShows: boolean().notNull().default(false),
    /** Saved plaintext secret overrides MATINEE_CONNECTION_<SLUG>_API_KEY. */
    apiKey: text(),
    createdAt: createdAt(),
    updatedAt: createdAt(),
  },
  (t) => [
    unique("fulfilment_connection_slug_unique").on(t.slug),
    uniqueIndex("fulfilment_connection_default_movies_uidx")
      .on(t.defaultMovies)
      .where(sql`${t.defaultMovies}`),
    uniqueIndex("fulfilment_connection_default_shows_uidx")
      .on(t.defaultShows)
      .where(sql`${t.defaultShows}`),
  ],
)

/**
 * The library a connection's folder lands in, picked by an admin because
 * no library's folder holds it, as when the download manager runs in a
 * container and sees it under another path.
 */
export const fulfilmentConnectionFolder = pgTable(
  "fulfilment_connection_folder",
  {
    connectionId: uuid().notNull(),
    /** The folder as the connection names it. */
    folder: text().notNull(),
    libraryId: uuid()
      .notNull()
      .references(() => library.id, { onDelete: "cascade" }),
  },
  (t) => [
    primaryKey({ columns: [t.connectionId, t.folder] }),
    foreignKey({
      name: "fulfilment_connection_folder_connection_fk",
      columns: [t.connectionId],
      foreignColumns: [fulfilmentConnection.id],
    }).onDelete("cascade"),
    index("fulfilment_connection_folder_library_idx").on(t.libraryId),
  ],
)

/**
 * An override rule of a connection: when a title matches its conditions,
 * it is sent with the rule's settings instead of the connection's. A
 * condition left empty matches anything, but at least one is set.
 */
export const fulfilmentRule = pgTable(
  "fulfilment_rule",
  {
    id: uuid().primaryKey().defaultRandom(),
    connectionId: uuid()
      .notNull()
      .references(() => fulfilmentConnection.id, { onDelete: "cascade" }),
    /** Its place among the connection's rules. The first wins a tie. */
    position: integer().notNull().default(0),
    /**
     * It applies only to requests of the accounts in
     * `fulfilmentRuleUser`. Without, it applies to anyone's.
     */
    matchUsers: boolean().notNull().default(false),
    /** TMDB genre ids. */
    genres: jsonb().$type<number[]>().notNull().default([]),
    /** ISO 639-1 codes of the language a title was made in. */
    languages: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** TMDB keywords, with their names for showing the rule. */
    keywords: jsonb()
      .$type<{ id: number; name: string }[]>()
      .notNull()
      .default([]),
    /** The options it changes, parsed by the connection's source. */
    settings: jsonb().$type<FulfilmentValues>().notNull().default({}),
    createdAt: createdAt(),
    updatedAt: createdAt(),
  },
  (t) => [
    index("fulfilment_rule_connection_idx").on(t.connectionId),
    check("fulfilment_rule_position_check", sql`${t.position} >= 0`),
  ],
)

/** An account whose requests a rule with `matchUsers` applies to. */
export const fulfilmentRuleUser = pgTable(
  "fulfilment_rule_user",
  {
    ruleId: uuid()
      .notNull()
      .references(() => fulfilmentRule.id, { onDelete: "cascade" }),
    userId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [
    primaryKey({ columns: [t.ruleId, t.userId] }),
    index("fulfilment_rule_user_user_idx").on(t.userId),
  ],
)

export const request = pgTable(
  "request",
  {
    id: uuid().primaryKey().defaultRandom(),
    libraryId: uuid()
      .notNull()
      .references(() => library.id, { onDelete: "cascade" }),
    kind: text().$type<CatalogRef["kind"]>().notNull(),
    provider: text().$type<CatalogRef["provider"]>().notNull(),
    providerId: text().notNull(),
    externalIds: jsonb().$type<Record<string, string>>().notNull().default({}),
    /** Small provider snapshot. Poster uses the same artwork storage as identify candidates. */
    name: text().notNull(),
    year: integer(),
    posterId: artworkRef(),
    status: text().$type<RequestStatus>().notNull().default("asked"),
    /**
     * "notFound" when an admin gave up on it for want of a copy, so a
     * file that turns up anyway still counts as arrived; null for any
     * other decline.
     */
    declineReason: text().$type<"notFound">(),
    /** The reason the admin typed, if any. */
    declineNote: text(),
    declinedBy: uuid().references(() => user.id, { onDelete: "set null" }),
    declinedAt: instant(),
    fulfilmentState: text().$type<FulfilmentState>(),
    fulfilmentError: text(),
    /** Adapter-owned reference to what the connection made of it. */
    remoteRef: jsonb().$type<RemoteRef>(),
    /**
     * The connection it is sent through, and the options it is sent with,
     * worked out when it was requested or moved, so a later change to the
     * connection or its rules doesn't send it somewhere else.
     */
    connectionId: uuid().references(() => fulfilmentConnection.id, {
      onDelete: "set null",
    }),
    options: jsonb().$type<FulfilmentValues>(),
    sentAt: instant(),
    /** Release or air date, YYYY-MM-DD, from the provider or connection. */
    releaseDate: date({ mode: "string" }),
    /** Whether the connection or provider reports this title is not out yet. */
    waitingForRelease: boolean().notNull().default(false),
    /** When the film first arrived. Never read as availability. */
    arrivedAt: instant(),
    approvedAt: instant(),
    createdAt: createdAt(),
    updatedAt: createdAt(),
  },
  (t) => [
    uniqueIndex("request_identity_uidx").on(
      t.libraryId,
      t.kind,
      t.provider,
      t.providerId,
    ),
    index("request_queue_idx").on(t.status, t.fulfilmentState),
    index("request_arrival_idx").on(t.arrivedAt),
    index("request_external_ids_idx").using("gin", t.externalIds),
    // Deleting what a request points at finds it by these.
    index("request_poster_idx")
      .on(t.posterId)
      .where(sql`${t.posterId} is not null`),
    index("request_declined_by_idx")
      .on(t.declinedBy)
      .where(sql`${t.declinedBy} is not null`),
    index("request_connection_idx")
      .on(t.connectionId)
      .where(sql`${t.connectionId} is not null`),
    check("request_kind_check", inValues(t.kind, TITLE_KINDS)),
    check("request_provider_check", inValues(t.provider, METADATA_PROVIDERS)),
    check("request_status_check", inValues(t.status, REQUEST_STATUSES)),
    check(
      "request_decline_reason_check",
      nullableInValues(t.declineReason, ["notFound"]),
    ),
    check(
      "request_declined_pair_check",
      sql`(${t.status} = 'declined' and ${t.declinedAt} is not null) or (${t.status} <> 'declined' and ${t.declinedAt} is null and ${t.declineReason} is null and ${t.declineNote} is null and ${t.declinedBy} is null)`,
    ),
    check(
      "request_fulfilment_state_check",
      nullableInValues(t.fulfilmentState, FULFILMENT_STATES),
    ),
  ],
)

export const requestSeason = pgTable(
  "request_season",
  {
    requestId: uuid()
      .notNull()
      .references(() => request.id, { onDelete: "cascade" }),
    number: integer().notNull(),
    /** First or next air date, YYYY-MM-DD, from the provider or connection. */
    releaseDate: date({ mode: "string" }),
    /** Whether this season is still waiting for its release or air date. */
    waitingForRelease: boolean().notNull().default(false),
    /** First playable episode noticed in this season, not cached availability. */
    arrivedAt: instant(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.requestId, t.number] }),
    index("request_season_pending_idx")
      .on(t.requestId)
      .where(sql`${t.arrivedAt} is null`),
    check("request_season_number_check", sql`${t.number} >= 0`),
  ],
)

/**
 * A profile that asked for a request. `userId` is its account, which the
 * account's request limit counts across all its profiles.
 */
export const requestFollower = pgTable(
  "request_follower",
  {
    requestId: uuid()
      .notNull()
      .references(() => request.id, { onDelete: "cascade" }),
    userId: uuid().notNull(),
    profileId: uuid().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.requestId, t.profileId] }),
    foreignKey({
      name: "request_follower_profile_user_fk",
      columns: [t.profileId, t.userId],
      foreignColumns: [profile.id, profile.userId],
    }).onDelete("cascade"),
    index("request_follower_user_idx").on(t.userId, t.createdAt),
    index("request_follower_profile_idx").on(t.profileId, t.createdAt),
  ],
)

export const providerCache = pgTable(
  "provider_cache",
  {
    /** Includes provider, language, operation and all arguments. */
    key: text().primaryKey(),
    body: jsonb().notNull(),
    fetchedAt: createdAt(),
  },
  // Sweeping stale entries goes by age.
  (t) => [index("provider_cache_fetched_idx").on(t.fetchedAt)],
)

export type FulfilmentConnectionFolderRow =
  typeof fulfilmentConnectionFolder.$inferSelect
export type FulfilmentRuleUserRow = typeof fulfilmentRuleUser.$inferSelect
