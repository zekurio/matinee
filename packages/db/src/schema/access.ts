import {
  ACCESS_SOURCES,
  type AccessSource,
  type ManagedAccess,
  MIN_BITRATE_LIMIT,
  type ParentalPolicy,
  REQUEST_MODES,
  type RequestLimit,
  type RequestMode,
} from "@matinee/contracts"
import { sql } from "drizzle-orm"
import {
  jsonb,
  boolean,
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core"

import { invite } from "./auth"
import { createdAt, inValues } from "./columns"
import { library } from "./library"
import { user } from "./users"

/**
 * What its members may open, how the server streams to them, and what
 * else they may do, as capabilities; see `access.ts` in the contracts. An account gets the most
 * generous of its groups.
 */
export const accessGroup = pgTable(
  "access_group",
  {
    id: uuid().primaryKey().defaultRandom(),
    name: text().notNull(),
    /**
     * The group every account is in, without a membership row. The
     * migration that adds groups makes the one row that has it.
     */
    everyone: boolean().notNull().default(false),
    /** The OIDC provider's groups whose members are in this one. */
    providerGroups: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** Every library, also ones added later. Else `accessGroupLibrary`. */
    allLibraries: boolean().notNull().default(false),
    /** Bits per second. Null for no limit. */
    maxBitrate: integer(),
    transcode: boolean().notNull().default(true),
    downloads: boolean().notNull().default(false),
    requests: text().$type<RequestMode>().notNull().default("off"),
    /** Titles per days. Null for no limit. Readers parse the JSON. */
    requestLimit: jsonb().$type<RequestLimit>(),
    /** Null for no limit. */
    maxStreams: integer(),
    apiTokens: boolean().notNull().default(false),
    /** Viewing profiles an account may add besides its primary one. */
    maxProfiles: integer().notNull().default(0),
    /** Server-enforced parental controls; null for unrestricted. Readers parse the JSON. */
    parental: jsonb().$type<ParentalPolicy | null>(),
    /**
     * The level in each part of running the server, as `ManagedAccess`.
     * An area left out is `none`. Readers parse the JSON.
     */
    manages: jsonb().$type<Partial<ManagedAccess>>().notNull().default({}),
    createdAt: createdAt(),
    updatedAt: createdAt(),
  },
  (t) => [
    uniqueIndex("access_group_name_lower_uidx").on(sql`lower(${t.name})`),
    uniqueIndex("access_group_everyone_uidx")
      .on(t.everyone)
      .where(sql`${t.everyone}`),
    check("access_group_requests_check", inValues(t.requests, REQUEST_MODES)),
    check(
      "access_group_limits_check",
      sql`(${t.maxBitrate} is null or ${t.maxBitrate} >= ${sql.raw(String(MIN_BITRATE_LIMIT))}) and (${t.maxStreams} is null or ${t.maxStreams} > 0)`,
    ),
    check("access_group_max_profiles_check", sql`${t.maxProfiles} >= 0`),
  ],
)

export const accessGroupLibrary = pgTable(
  "access_group_library",
  {
    groupId: uuid()
      .notNull()
      .references(() => accessGroup.id, { onDelete: "cascade" }),
    libraryId: uuid()
      .notNull()
      .references(() => library.id, { onDelete: "cascade" }),
  },
  (t) => [
    primaryKey({ columns: [t.groupId, t.libraryId] }),
    index("access_group_library_library_idx").on(t.libraryId),
  ],
)

/**
 * An account in a group. One an admin and the provider both put there has
 * a row for each, so a sync of the provider's groups leaves the admin's
 * choice alone.
 */
export const accessGroupMember = pgTable(
  "access_group_member",
  {
    groupId: uuid()
      .notNull()
      .references(() => accessGroup.id, { onDelete: "cascade" }),
    userId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    source: text().$type<AccessSource>().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.groupId, t.userId, t.source] }),
    index("access_group_member_user_idx").on(t.userId),
    check(
      "access_group_member_source_check",
      inValues(t.source, ACCESS_SOURCES),
    ),
  ],
)

/** The groups an invite's account starts in. */
export const inviteGroup = pgTable(
  "invite_group",
  {
    inviteId: uuid()
      .notNull()
      .references(() => invite.id, { onDelete: "cascade" }),
    groupId: uuid()
      .notNull()
      .references(() => accessGroup.id, { onDelete: "cascade" }),
  },
  (t) => [
    primaryKey({ columns: [t.inviteId, t.groupId] }),
    index("invite_group_group_idx").on(t.groupId),
  ],
)

export type AccessGroupRow = typeof accessGroup.$inferSelect
