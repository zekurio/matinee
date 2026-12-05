import {
  ACCESS_SOURCES,
  type AccessOverride,
  type AccessSource,
  AVATAR_SOURCES,
  type AvatarSource,
  type PlaybackPreferences,
  type ProfileLimits,
  USER_ROLES,
  type UserRole,
} from "@matinee/contracts"
import { sql } from "drizzle-orm"
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core"

import { createdAt, instant, inValues } from "./columns"

export const user = pgTable(
  "user",
  {
    id: uuid().primaryKey().defaultRandom(),
    username: text().notNull(),
    /** PHC-encoded Argon2id hash for local password sign-in. Null if unset. */
    passwordHash: text(),
    role: text().$type<UserRole>().notNull().default("user"),
    /** When an admin disabled the account. Null while active. */
    disabledAt: instant(),
    /** Optional automatic expiration timestamp. Null never expires. */
    expiresAt: instant(),
    /**
     * What's set on the account over its access groups; readers parse it.
     * Null follows the groups.
     */
    accessOverride: jsonb().$type<AccessOverride>(),
    /** `provider` when the OIDC policy claim set `accessOverride`. */
    accessOverrideSource: text()
      .$type<AccessSource>()
      .notNull()
      .default("manual"),
    /** Others see the user's favorites on their profile. */
    shareFavorites: boolean().notNull().default(false),
    /** Others see the user's watch statistics on their profile. */
    shareStats: boolean().notNull().default(false),
    createdAt: createdAt(),
    updatedAt: createdAt(),
  },
  (t) => [
    uniqueIndex("user_username_lower_uidx").on(sql`lower(${t.username})`),
    check("user_role_check", inValues(t.role, USER_ROLES)),
    check(
      "user_access_override_source_check",
      inValues(t.accessOverrideSource, ACCESS_SOURCES),
    ),
  ],
)

/**
 * A viewing profile: one person watching on an account. Every account has
 * exactly one primary profile, made with it, which owns the account's
 * shown name and avatar. Watch state, favorites, recommendations, and
 * preferences belong to a profile.
 */
export const profile = pgTable(
  "profile",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    isPrimary: boolean().notNull().default(false),
    name: text().notNull(),
    /** Names the upload in `$MATINEE_DATA_DIR/avatars`, for `upload` only. */
    avatarId: text(),
    avatarSource: text().$type<AvatarSource>().notNull().default("none"),
    /** The provider's picture, for a primary profile that follows it. */
    avatarUrl: text(),
    /** PHC-encoded Argon2id hash of the PIN. Null for none. */
    pinHash: text(),
    /** Wrong PINs in a row since the last right one. */
    pinFailures: integer().notNull().default(0),
    /** No PIN is tried before this, after too many wrong ones. */
    pinLockedUntil: instant(),
    /** The synced audio and subtitle choices; readers parse it. Null before the first change. */
    playbackPreferences: jsonb().$type<PlaybackPreferences>(),
    /** Season 0 lists among a show's seasons and comes up next. */
    showSpecials: boolean().notNull().default(true),
    /** What it narrows of the account's access; readers parse it. Null follows the account. */
    limits: jsonb().$type<ProfileLimits | null>(),
    createdAt: createdAt(),
    updatedAt: createdAt(),
  },
  (t) => [
    unique("profile_id_user_unique").on(t.id, t.userId),
    uniqueIndex("profile_primary_user_uidx")
      .on(t.userId)
      .where(sql`${t.isPrimary}`),
    index("profile_user_idx").on(t.userId),
    check("profile_pin_failures_check", sql`${t.pinFailures} >= 0`),
    check(
      "profile_avatar_source_check",
      inValues(t.avatarSource, AVATAR_SOURCES),
    ),
    check(
      "profile_avatar_pair_check",
      sql`(${t.avatarSource} = 'upload' and ${t.avatarId} is not null and ${t.avatarUrl} is null) or (${t.avatarSource} = 'provider' and ${t.avatarId} is null) or (${t.avatarSource} = 'none' and ${t.avatarId} is null and ${t.avatarUrl} is null)`,
    ),
  ],
)

export type UserRow = typeof user.$inferSelect
export type ProfileRow = typeof profile.$inferSelect
